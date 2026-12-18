// Kører den rigtige app.js i en minimal DOM-strump, så de rene funktioner
// på forsiden kan testes uden en browser.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const source = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8");

// app.js kalder init() nederst i sig selv, som forsøger at tale med en
// server og registrere en service worker. navigator skal derfor se ud
// som om den hverken har fetch eller serviceWorker, ellers støjer testen.
let initKaldt = 0;
const kontekstTimere = [];
// Timere får rigtige id'er, så clearTimeout kan fjerne præcis den
// timer, der blev sat, i stedet for at være en tom funktion. Det er
// nødvendigt for at teste, at en popup-lukning IKKE nulstilles af et
// senere poll.
let næsteTimerId = 1;
function planlægTimer(fn, ms) {
  const id = næsteTimerId++;
  kontekstTimere.push({ id, fn, ms });
  return id;
}
function rydTimer(id) {
  const index = kontekstTimere.findIndex((t) => t.id === id);
  if (index >= 0) kontekstTimere.splice(index, 1);
}
// Struppens cache-stand. Den ligger fast i konteksten, fordi en cache
// der swappes under en test er svær at holde styr på.
const cacheNøgler = new Set();
const cacheSletninger = [];
let cacheFejl = false;
let reloadTalt = 0;

const noopElement = {
  hidden: false,
  textContent: "",
  innerHTML: "",
  value: "",
  checked: false,
  classList: { add() {}, remove() {}, toggle() {} },
  setAttribute() {},
  getAttribute() { return null; },
  removeAttribute() {},
  addEventListener() {},
  append() {},
  remove() {},
  querySelector() { return noopElement; },
  querySelectorAll() { return []; },
  appendChild() {},
  getBoundingClientRect() { return { height: 0, width: 0 }; },
  focus() {},
  dataset: {},
  style: {},
  className: "",
};

const context = {
  document: {
    documentElement: { style: { setProperty() {} } },
    body: { classList: { toggle() {} }, dataset: {} },
    cookie: "",
    querySelector: () => noopElement,
    querySelectorAll: () => [],
    getElementById: () => noopElement,
    createElement: () => ({ ...noopElement }),
    addEventListener() {},
  },
  localStorage: { getItem: () => null, setItem() {} },
  navigator: {},
  window: {
    addEventListener() {},
    scrollTo() {},
    setTimeout: planlægTimer,
    clearTimeout: rydTimer,
    setInterval: () => 1,
    clearInterval() {},
    caches: {
      keys: async () => {
        if (cacheFejl) throw new Error("ingen adgang");
        return [...cacheNøgler];
      },
      delete: async (nøgle) => { cacheSletninger.push(nøgle); return cacheNøgler.delete(nøgle); },
    },
  },
  location: { origin: "http://test", reload() { reloadTalt += 1; } },
  setTimeout: planlægTimer,
  setInterval() { return { unref() {} }; },
  clearTimeout: rydTimer,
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

const { familyEventsInNext24h, weatherGlyph, toDisplayTemperature, themeForNow, clockMinutes,
  renderForsideHints, renderReminderSourceOptions, reminderSourceLabel, reminderMatchLabel,
  genindlaesAlt, handleDetections, pollCameras, renderForsideBirthday, fejltekst,
  renderForsideEvents, dagslinjeDagSkala, dismissDetectPopup,
  forsideLayout, chorePeriodForTime, forsideChoreModel,
  seasonTheme, seasonGarland, seasonGround, renderSeasonDecor } = context;

let bestævrelser = 0;
// Enkelte tjek er asynkrone, så de skal vente. De køres i rækkefølge og
// én ad gangen, ellers ville to asynkrone tjek oveni hinanden og skrive
// over hinandens stramper. Et fejlet tjek stopper ikke de andre, men
// bliver gemt og kastet til sidst.
let kæde = Promise.resolve();
const fejlene = [];
const tjek = (navn, kør) => {
  kæde = kæde.then(() => kør()).then(
    () => {
      bestævrelser += 1;
      process.stdout.write(`  ok  ${navn}\n`);
    },
    (fejl) => {
      fejlene.push(fejl);
      process.stdout.write(`  FEJL  ${navn}\n`);
    },
  );
};
const afslut = (tekst) => kæde.then(() => {
  if (fejlene.length) {
    process.stdout.write(`\n${bestævrelser} af ${bestævrelser + fejlene.length} tjek bestaaet\n\nFejl i første fejlede tjek:\n`);
    throw fejlene[0];
  }
  process.stdout.write(`\n${bestævrelser} ${tekst}\n`);
});

tjek("familieEventsInNext24faktiskFindes", () => {
  assert.equal(typeof familyEventsInNext24h, "function");
});

tjek("en aftale der starter om to timer kommer med", () => {
  const nu = new Date("2026-10-03T12:00:00");
  const events = [{ id: "1", title: "Møde", start_at: "2026-10-03T14:00:00+02:00", end_at: "2026-10-03T15:00:00+02:00", source_kind: "calendar" }];
  assert.equal(familyEventsInNext24h(events, nu).length, 1);
});

tjek("en aftale der er slut forsvinder", () => {
  const nu = new Date("2026-10-03T12:00:00");
  const events = [{ id: "1", title: "Møde", start_at: "2026-10-03T08:00:00+02:00", end_at: "2026-10-03T09:00:00+02:00", source_kind: "calendar" }];
  assert.equal(familyEventsInNext24h(events, nu).length, 0);
});

tjek("en aftale der er i gang tæller stadig", () => {
  // Ellers forsvandt den praecis mens folkene gik hjem.
  const nu = new Date("2026-10-03T12:00:00");
  const events = [{ id: "1", title: "Møde", start_at: "2026-10-03T11:00:00+02:00", end_at: "2026-10-03T13:00:00+02:00", source_kind: "calendar" }];
  assert.equal(familyEventsInNext24h(events, nu).length, 1);
});

tjek("skoleaftaler holdes ude, de har deres egen side", () => {
  const nu = new Date("2026-10-03T12:00:00");
  const events = [{ id: "1", title: "Idræt", start_at: "2026-10-03T14:00:00+02:00", end_at: "2026-10-03T15:00:00+02:00", source_kind: "school" }];
  assert.equal(familyEventsInNext24h(events, nu).length, 0);
});

tjek("en aftale der er mere end 24 timer væk holdes ude", () => {
  const nu = new Date("2026-10-03T12:00:00");
  const events = [{ id: "1", title: "Senere", start_at: "2026-10-05T14:00:00+02:00", end_at: "2026-10-05T15:00:00+02:00", source_kind: "calendar" }];
  assert.equal(familyEventsInNext24h(events, nu).length, 0);
});

tjek("heldagsbegivenheder i dag og i morgen kommer med", () => {
  const nu = new Date("2026-10-03T20:00:00");
  const events = [
    { id: "1", title: "I dag", all_day: true, local_date: "2026-10-03", source_kind: "calendar" },
    { id: "2", title: "I morgen", all_day: true, local_date: "2026-10-04", source_kind: "calendar" },
    { id: "3", title: "Om tre dage", all_day: true, local_date: "2026-10-06", source_kind: "calendar" },
  ];
  const ids = familyEventsInNext24h(events, nu).map((e) => e.id);
  assert.deepEqual(ids, ["1", "2"]);
});

tjek("aftaler sorteres efter tid", () => {
  const nu = new Date("2026-10-03T12:00:00");
  const events = [
    { id: "sen", title: "Sen", start_at: "2026-10-03T20:00:00+02:00", end_at: "2026-10-03T21:00:00+02:00", source_kind: "calendar" },
    { id: "før", title: "Før", start_at: "2026-10-03T13:00:00+02:00", end_at: "2026-10-03T14:00:00+02:00", source_kind: "calendar" },
  ];
  assert.deepEqual(familyEventsInNext24h(events, nu).map((e) => e.id), ["før", "sen"]);
});

tjek("ugyldig tid springes over frem for at stoppe alt", () => {
  const nu = new Date("2026-10-03T12:00:00");
  const events = [
    { id: "1", title: "Ødelagt", start_at: "ikke-en-dato", source_kind: "calendar" },
    { id: "2", title: "God", start_at: "2026-10-03T14:00:00+02:00", end_at: "2026-10-03T15:00:00+02:00", source_kind: "calendar" },
  ];
  assert.deepEqual(familyEventsInNext24h(events, nu).map((e) => e.id), ["2"]);
});

tjek("alle WMO-vejrkoder har et tegn", () => {
  // Ellers falder almindelig regn tilbage til klipletegnet paa forsiden.
  const koder = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];
  for (const kode of koder) {
    const tegn = weatherGlyph(kode);
    assert.notEqual(tegn, "◌", `kode ${kode} mangler et tegn`);
  }
});

