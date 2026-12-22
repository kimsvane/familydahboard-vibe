// Tester forsidefanerne og Home Assistant-visningen i app.js med en minimal
// DOM-strump, uden netværk eller Home Assistant-instans.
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
    setAttribute(navn, værdi) { this.attrs = this.attrs || {}; this.attrs[navn] = værdi; },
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
    ...egenskaber,
  };
}

const felter = {
  "#forside-events": lavElement(),
  "#forside-ha-switches": lavElement(),
  "#forside-ha-temperatures": lavElement(),
  "#setting-forside-tab": lavElement(),
  "#ha-settings-form": lavElement(),
  "#ha-switches-list": lavElement(),
  "#ha-temperatures-list": lavElement(),
  "#ha-settings-status": lavElement(),
  "#ha-settings-help": lavElement(),
};
const faner = ["events", "switches", "temperatures"].map((navn) =>
  lavElement({ dataset: { forsideTab: navn } }),
);
const noopElement = lavElement();

const context = {
  document: {
    documentElement: { style: { setProperty() {} } },
    body: { classList: { toggle() {} }, dataset: {} },
    cookie: "",
    querySelector: (vælger) => felter[vælger] || noopElement,
    querySelectorAll: (vælger) => (vælger === "[data-forside-tab]" ? faner : []),
    getElementById: () => noopElement,
    createElement: () => lavElement(),
    addEventListener() {},
  },
  localStorage: { getItem: () => null, setItem() {} },
  navigator: {},
  window: {
    addEventListener() {},
    scrollTo() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
  },
  location: { origin: "http://test", reload() {} },
  setTimeout: () => 1,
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

const {
  forsideTab, applyForsideTab, renderHaSwitches, renderHaTemperatures,
  haEmptyText, haPickerList, renderHaPickers, parseHaItems, escapeHtml,
} = context;
const sætIState = (udtryk, værdi) => vm.runInContext(`${udtryk} = ${JSON.stringify(værdi)}`, context);

let bestået = 0;
const fejl = [];
function tjek(navn, fn) {
  try {
    fn();
    bestået += 1;
    process.stdout.write(`  ok  ${navn}\n`);
  } catch (error) {
    fejl.push(error);
    process.stdout.write(`  FEJL  ${navn}\n`);
  }
}

tjek("forsideTab er familieaftaler som standard", () => {
  assert.equal(forsideTab({}), "events");
  assert.equal(forsideTab(null), "events");
  assert.equal(forsideTab({ forside_tab: "ugyldig" }), "events");
  assert.equal(forsideTab({ forside_tab: "switches" }), "switches");
  assert.equal(forsideTab({ forside_tab: "temperatures" }), "temperatures");
});

tjek("applyForsideTab viser kun den valgte fane", () => {
  applyForsideTab("switches");
  assert.equal(felter["#forside-events"].hidden, true);
  assert.equal(felter["#forside-ha-switches"].hidden, false);
  assert.equal(felter["#forside-ha-temperatures"].hidden, true);
  assert.deepEqual(faner.map((f) => f.attrs["aria-selected"]), ["false", "true", "false"]);
  applyForsideTab("temperatures");
  assert.equal(felter["#forside-ha-switches"].hidden, true);
  assert.equal(felter["#forside-ha-temperatures"].hidden, false);
  assert.deepEqual(faner.map((f) => f.attrs["aria-selected"]), ["false", "false", "true"]);
  applyForsideTab("events");
  assert.equal(felter["#forside-events"].hidden, false);
  assert.equal(felter["#forside-ha-temperatures"].hidden, true);
});

tjek("knapper viser tændt/slukket og sender modsat service", () => {
  sætIState("state.ha", {
    configured: true,
    switches: [
      { entity_id: "light.stue", name: "Stuelys", on: true, unavailable: false },
      { entity_id: "switch.koekken", name: "Køkkenlys", on: false, unavailable: false },
      { entity_id: "light.ude", name: "Udelys", on: null, unavailable: true },
    ],
    temperatures: [],
  });
  renderHaSwitches();
  const html = felter["#forside-ha-switches"].innerHTML;
  assert.match(html, /data-ha-entity="light\.stue" data-ha-service="turn_off" aria-pressed="true"/);
  assert.match(html, /data-ha-entity="switch\.koekken" data-ha-service="turn_on" aria-pressed="false"/);
  assert.match(html, /Ikke tilgængelig/);
  assert.match(html, /disabled/);
});

tjek("knapper og navne escapinges", () => {
  sætIState("state.ha", {
    configured: true,
    switches: [{ entity_id: "light.stue", name: '<script>"lys"</script>', on: false, unavailable: false }],
    temperatures: [],
  });
  renderHaSwitches();
  assert.ok(!felter["#forside-ha-switches"].innerHTML.includes("<script>"));
  assert.match(felter["#forside-ha-switches"].innerHTML, /&lt;script&gt;/);
});

tjek("temperaturer viser værdi, enhed og streger ved fejl", () => {
  sætIState("state.ha", {
    configured: true,
    switches: [],
    temperatures: [
      { entity_id: "sensor.stue", name: "Stue", value: 21.5, unit: "°C", unavailable: false },
      { entity_id: "sensor.ude", name: "Ude", value: null, unit: "°C", unavailable: true },
    ],
  });
  renderHaTemperatures();
  const html = felter["#forside-ha-temperatures"].innerHTML;
  assert.match(html, /21\.5°C/);
  assert.match(html, /--/);
  assert.match(html, /sensor\.stue/);
});

tjek("tomme faner forklarer hvad der mangler", () => {
  assert.match(haEmptyText({ configured: false, switches: [], temperatures: [] }, "knapper"), /Indstillinger/);
  assert.match(haEmptyText({ configured: true, error: "Kunne ikke kontakte Home Assistant" }, "temperaturer"), /Kunne ikke kontakte/);
  assert.match(haEmptyText({ configured: true, switches: [], temperatures: [] }, "knapper"), /Ingen knapper valgt/);
});

tjek("parseHaItems tåler ugyldig JSON", () => {
  assert.deepEqual(parseHaItems("not json"), []);
  assert.deepEqual(parseHaItems('{"entity_id":"light.stue"}'), []);
  assert.deepEqual(parseHaItems('[{"entity_id":"light.stue","name":"Lys"}]'), [
    { entity_id: "light.stue", name: "Lys" },
  ]);
});

tjek("haPickerList samler fundne og manuelt valgte enheder", () => {
  sætIState("state.haDiscovery", {
    switches: [{ entity_id: "light.stue", name: "Stuelys", state: "on" }],
    temperatures: [{ entity_id: "sensor.ude", name: "Udetemperatur", state: "12.0", unit: "°C" }],
  });
  const rækker = haPickerList("switches", {
    homeassistant_switches: '[{"entity_id":"light.stue","name":"Stue"},{"entity_id":"switch.manuel","name":"Manuel"}]',
  });
  assert.equal(rækker.length, 2);
  assert.deepEqual(rækker[0], {
    entity_id: "light.stue", name: "Stuelys", customName: "Stue", checked: true, meta: "on",
  });
  assert.deepEqual(rækker[1], {
    entity_id: "switch.manuel", name: "Manuel", customName: "Manuel", checked: true, meta: "Tilføjet manuelt",
  });
});

tjek("renderHaPickers laver checkboxes og navnefelter", () => {
  renderHaPickers({
    homeassistant_switches: '[{"entity_id":"light.stue","name":"Stue"}]',
    homeassistant_temperatures: '[{"entity_id":"sensor.ude","name":"Ude"}]',
  });
  const knapper = felter["#ha-switches-list"].innerHTML;
  const temperaturer = felter["#ha-temperatures-list"].innerHTML;
  assert.match(knapper, /type="checkbox" data-ha-kind="switches" value="light\.stue" checked/);
  assert.match(knapper, /data-ha-name="light\.stue" value="Stue"/);
  assert.match(temperaturer, /type="checkbox" data-ha-kind="temperatures" value="sensor\.ude" checked/);
  assert.match(temperaturer, /12\.0°C/);
  assert.equal(escapeHtml("<b>"), "&lt;b&gt;");
});

if (fejl.length) {
  process.stdout.write(`\n${bestået} af ${bestået + fejl.length} tjek bestaaet\n\nFejl i første fejlede tjek:\n`);
  throw fejl[0];
}
process.stdout.write(`\n${bestået} tjek gennem Home Assistant-fanerne, alle bestaaet.\n`);
