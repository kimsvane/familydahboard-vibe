// Tester Sonos-sidens rendering i den samme minimale DOM-strump som Aula-
// testen. Der er ingen netværk eller Sonos-anlæg involveret.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const source = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8");

function lavElement(egenskaber = {}) {
  return {
    hidden: false,
    textContent: "",
    innerHTML: "",
    value: "",
    checked: false,
    disabled: false,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    addEventListener() {},
    append() {},
    remove() {},
    querySelector() { return lavElement(); },
    querySelectorAll() { return []; },
    appendChild() {},
    getBoundingClientRect() { return { height: 0, width: 0 }; },
    focus() {},
    dataset: {},
    style: {},
    className: "",
    options: [],
    ...egenskaber,
  };
}

const felter = {
  "#sonos-status": lavElement(),
  "#sonos-grid": lavElement(),
  "#sonos-target-select": lavElement(),
  "#sonos-quick-favorites": lavElement(),
  "#sonos-favorites": lavElement(),
  "#sonos-groups": lavElement(),
  "#sonos-scenes": lavElement(),
};
const noopElement = lavElement();

const context = {
  document: {
    documentElement: { style: { setProperty() {} } },
    body: { classList: { toggle() {} }, dataset: {} },
    cookie: "",
    querySelector: (vælger) => felter[vælger] || noopElement,
    querySelectorAll: () => [],
    getElementById: () => noopElement,
    createElement: () => lavElement(),
    addEventListener() {},
  },
  localStorage: { getItem: () => null, setItem() {} },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: {},
  window: {
    addEventListener() {},
    scrollTo() {},
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
  },
  location: { origin: "http://test", reload() {} },
  setTimeout: (fn) => { fn(); return 1; },
  setInterval() { return { unref() {} }; },
  clearTimeout() {},
  clearInterval() {},
  Intl,
  Date,
  Math,
  JSON,
  console,
  fetch: async () => { throw new Error("ingen netværk i testen"); },
};
context.window.document = context.document;
context.globalThis = context;
vm.createContext(context);
vm.runInContext(source, context, { filename: "app.js" });

const { renderSonos, sonosStateLabel, escapeHtml } = context;
const sætIState = (udtryk, værdi) => vm.runInContext(`${udtryk} = ${JSON.stringify(værdi)}`, context);

const stue = {
  id: "s1",
  name: "Stue",
  host: "192.168.1.10",
  online: true,
  state: "PLAYING",
  volume: 42,
  mute: false,
  source: "SONOS",
  coordinator: "192.168.1.10",
  coordinator_name: "Stue",
  members: ["192.168.1.10", "192.168.1.11"],
  track: { title: "Radio 4", artist: "Natan", album: "Live", art: "" },
};
const koekken = {
  id: "s2",
  name: "Køkken",
  host: "192.168.1.11",
  online: false,
  error: "Kunne ikke kontakte højtaleren",
  state: "",
  volume: 0,
  mute: false,
  coordinator: "192.168.1.10",
  coordinator_name: "Stue",
  members: ["192.168.1.10", "192.168.1.11"],
  track: {},
};

function sætSonos(overrides = {}) {
  sætIState("state.sonos", {
    enabled: true,
    speakers: [stue, koekken],
    favorites: [
      { id: "f1", title: "Radio 4", uri: "x-sonos-http:radio", quick: true },
      { id: "f2", title: "<Nyheder>", uri: "x-sonos-http:nyheder", quick: false },
    ],
    quick_favorites: [{ id: "f1", title: "Radio 4", uri: "x-sonos-http:radio" }],
    scenes: [{ id: "sc1", name: "Morgen" }],
    poll_seconds: 5,
    last_error: "",
    last_sync: "",
    discovery_available: true,
    ...overrides,
  });
  renderSonos();
}

let bestået = 0;
const fejlene = [];
const tjek = (navn, kør) => {
  try {
    kør();
    bestået += 1;
    process.stdout.write(`  ok  ${navn}\n`);
  } catch (fejl) {
    fejlene.push(fejl);
    process.stdout.write(`  FEJL  ${navn}\n`);
  }
};