tjek("temperatur omregnes til fahrenheit naar det er valgt", () => {
  assert.equal(toDisplayTemperature(20, { temperature_unit: "celsius" }), 20);
  assert.equal(Math.round(toDisplayTemperature(20, { temperature_unit: "fahrenheit" })), 68);
  assert.equal(toDisplayTemperature(null, {}), null);
  assert.equal(toDisplayTemperature("ingen værdi", {}), null);
});

// Datoer laves med tal, ikke strenge, så testen er uafhængig af hvilken
// tidszone den kører i. 2026-10-03 er en lørdag, men det er ligegyldigt
// her: kun klokkeslættet er tale om.
const klokken = (time) => {
  const [time_, minut] = time.split(":").map(Number);
  return new Date(2026, 9, 3, time_, minut, 0);
};

tjek("temaForNow findes", () => {
  assert.equal(typeof themeForNow, "function");
});

tjek("manuelt valgt tema ignorerer uret", () => {
  // En mørk vægskærm skal ikke skifte, bare fordi det er blevet morgen.
  assert.equal(themeForNow({ theme: "dark" }, klokken("12:00")), "dark");
  assert.equal(themeForNow({ theme: "light" }, klokken("23:00")), "light");
  assert.equal(themeForNow({ theme: "LIGHT" }, klokken("23:00")), "light");
});

tjek("automatisk tema er lyst om dagen og mørkt om aftenen", () => {
  const indstillinger = { theme: "auto", theme_day_start: "07:00", theme_night_start: "20:00" };
  assert.equal(themeForNow(indstillinger, klokken("06:59")), "dark");
  assert.equal(themeForNow(indstillinger, klokken("07:00")), "light");
  assert.equal(themeForNow(indstillinger, klokken("12:00")), "light");
  assert.equal(themeForNow(indstillinger, klokken("19:59")), "light");
  assert.equal(themeForNow(indstillinger, klokken("20:00")), "dark");
  assert.equal(themeForNow(indstillinger, klokken("23:30")), "dark");
  assert.equal(themeForNow(indstillinger, klokken("03:00")), "dark");
});

tjek("egne klokkeslaet bliver brugt", () => {
  const indstillinger = { theme: "auto", theme_day_start: "09:30", theme_night_start: "22:15" };
  assert.equal(themeForNow(indstillinger, klokken("09:00")), "dark");
  assert.equal(themeForNow(indstillinger, klokken("09:30")), "light");
  assert.equal(themeForNow(indstillinger, klokken("22:14")), "light");
  assert.equal(themeForNow(indstillinger, klokken("22:15")), "dark");
});

