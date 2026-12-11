// Tester gøremåls-siden uden server: samme minimale DOM-stump som de øvrige
// frontend-tests. Fokus er én kolonne pr. person, tjekmarker og tom tilstand.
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
  "#chores-grid": lavElement(),
  "#chores-intro": lavElement(),
  "#chores-progress-label": lavElement(),
  "#chores-progress-bar": lavElement(),
  ".chores-progress-track": lavElement(),
  "#forside-chores-panel": lavElement(),
  "#forside-chores": lavElement(),
  "#forside-chores-title": lavElement(),
  "#forside-chores-foot": lavElement(),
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

const { renderChores, findChore, renderForsideChores } = context;
const sætIState = (udtryk, værdi) => vm.runInContext(`${udtryk} = ${JSON.stringify(værdi)}`, context);

function gøremål(id, title, period, done) {
  return { id, title, period, done, member_id: 1 };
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

tjek("hver person får sin egen kolonne med navn og fremdrift", () => {
  sætIState("state.chores", {
    date: "2026-12-11",
    weekend: false,
    columns: [
      {
        member: { id: 1, name: "Emma" },
        name: "Emma",
        color: "#0a84ff",
        avatar_url: null,
        total: 2,
        done: 1,
        periods: [{ period: "morning", label: "Morgen", chores: [gøremål(1, "Rede seng", "morning", true), gøremål(2, "Gøre taske klar", "morning", false)] }],
      },
      {
        member: { id: 2, name: "Alex" },
        name: "Alex",
        color: "#30d158",
        avatar_url: null,
        total: 1,
        done: 0,
        periods: [{ period: "afternoon", label: "Eftermiddag", chores: [gøremål(3, "Tømme taske", "afternoon", false)] }],
      },
    ],
  });
  renderChores();
  const html = felter["#chores-grid"].innerHTML;
  assert.ok(html.includes("Emma"));
  assert.ok(html.includes("Alex"));
  assert.ok(html.includes("Morgen"));
  assert.ok(html.includes("Eftermiddag"));
  assert.ok(html.includes("50%"));
  assert.ok(html.includes("0%"));
  assert.strictEqual(felter["#chores-progress-label"].textContent, "1 af 3 klaret");
  assert.ok(felter["#chores-intro"].textContent.includes("11. december"));
});

tjek("tjekmarker afspejler dagens status og har en redigeringsknap", () => {
  renderChores();
  const html = felter["#chores-grid"].innerHTML;
  assert.ok(html.includes('data-chore-check="1" checked'));
  assert.ok(html.includes('data-chore-check="2" '));
  assert.ok(html.includes('data-edit-chore="2"'));
  assert.ok(html.includes("chore-row done"));
});

tjek("titler escapes, så de ikke kan bryde siden", () => {
  sætIState("state.chores", {
    date: "2026-12-11",
    weekend: false,
    columns: [{
      member: { id: 1, name: "Emma" },
      name: "Emma",
      color: "#0a84ff",
      avatar_url: null,
      total: 1,
      done: 0,
      periods: [{ period: "morning", label: "Morgen", chores: [gøremål(9, "<script>x</script>", "morning", false)] }],
    }],
  });
  renderChores();
  const html = felter["#chores-grid"].innerHTML;
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
});

tjek("tom liste forklarer næste skridt og tilbyder standardrutiner", () => {
  sætIState("state.chores", {
    date: "2026-12-11",
    weekend: false,
    columns: [{ member: { id: 1, name: "Emma" }, name: "Emma", color: "#0a84ff", total: 0, done: 0, periods: [] }],
  });
  renderChores();
  const html = felter["#chores-grid"].innerHTML;
  assert.ok(html.includes("Ingen gøremål endnu"));
  assert.ok(html.includes("data-chore-template"));
  assert.ok(html.includes("Opret standardrutiner"));
});

tjek("weekend vises i dato-linjen", () => {
  sætIState("state.chores", {
    date: "2026-12-12",
    weekend: true,
    columns: [{ member: { id: 1, name: "Emma" }, name: "Emma", color: "#0a84ff", total: 1, done: 0, periods: [{ period: "weekend", label: "Weekend", chores: [gøremål(4, "Gøre rent", "weekend", false)] }] }],
  });
  renderChores();
  assert.ok(felter["#chores-intro"].textContent.includes("Lørdag"));
  assert.ok(felter["#chores-intro"].textContent.includes("weekend"));
});

tjek("findChore finder et gøremål på tværs af kolonner", () => {
  sætIState("state.chores", {
    date: "2026-12-11",
    columns: [{ member: { id: 1, name: "Emma" }, name: "Emma", total: 1, done: 0, periods: [{ label: "Morgen", chores: [gøremål(42, "Rede seng", "morning", false)] }] }],
  });
  assert.strictEqual(findChore(42).chore.title, "Rede seng");
  assert.strictEqual(findChore(999), null);
});

tjek("forsidens sekundære layout viser kun det aktuelle afsnit med store tjekbokse", () => {
  sætIState("state.settings", { forside_layout: "secondary" });
  sætIState("state.chores", {
    date: "2026-12-11",
    weekend: false,
    columns: [{
      member: { id: 1, name: "Emma" },
      name: "Emma",
      color: "#0a84ff",
      avatar_url: null,
      total: 2,
      done: 1,
      periods: [{ period: "afternoon", label: "Eftermiddag", chores: [gøremål(3, "Tømme taske", "afternoon", true), gøremål(4, "Rydde op i 20 min", "afternoon", false)] }],
    }],
  });
  renderForsideChores();
  assert.strictEqual(felter["#forside-chores-panel"].hidden, false);
  const html = felter["#forside-chores"].innerHTML;
  assert.ok(html.includes('data-forside-chore-check="3" checked'));
  assert.ok(html.includes('data-forside-chore-check="4"'));
  assert.ok(html.includes("Tømme taske"));
  assert.ok(html.includes("Emma"));
  assert.strictEqual(felter["#forside-chores-title"].textContent, "Gøremål · Eftermiddag");

  // Det primære layout skjuler panelet helt.
  sætIState("state.settings", { forside_layout: "primary" });
  renderForsideChores();
  assert.strictEqual(felter["#forside-chores-panel"].hidden, true);
});

if (fejlene.length) {
  console.error(`\n${fejlene.length} fejl:`);
  for (const fejl of fejlene) console.error(fejl.stack || fejl.message);
  process.exit(1);
}
console.log(`\n${bestået} tjek gennem gøremåls-siden, alle bestået.`);