tjek("afspilningstilstande får danske navne", () => {
  assert.strictEqual(sonosStateLabel("PLAYING"), "Afspiller");
  assert.strictEqual(sonosStateLabel("PAUSED_PLAYBACK"), "Pause");
  assert.strictEqual(sonosStateLabel("STOPPED"), "Stoppet");
});

sætSonos();

tjek("højtalerkort viser nummer, lydstyrke og kontroller", () => {
  const html = felter["#sonos-grid"].innerHTML;
  assert.ok(html.includes("Stue"));
  assert.ok(html.includes("Radio 4"));
  assert.ok(html.includes('class="panel sonos-card'));
  assert.ok(html.includes("data-sonos-action=\"play\""));
  assert.ok(html.includes("data-sonos-volume"));
  assert.ok(html.includes("value=\"42\""));
  assert.ok(html.includes("data-sonos-join"));
  assert.ok(html.includes("data-sonos-favorite"));
});

tjek("offline højtaler viser fejlteksten i stedet for en afspilningstilstand", () => {
  const html = felter["#sonos-grid"].innerHTML;
  assert.ok(html.includes("Kunne ikke kontakte højtaleren"));
  assert.ok(html.includes('class="panel sonos-card is-offline"'));
});

tjek("fremmed HTML i favoritnavne escapes", () => {
  assert.strictEqual(escapeHtml("<Nyheder>"), "&lt;Nyheder&gt;");
  const html = felter["#sonos-favorites"].innerHTML;
  assert.ok(html.includes("&lt;Nyheder&gt;"));
  assert.ok(!html.includes("<Nyheder>"));
});

tjek("hurtige favoritter bliver til chips og stjerner", () => {
  assert.ok(felter["#sonos-quick-favorites"].innerHTML.includes("data-sonos-play-favorite=\"f1\""));
  const html = felter["#sonos-favorites"].innerHTML;
  assert.ok(html.includes("data-sonos-toggle-favorite=\"f1\""));
  assert.ok(html.includes("sonos-star active"));
  assert.ok(html.includes('class="sonos-favorite is-quick"'));
});

tjek("grupper får grupplydstyrke på koordinatoren", () => {
  const html = felter["#sonos-groups"].innerHTML;
  assert.ok(html.includes("Stue"));
  assert.ok(html.includes("Køkken"));
  assert.ok(html.includes('data-sonos-group-volume="s1"'));
});

tjek("scener kan aktiveres og slettes", () => {
  const html = felter["#sonos-scenes"].innerHTML;
  assert.ok(html.includes('data-sonos-apply-scene="sc1"'));
  assert.ok(html.includes('data-sonos-delete-scene="sc1"'));
  assert.ok(html.includes("Morgen"));
});

tjek("status viser antal online højtalere", () => {
  assert.ok(felter["#sonos-status"].innerHTML.includes("1/2 højtalere online"));
  assert.ok(felter["#sonos-status"].innerHTML.includes('class="status-badge ok"'));
});

sætSonos({ enabled: false, last_error: "Der er netværksfejl" });

tjek("slået fra og fejl vises tydeligt i status", () => {
  const html = felter["#sonos-status"].innerHTML;
  assert.ok(html.includes("Slået fra i indstillingerne"));
  assert.ok(html.includes("Der er netværksfejl"));
  assert.ok(html.includes('class="status-badge error"'));
});

sætSonos({ speakers: [], favorites: [], quick_favorites: [], scenes: [] });

tjek("tomme lister får en hjælpsom besked", () => {
  assert.ok(felter["#sonos-grid"].innerHTML.includes("Ingen højtalere endnu"));
  assert.ok(felter["#sonos-favorites"].innerHTML.includes("Ingen favoritter fundet"));
  assert.ok(felter["#sonos-scenes"].innerHTML.includes("Ingen scener endnu"));
});

if (fejlene.length) {
  process.stdout.write(`\n${fejlene.length} af ${bestået + fejlene.length} tjek fejlede.\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`\n${bestået} tjek gennem Sonos-sidens logik, alle bestaaet.\n`);
}