tjek("nat der gaar over midnat stadig virker", () => {
  // Dag efter nat, som naar man vil have lys sent og tidligt. Intervallet
  // er saaledes 22:00-06:00, og det er den anden rækkefoelge end normal.
  const indstillinger = { theme: "auto", theme_day_start: "22:00", theme_night_start: "06:00" };
  assert.equal(themeForNow(indstillinger, klokken("23:00")), "light");
  assert.equal(themeForNow(indstillinger, klokken("05:59")), "light");
  assert.equal(themeForNow(indstillinger, klokken("06:00")), "dark");
  assert.equal(themeForNow(indstillinger, klokken("12:00")), "dark");
  assert.equal(themeForNow(indstillinger, klokken("21:59")), "dark");
  assert.equal(themeForNow(indstillinger, klokken("22:00")), "light");
});

tjek("manglende eller ugyldige tidsfelter falder tilbage paa fornuft", () => {
  // Ellers ville en tom indstilling gøre hele vaegskaermen hvid.
  assert.equal(themeForNow({}, klokken("12:00")), "light");
  assert.equal(themeForNow({}, klokken("23:00")), "dark");
  assert.equal(themeForNow({ theme: "auto", theme_day_start: "halv syv" }, klokken("23:00")), "dark");
  assert.equal(themeForNow(null, klokken("12:00")), "light");
});

tjek("clockMinutes regner om og afviser vrøvl", () => {
  assert.equal(clockMinutes("07:30", 0), 450);
  assert.equal(clockMinutes("00:00", 5), 0);
  assert.equal(clockMinutes("23:59", 5), 1439);
  assert.equal(clockMinutes("25:00", 5), 5);
  assert.equal(clockMinutes("07:99", 5), 5);
  assert.equal(clockMinutes("0700", 5), 5);
  assert.equal(clockMinutes("", 5), 5);
  assert.equal(clockMinutes(null, 5), 5);
  assert.equal(clockMinutes(undefined, 5), 5);
});

/* ================= Husk paa aftaler ================= */

// Grib det element renderForsideHints skriver i, saa vi kan se
// resultatet uden en browser.
function medHuskeTarget(kør) {
  const fanget = { hidden: false, innerHTML: "" };
  const gemt = context.document.querySelector;
  context.document.querySelector = (vælger) => (vælger === "#forside-hints" ? fanget : noopElement);
  try { kør(fanget); } finally { context.document.querySelector = gemt; }
  return fanget;
}

tjek("renderForsideHints findes", () => {
  assert.equal(typeof renderForsideHints, "function");
});

tjek("uden aktive huskelinjer skjuler vi hele boksen", () => {
  // En tom boks med overskriften "Husk" paa vaeggen er bare stoer.
  const mål = medHuskeTarget((el) => renderForsideHints([], el));
  assert.equal(mål.hidden, true);
  assert.equal(mål.innerHTML, "");
  const uden = medHuskeTarget((el) => renderForsideHints(undefined, el));
  assert.equal(uden.hidden, true);
});

tjek("en aktiv huskelinje viser teksten", () => {
  const mål = medHuskeTarget((el) => renderForsideHints([{ text: "Husk gymnastiktøj", local_time: "10:00", in_progress: false }], el));
  assert.equal(mål.hidden, false);
  assert.ok(mål.innerHTML.includes("Husk gymnastiktøj"));
  assert.ok(mål.innerHTML.includes("forside-hint"));
  assert.ok(mål.innerHTML.includes("10:00"));
});

tjek("titel med HTML-escapes", () => {
  // Ellers kunne en kalendertitel faa script ind paa vaeggen.
  const mål = medHuskeTarget((el) => renderForsideHints([{ text: "<script>alert(1)</script>", local_time: "10:00" }], el));
  assert.ok(!mål.innerHTML.includes("<script>"));
  assert.ok(mål.innerHTML.includes("&lt;script&gt;"));
});

tjek("igang-i-gang og heldagsaftaler faar en forstaaelig tid", () => {
  const igang = medHuskeTarget((el) => renderForsideHints([{ text: "Husk sko", in_progress: true, local_time: "10:00" }], el));
  assert.ok(igang.innerHTML.includes("igang"));
  const hel = medHuskeTarget((el) => renderForsideHints([{ text: "Husk sko", all_day: true, local_time: "00:00" }], el));
  assert.ok(hel.innerHTML.includes("Hele dagen"));
});

tjek("flere huskelinjer vises alle", () => {
  const mål = medHuskeTarget((el) => renderForsideHints([
    { text: "Husk gymnastiktøj", local_time: "10:00" },
    { text: "Husk sko", local_time: "14:00" },
    { text: "Husk idrætstøj", local_time: "08:00" },
  ], el));
  const antal = (mål.innerHTML.match(/forside-hint__tekst/g) || []).length;
  assert.equal(antal, 3);
});

tjek("huskelinjer har hverken klokketid eller tid ved heldag", () => {
  // Uden tid skal der ikke ligge en tom span.
  const mål = medHuskeTarget((el) => renderForsideHints([{ text: "Husk noget", local_time: "" }], el));
  assert.ok(!mål.innerHTML.includes("forside-hint__hvornår"));
});

function medTickerElementer(kør) {
  const lav = () => ({
    hidden: false,
    innerHTML: "",
    textContent: "",
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    querySelector() { return noopElement; },
    getBoundingClientRect() { return { width: 0, height: 0 }; },
  });
  const elementer = {
    "#forside-hints": lav(),
    "#forside-ticker": lav(),
    "#forside-ticker-inner": lav(),
    "#forside-ticker-label": lav(),
  };
  const gemt = context.document.querySelector;
  context.document.querySelector = (vælger) => elementer[vælger] || noopElement;
  vm.runInContext('state.settings = { forside_layout: "secondary" }', context);
  try { kør(elementer); } finally {
    context.document.querySelector = gemt;
    vm.runInContext("state.settings = {}", context);
  }
  return elementer;
}

tjek("i sekundaert layout loeber Aula-linjerne i tickeren i stedet for boksen", () => {
  const elementer = medTickerElementer((els) => {
    renderForsideHints([
      { text: "Julehilsen · Anne-Mette Hvas", local_time: "08:27", source_kind: "aula_post" },
      { text: "Luciaoptog", local_time: "12:15", source_kind: "aula_post" },
    ]);
    assert.equal(els["#forside-ticker"].hidden, false);
    const html = els["#forside-ticker-inner"].innerHTML;
    assert.ok(html.includes("Julehilsen · Anne-Mette Hvas · 08:27"));
    // Indholdet staar to gange, saa rulningen kan loebe i et loop.
    assert.equal(html.split("Julehilsen").length - 1, 2);
    assert.equal(els["#forside-ticker-label"].textContent, "Aula");
    // Fødselsdagspanelets boks er helt tom og skjult.
    assert.equal(els["#forside-hints"].hidden, true);
    assert.equal(els["#forside-hints"].innerHTML, "");
  });
  assert.ok(elementer);
});

tjek("tickeren hedder Husk, naar linjerne ikke alle er fra Aula", () => {
  medTickerElementer((els) => {
    renderForsideHints([{ text: "Husk gymnastiktøj", local_time: "10:00", source_kind: "calendar" }]);
    assert.equal(els["#forside-ticker-label"].textContent, "Husk");
    assert.equal(els["#forside-ticker"].hidden, false);
  });
});

tjek("tickeren er skjult uden linjer, og titler escapes", () => {
  medTickerElementer((els) => {
    renderForsideHints([]);
    assert.equal(els["#forside-ticker"].hidden, true);
    renderForsideHints([{ text: "<script>alert(1)</script>", local_time: "10:00", source_kind: "aula_post" }]);
    const html = els["#forside-ticker-inner"].innerHTML;
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;script&gt;"));
  });
});

tjek("kildelisten følger den valgte kalendertype", () => {
  // Kalendertypen drives af value, listen skrives til innerHTML.
  const type = { value: "school" };
  const liste = { innerHTML: "", value: "" };
  const gemt = context.document.querySelector;
  context.document.querySelector = (vælger) => {
    if (vælger === "#reminder-source-kind") return type;
    if (vælger === "#reminder-source-id") return liste;
    return noopElement;
  };
  const kilder = [
    { id: 1, name: "Familien", kind: "calendar" },
    { id: 2, name: "Skolen", kind: "school" },
  ];
  try {
    renderReminderSourceOptions(kilder);
    // Skoleskema som valgt type: kun skolen i listen.
    assert.ok(liste.innerHTML.includes("Skolen"));
    assert.ok(!liste.innerHTML.includes("Familien"));
    type.value = "calendar";
    renderReminderSourceOptions(kilder);
    assert.ok(liste.innerHTML.includes("Familien"));
    assert.ok(!liste.innerHTML.includes("Skolen"));
  } finally { context.document.querySelector = gemt; }
});

/* ================= Genindlaes alt ================= */

tjek("genindlaesAlt findes", () => {
  assert.equal(typeof genindlaesAlt, "function");
});

tjek("genindlaesAlt rydder cachen og genindlaeser siden", async () => {
  // Vi vil ikke have en gammel app.js liggende i service workerens
  // cache, hvis serveren er us tilgaengelig i oieblikket.
  cacheNøgler.clear();
  cacheSletninger.length = 0;
  cacheFejl = false;
  cacheNøgler.add("gammel-cache");
  cacheNøgler.add("family-dashboard-abc");
  reloadTalt = 0;
  const gemte = kontekstTimere.splice(0, kontekstTimere.length);
  try {
    await genindlaesAlt();
    assert.deepEqual(cacheSletninger.slice().sort(), ["family-dashboard-abc", "gammel-cache"]);
    // Reloaden skal ligge i en timer, saa beskeden kan tegnes foerst.
    assert.equal(reloadTalt, 0);
    const planlagt = kontekstTimere.splice(0, kontekstTimere.length);
    // showToast rydder sin egen kliche, genindlaesAlt kalder reload.
    planlagt.forEach((t) => t.fn());
    assert.equal(reloadTalt, 1);
  } finally {
    kontekstTimere.push(...gemte);
  }
});

tjek("genindlaesAlt virker ogsa naar cachen er lukket", async () => {
  // En browser uden cache-tilgang skal ikke gaa i stykker, fordi
  // knappen er den eneste vej til en frisk side.
  cacheFejl = true;
  reloadTalt = 0;
  const gemte = kontekstTimere.splice(0, kontekstTimere.length);
  try {
    await genindlaesAlt();
    kontekstTimere.splice(0, kontekstTimere.length).forEach((t) => t.fn());
    assert.equal(reloadTalt, 1);
  } finally {
    cacheFejl = false;
    kontekstTimere.push(...gemte);
  }
});

// Opsætter et kamera i state og en observerbar popup, så popup-logikken
// kan testes. Gemmer struppene bagefter, så resten af testene er urørt.
function medEntréKamera(kør) {
  const gemtQuery = context.document.querySelectorAll;
  const popup = context.document.querySelector("#detect-popup");
  const liveBadge = { synlig: false, removeAttribute(navn) { if (navn === "hidden") this.synlig = true; } };
  const img = { dataset: { detectCam: "1" }, src: "", closest: () => ({ querySelector: () => liveBadge }) };
  context.document.querySelectorAll = (vælger) => (vælger.includes("data-detect-cam") ? [img] : []);
  popup.innerHTML = "";
  popup.hidden = true;
  // Hvert tjek skal starte forfra. detectKey overlever ellers fra
  // forrige tjek, og så går poppen aldrig ind i den nye hændelse.
  vm.runInContext("state.detectKey = null; state.detectDismissedKey = null; stopDetectTimers();", context);
  vm.runInContext('state.cameras = [{ id: 1, name: "Entré", live_stream_url: "rtsp://bruger:kod@10.0.0.5:554/h264Preview_01_main" }]', context);
  try {
    return kør({ popup, img, liveBadge });
  } finally {
    context.document.querySelectorAll = gemtQuery;
  }
}

const aktivitet = (ekstra = {}) => ({
  active: [{ id: 1, name: "Entré", types: [{ type: "people", label: "Person" }], since: "2026-09-30T08:00:00+00:00" }],
  recent: [],
  close_delay: 0,
  live_delay: 3,
  poll_seconds: 5,
  ...ekstra,
});

tjek("popup viser stillbillede med det samme og tænder live-feed først efter forsinkelsen", () => {
  medEntréKamera(({ popup, img, liveBadge }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet());
    assert.equal(popup.hidden, false, "popup skal være synlig med det samme");
    assert.ok(popup.innerHTML.includes("/api/cameras/1/snapshot"), "skal starte med et stillbillede");
    assert.ok(!popup.innerHTML.includes("/stream?"), "må ikke starte den tunge stream med det samme");
    assert.equal(liveBadge.synlig, false, "LIVE-badgen må ikke lyse endnu");
    const planlagt = kontekstTimere.splice(0, kontekstTimere.length);
    assert.equal(planlagt.length, 1, "der skal være præcis én forsinkelse");
    assert.equal(planlagt[0].ms, 3000, "forsinkelsen skal følge live_delay");
    planlagt[0].fn();
    assert.ok(img.src.includes("/api/cameras/1/stream?max_seconds=300"), "skal skifte til live-stream");
    assert.equal(liveBadge.synlig, true, "LIVE-badgen skal tænde når streamen kører");
  });
});

tjek("live_delay 0 tænder streamen uden at vente", () => {
  medEntréKamera(({ img }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet({ live_delay: 0 }));
    assert.ok(img.src.includes("/stream?"), "skal starte med det samme når forsinkelsen er 0");
  });
});

tjek("popup bygges ikke om ved hvert poll, så live-streamen overlever", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet());
    const første = popup.innerHTML;
    // Samme hændelse polled igen. Før blev innerHTML sat på ny hver
    // gang, hvilket ødelagde <img>-elementet og dræbte live-streamen.
    handleDetections(aktivitet());
    handleDetections(aktivitet());
    assert.equal(popup.innerHTML, første, "poppen må ikke bygges om under den samme hændelse");
  });
});

tjek("popup lukker sig selv, og et poll undervejs ødelægger ikke nedlukningen", () => {
  medEntréKamera(({ popup, img }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet({ close_delay: 12 }));
    const lukning = kontekstTimere.find((t) => t.ms === 12000);
    assert.ok(lukning, "nedlukning skal planlægges én gang");
    // Et poll imellem må ikke fjerne nedlukningen. Før blev timeren
    // nulstillet ved hvert poll, så poppen aldrig lukkede sig selv.
    handleDetections(aktivitet({ close_delay: 12 }));
    assert.ok(kontekstTimere.some((t) => t.id === lukning.id), "nedlukningen skal stadig stå");
    assert.equal(popup.hidden, false, "popup skal stadig være synlig inden nedlukningen");
    lukning.fn();
    assert.equal(popup.hidden, true, "popup skal lukke sig selv");
    assert.equal(popup.innerHTML, "", "billederne skal ryddes, så ffmpeg stopper");
    assert.equal(kontekstTimere.some((t) => t.ms === 12000), false, "der må ikke stå en lukning tilbage");
  });
});

tjek("lukket popup genåbner ikke, mens den samme hændelse kører", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet({ close_delay: 12 }));
    assert.equal(popup.hidden, false);
    dismissDetectPopup();
    assert.equal(popup.hidden, true, "popup skal lukke med det samme");
    assert.equal(popup.innerHTML, "", "billederne skal ryddes, så ffmpeg stopper");
    handleDetections(aktivitet({ close_delay: 12 }));
    assert.equal(popup.hidden, true, "poppen må ikke genåbne under den samme hændelse");
  });
});

tjek("en ny hændelse efter manuel lukning åbner poppen igen", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet());
    dismissDetectPopup();
    handleDetections(aktivitet({ active: [
      { id: 1, name: "Entré", types: [{ type: "people", label: "Person" }], since: "2026-09-30T09:00:00+00:00" },
    ] }));
    assert.equal(popup.hidden, false, "en ny hændelse skal gerne vise poppen igen");
  });
});

tjek("efter aktiviteten er stoppet må poppen vises igen", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet());
    dismissDetectPopup();
    handleDetections({ ...aktivitet(), active: [] });
    handleDetections(aktivitet());
    assert.equal(popup.hidden, false, "en helt ny hændelse må ikke spærres af en gammel lukning");
  });
});

tjek("popup lover kun nedlukning, når den faktisk lukker sig selv", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet({ close_delay: 0 }));
    assert.ok(!popup.innerHTML.includes("Lukker automatisk"), "uden close_delay må teksten ikke love en nedlukning");
    assert.ok(popup.innerHTML.includes("Står åben"), "der skal stå, at poppen bliver stående");
  });
});

tjek("popup viser nedlukningstiden, når den lukker sig selv", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet({ close_delay: 12 }));
    assert.ok(popup.innerHTML.includes("Lukker automatisk om 12"), "teksten skal vise den valgte tid");
  });
});

tjek("en selv-lukkende popup genåbner ikke, før hændelsen er ovre", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet({ close_delay: 12 }));
    kontekstTimere.find((t) => t.ms === 12000).fn();
    assert.equal(popup.hidden, true, "poppen skal lukke sig selv");
    handleDetections(aktivitet({ close_delay: 12 }));
    assert.equal(popup.hidden, true, "den må ikke genåbne midt i den samme hændelse");
  });
});

tjek("ny hændelse efter lukning åbner poppen igen", () => {
  medEntréKamera(({ popup, img }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet({ close_delay: 12 }));
    kontekstTimere.find((t) => t.ms === 12000).fn();
    assert.equal(popup.hidden, true);
    // Ny hændelse = ny since. Skal starte forfra med et stillbillede.
    handleDetections(aktivitet({ live_delay: 3, close_delay: 12, active: [
      { id: 1, name: "Entré", types: [{ type: "people", label: "Person" }], since: "2026-09-30T09:00:00+00:00" },
    ] }));
    assert.equal(popup.hidden, false, "den nye hændelse skal åbne poppen igen");
    assert.ok(popup.innerHTML.includes("/snapshot?"), "den nye hændelse skal starte med stillbillede");
    assert.equal(img.src, "", "det nye billede må ikke arve den gamle stream");
  });
});

tjek("poppen forsvinder når aktiviteten stopper", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet());
    handleDetections({ ...aktivitet(), active: [] });
    assert.equal(popup.hidden, true, "ingen aktivitet skal lukke poppen");
    assert.equal(popup.innerHTML, "", "billederne skal ryddes, så ffmpeg stopper");
    assert.equal(kontekstTimere.length, 0, "der må ikke stå timere tilbage");
  });
});

tjek("et kamera uden RTSP-url får intet live-feed", () => {
  const gemtQuery = context.document.querySelectorAll;
  const popup = context.document.querySelector("#detect-popup");
  context.document.querySelectorAll = () => [];
  popup.innerHTML = "";
  vm.runInContext('state.cameras = [{ id: 1, name: "Entré", live_stream_url: "" }]', context);
  try {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections(aktivitet());
    assert.ok(popup.innerHTML.includes("/snapshot"), "skal bruge stillbilledet");
    assert.ok(!popup.innerHTML.includes("data-detect-live"), "LIVE-badgen skal ikke vises uden stream");
  } finally {
    context.document.querySelectorAll = gemtQuery;
  }
});

tjek(" ét fejlslag dræber ikke overvågningen, poppen kommer tilbage", async () => {
  // Kiosken står dagevis. Før stoppede ét netværkshul eller en udløbet
  // session altså al overvågning for evigt, og poppen kom aldrig igen.
  const gemtFetch = context.fetch;
  const gemtApi = context.api;
  const kaldte = [];
  let fejlAntal = 0;
  context.api = async (sti) => {
    kaldte.push(sti);
    if (sti === "/api/cameras/activity" && fejlAntal === 0) {
      fejlAntal += 1;
      throw new Error("netværkshul");
    }
    if (sti === "/api/cameras/activity") return aktivitet();
    return { cameras: [], recent: [], active: [] };
  };
  try {
    kontekstTimere.splice(0, kontekstTimere.length);
    await pollCameras();
    assert.ok(
      kontekstTimere.some((t) => t.ms === 5000),
      "der skal være planlagt et nyt forsøg",
    );
    // Forsøget kører, og serveren svarer igen denne gang.
    kontekstTimere.splice(0, kontekstTimere.length).forEach((t) => t.fn());
    await new Promise((løs) => setImmediate(løs));
    assert.ok(kaldte.length >= 2, "den skal prøve igen efter fejlen");
  } finally {
    context.api = gemtApi;
    context.fetch = gemtFetch;
  }
});

tjek("foedselsdagsnavnet faar en kageikon foran", () => {
  const m = { innerHTML: "" };
  const gemt = context.document.querySelector;
  context.document.querySelector = (vælger) => (vælger === "#forside-birthday" ? m : gemt(vælger));
  try {
    renderForsideBirthday([{ name: "Emma", days_until: 3, age: 40, next_occurrence: "2026-11-02" }]);
    // Kagen skal komme foer navnet, og navnet skal escapes.
    const kage = m.innerHTML.indexOf("fodselsdag__flag");
    const navn = m.innerHTML.indexOf("Emma");
    assert.ok(kage >= 0, "der skal være et kageikon");
    assert.ok(kage < navn, "kagen skal stå foran navnet");
    assert.ok(m.innerHTML.includes("fodselsdag__navn-tekst"), "navnet skal have sin egen boks, så kagen kan stå i flex");
    // Det er et dekorativt ikon, ikke indhold, så skærmlæseren skal springe over.
    assert.ok(m.innerHTML.includes('aria-hidden="true"'), "kagen skal være aria-hidden");
    assert.ok(m.innerHTML.includes('class="fodselsdag__flag"'), "kagen skal have sin egen klasse");
  } finally {
    context.document.querySelector = gemt;
  }
});

tjek("et fodselsdagsnavn med HTML escapes stadig faar kageikon", () => {
  const m = { innerHTML: "" };
  const gemt = context.document.querySelector;
  context.document.querySelector = (vælger) => (vælger === "#forside-birthday" ? m : gemt(vælger));
  try {
    renderForsideBirthday([{ name: "<script>x</script>", days_until: 1, age: 5, next_occurrence: "2026-01-01" }]);
    assert.ok(m.innerHTML.includes("fodselsdag__flag"), "kagen skal stadig vises");
    assert.ok(!m.innerHTML.includes("<script>"), "navnet skal escapes");
  } finally {
    context.document.querySelector = gemt;
  }
});

/* ================= Forside-aftaler med ugedag ================= */

function medForsideEventKør(events, kør) {
  const fanget = { innerHTML: "" };
  const gemt = context.document.querySelector;
  context.document.querySelector = (vælger) => (vælger === "#forside-events" ? fanget : noopElement);
  try { renderForsideEvents(events); kør(fanget); } finally { context.document.querySelector = gemt; }
}

tjek("forside-aftalen viser ugedagen lille hen over tiden", () => {
  // 2026-10-05 er en mandag.
  medForsideEventKør([{ id: "1", title: "Møde", start_at: "2026-10-05T14:00:00+02:00", source_kind: "calendar", local_start_time: "14:00" }], (mål) => {
    assert.ok(mål.innerHTML.includes("dagslinje__hvornaar"), "ugedag og tid skal stå i samme kolonne");
    assert.ok(mål.innerHTML.includes(">mandag<"), "ugedagens navn skal stå foran tiden med lille skrift");
    assert.ok(mål.innerHTML.includes(">14:00<"), "tiden skal stadig være der");
    assert.ok(mål.innerHTML.includes("Møde"), "titel skal stadig være der");
  });
});

tjek("dag-navnets skala følger længden på tiden", () => {
  assert.equal(dagslinjeDagSkala(4), "");
  assert.equal(dagslinjeDagSkala(6), "lille");
  assert.equal(dagslinjeDagSkala(10), "mellem");
  assert.equal(dagslinjeDagSkala(12), "stor");
});

tjek("heldagsaftale viser 'Hele dagen' og en stoerre ugedag", () => {
  medForsideEventKør([{ id: "1", title: "Udflugt", all_day: true, local_date: "2026-10-04", source_kind: "calendar" }], (mål) => {
    assert.ok(mål.innerHTML.includes("Hele dagen"), "heldagsaftalen skal vise 'Hele dagen'");
    assert.ok(mål.innerHTML.includes("dagslinje__dag--mellem"), "lang tid skal give ugedagen mellem-skala");
  });
});

tjek("uvedkommende HTML i aftalens titel escapes", () => {
  medForsideEventKør([{ id: "1", title: "<script>x</script>", start_at: "2026-10-05T14:00:00+02:00", source_kind: "calendar", local_start_time: "14:30" }], (mål) => {
    assert.ok(!mål.innerHTML.includes("<script>"), "titel med HTML maa ikke ramme vaeggen");
    assert.ok(mål.innerHTML.includes("&lt;script&gt;"), "titel skal escapes");
  });
});

tjek("et kamera med popup fra springer ikke poppen over", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    // Aktivt, men popup slået fra. Aktivitetsloggen må gerne vise det,
    // poppen må ikke.
    handleDetections({ ...aktivitet(), active: [
      { id: 1, name: "Have", types: [{ type: "people", label: "Person" }],
        since: "2026-09-30T08:00:00+00:00", popup_enabled: false },
    ] });
    assert.equal(popup.hidden, true, "et fra-slået kamera må ikke give popup");
    assert.equal(popup.innerHTML, "", "der skal ikke efterlades en tom popup");
    assert.equal(kontekstTimere.length, 0, "der må ikke planlægges timere for et fra-slået kamera");
  });
});

tjek("popup slaaet til giver stadig poppen", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    handleDetections({ ...aktivitet(), active: [
      { id: 1, name: "Entré", types: [{ type: "people", label: "Person" }],
        since: "2026-09-30T08:00:00+00:00", popup_enabled: true },
    ] });
    assert.equal(popup.hidden, false, "indkørslen skal give popup");
  });
});

tjek("manglende popup-flag regnes som slaet til, saa intet brydes ved opgradering", () => {
  medEntréKamera(({ popup }) => {
    kontekstTimere.splice(0, kontekstTimere.length);
    // En gammel server sender ikke flaget. Da skal poppen stadig komme,
    // ellers forsvinder den bare efter en opgradering af den ene side.
    handleDetections(aktivitet());
    assert.equal(popup.hidden, false, "manglende flag må ikke slå poppen fra");
  });
});

tjek("valideringsfejl bliver læselig tekst, ikke [object Object]", () => {
  // FastAPI svarer med en liste af objekter ved 422. new Error() paa en
  // liste gav bogstaveligt talt "[object Object]" i toasten, saa man
  // ikke kunne se hvad der var galt.
  const liste = [
    { type: "extra_forbidden", loc: ["body", "has_password"], msg: "Extra inputs are not permitted", input: false },
    { type: "string_too_short", loc: ["body", "name"], msg: "String should have at least 1 character", input: "" },
  ];
  assert.ok(!fejltekst(liste).includes("[object Object]"), "listen må ikke blive en [object Object]");
  assert.ok(fejltekst(liste).includes("has_password: Extra inputs are not permitted"), "fältet skal nævnes ved navn");
  assert.ok(fejltekst(liste).includes("name: String should have at least 1 character"), "alle fejl skal med");
  assert.ok(!fejltekst(liste).includes("body."), "'body' skal ikke stå i vejen for det brugbare feltnavn");
  // Almindelige fejl skal stadig virke som tekst.
  assert.equal(fejltekst("Camera not found"), "Camera not found");
  assert.equal(fejltekst(["Login mislykkedes"]), "Login mislykkedes");
  assert.equal(fejltekst(undefined), "Noget gik galt");
  assert.equal(fejltekst([]), "Noget gik galt");
  assert.ok(!fejltekst({ fejl: 1 }).includes("[object Object]"), "et objekt må heller ikke blive [object Object]");
});

tjek("forsideLayout er primaer som standard og kun sekundaer ved klart valg", () => {
  assert.equal(forsideLayout({}), "primary");
  assert.equal(forsideLayout(null), "primary");
  assert.equal(forsideLayout({ forside_layout: "primary" }), "primary");
  assert.equal(forsideLayout({ forside_layout: "secondary" }), "secondary");
  assert.equal(forsideLayout({ forside_layout: "noget-andet" }), "primary");
});

tjek("chorePeriodForTime foelger klokken hen over dagen", () => {
  const klokken = (time) => new Date(2026, 11, 11, time, 0, 0);
  assert.equal(chorePeriodForTime(klokken(0)), "morning");
  assert.equal(chorePeriodForTime(klokken(7)), "morning");
  assert.equal(chorePeriodForTime(klokken(12)), "afternoon");
  assert.equal(chorePeriodForTime(klokken(17)), "afternoon");
  assert.equal(chorePeriodForTime(klokken(18)), "evening");
  assert.equal(chorePeriodForTime(klokken(23)), "evening");
  // I weekenden gaelder weekend-afsnittet hele dagen.
  assert.equal(chorePeriodForTime(klokken(9), true), "weekend");
  assert.equal(chorePeriodForTime(klokken(20), true), "weekend");
});

const gøremålsPayload = (perioder) => ({
  date: "2026-12-11",
  weekend: false,
  columns: [
    {
      name: "Emma",
      color: "#0a84ff",
      total: perioder.reduce((sum, [, chores]) => sum + chores.length, 0),
      done: perioder.reduce((sum, [, chores]) => sum + chores.filter((c) => c.done).length, 0),
      periods: perioder.map(([period, chores]) => ({
        period,
        label: { morning: "Morgen", afternoon: "Eftermiddag", evening: "Aften", weekend: "Weekend" }[period],
        chores,
      })),
    },
  ],
});
const opgave = (id, done = false) => ({ id, title: `Opgave ${id}`, period: "morning", done });

tjek("forsideChoreModel viser det aktuelle afsnit med personer og fremdrift", () => {
  const payload = gøremålsPayload([
    ["morning", [opgave(1, true), opgave(2)]],
    ["afternoon", [opgave(3)]],
  ]);
  const model = forsideChoreModel(payload, new Date(2026, 11, 11, 8, 0, 0));
  assert.equal(model.period, "morning");
  assert.equal(model.label, "Morgen");
  assert.equal(model.total, 2);
  assert.equal(model.done, 1);
  assert.equal(model.complete, false);
  assert.equal(model.columns.length, 1);
  assert.equal(model.columns[0].name, "Emma");
  assert.deepEqual(model.others.map((o) => o.period), ["afternoon"]);
});

tjek("forsideChoreModel springer et tomt afsnit over til det naeste med opgaver", () => {
  // Klokken er 20 (aften), men der er ingen aftengøremål. Panelet skal
  // vise eftermiddagen, ikke stå tomt.
  const payload = gøremålsPayload([["afternoon", [opgave(5)]]]);
  const model = forsideChoreModel(payload, new Date(2026, 11, 11, 20, 0, 0));
  assert.equal(model.period, "afternoon");
  assert.equal(model.total, 1);
});

tjek("forsideChoreModel viser weekend-afsnittet i weekenden", () => {
  const payload = gøremålsPayload([
    ["morning", [opgave(1)]],
    ["weekend", [opgave(9), opgave(10, true)]],
  ]);
  payload.weekend = true;
  const model = forsideChoreModel(payload, new Date(2026, 11, 12, 10, 0, 0));
  assert.equal(model.period, "weekend");
  assert.equal(model.label, "Weekend");
  assert.equal(model.total, 2);
  assert.equal(model.done, 1);
  assert.deepEqual(model.others.map((o) => o.period), ["morning"]);
});

tjek("forsideChoreModel er tom uden gøremål og markerer færdige afsnit", () => {
  const tom = forsideChoreModel({ date: "2026-12-11", weekend: false, columns: [] }, new Date(2026, 11, 11, 8));
  assert.equal(tom.grandTotal, 0);
  assert.equal(tom.columns.length, 0);
  const faerdig = forsideChoreModel(
    gøremålsPayload([["morning", [opgave(1, true)]]]),
    new Date(2026, 11, 11, 8, 0, 0),
  );
  assert.equal(faerdig.complete, true);
  assert.equal(forsideChoreModel(null), null);
});

tjek("seasonTheme er ingen som standard og kun aarstiderne ellers", () => {
  assert.equal(seasonTheme({}), "none");
  assert.equal(seasonTheme(null), "none");
  assert.equal(seasonTheme({ season_theme: "jul" }), "jul");
  assert.equal(seasonTheme({ season_theme: "halloween" }), "halloween");
  assert.equal(seasonTheme({ season_theme: "foraar" }), "foraar");
  assert.equal(seasonTheme({ season_theme: "efteraar" }), "efteraar");
  assert.equal(seasonTheme({ season_theme: "sommer" }), "sommer");
  assert.equal(seasonTheme({ season_theme: "vinter" }), "none");
});

tjek("guirlanden har aarstidens motiver og ingen billeder eller scripts", () => {
  const jul = seasonGarland("jul");
  assert.ok(jul.includes("<svg"));
  assert.ok(jul.includes("<circle")); // lyskædepærer
  assert.ok(seasonGarland("halloween").includes("<ellipse")); // græskar
  assert.ok(seasonGarland("sommer").includes("<polygon")); // vimpel
  assert.ok(seasonGarland("efteraar").includes("<path")); // blade
  const alle = ["jul", "halloween", "foraar", "efteraar", "sommer"].map(seasonGarland).join("");
  assert.ok(!alle.includes("<script"));
  assert.ok(!alle.includes("<img"));
});

tjek("jord-motiverne findes til hver aarstid og intet uden", () => {
  assert.ok(seasonGround("jul").includes("<polygon")); // grantræer
  assert.ok(seasonGround("halloween").includes("<ellipse")); // græskar
  assert.ok(seasonGround("sommer").includes("<circle")); // solsikker
  assert.equal(seasonGround("none"), "");
  assert.equal(seasonGround("vinter"), "");
});

tjek("renderSeasonDecor skjuler laget uden tema og viser sne i julen", () => {
  const root = noopElement;
  renderSeasonDecor("none");
  assert.equal(root.hidden, true);
  assert.equal(root.innerHTML, "");
  renderSeasonDecor("jul");
  assert.equal(root.hidden, false);
  assert.ok(root.innerHTML.includes("season-snow"));
  assert.ok(root.innerHTML.includes("season-garland"));
  renderSeasonDecor("sommer");
  assert.ok(!root.innerHTML.includes("season-snow"));
});

afslut("tjek gennemforsidens logik, alle bestaaet.");
