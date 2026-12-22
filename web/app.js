/// Which page the wall display opens on. "today" was the old start page,
/// so anyone still sitting on that gets moved to the front page once. Any
/// other stored page is a deliberate choice and is left alone.
function startView() {
  const stored = localStorage.getItem("fd-view");
  if (stored === "today") {
    localStorage.setItem("fd-view", "forside");
    return "forside";
  }
  return stored || "forside";
}

const state = {
  summary: null,
  calendarEvents: [],
  schoolEvents: [],
  calendarCursor: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  selectedDate: new Date(),
  schoolWeekStart: startOfWeek(new Date()),
  activeView: startView(),
  refreshTimer: null,
  clockTimer: null,
  themeTimer: null,
  settings: {},
  calendars: [],
  eventReminders: [],
  cameras: [],
  sonos: null,
  sonosTimer: null,
  sonosBusy: false,
  cameraBroken: new Set(),
  cameraLive: new Set(),
  detectKey: null,
  detectDismissedKey: null,
  reminderLists: [],
  icloudNote: null,
  cameraTimer: null,
  cameraRetryTimer: null,
  detectCloseTimer: null,
  detectLiveTimer: null,
  layout: null,
  layoutMode: "auto",
  todayColumns: "4",
  customCss: "",
  layoutDirty: false,
  selectedCard: null,
  aula: null,
  aulaTab: "messages",
  aulaMessages: {},
  aulaOpenThread: "",
  aulaSchoolFallback: [],
  chores: null,
  forsideTab: "events",
  ha: null,
  haDiscovery: null,
  haTimer: null,
  haBusy: false,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const appShell = $("#app-shell");
const loginScreen = $("#login-screen");
const modalRoot = $("#modal-root");
const toastRoot = $("#toast-root");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[character]));
}

/// Ét lille, ensartet SVG-ikonsæt. Funktionelle ikoner må ikke være emoji,
/// fordi de skifter udseende mellem styresystemer og ikke arver farve.
const ICONS = {
  pencil: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m13.5 6.5 3 3"/>',
  trash: '<path d="M4 7h16M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.4 6.1"/><path d="M20 4.5v6.5h-6.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5.5v13l10.5-6.5Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M9 5.5v13M15 5.5v13" stroke-width="3"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/>',
  previous: '<path d="M18 6v12L9 12Z" fill="currentColor" stroke="none"/><path d="M6 6v12"/>',
  next: '<path d="M6 6v12l9-6Z" fill="currentColor" stroke="none"/><path d="M18 6v12"/>',
  volumeOn: '<path d="M4 9.5h3.5L12 6v12L7.5 14.5H4Z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  volumeOff: '<path d="M4 9.5h3.5L12 6v12L7.5 14.5H4Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  star: '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8Z"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 5.4a3 3 0 0 1 0 5.2M17.5 14.2a5.3 5.3 0 0 1 3 4.8"/>',
};

function icon(name, size = 16) {
  const paths = ICONS[name];
  if (!paths) return "";
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

function initials(name) {
  return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function startOfWeek(value) {
  const date = new Date(value);
  const offset = (date.getDay() + 6) % 7;
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - offset);
  return date;
}

function formatDate(value, options = { weekday: "long", day: "numeric", month: "long" }) {
  return new Intl.DateTimeFormat("da-DK", options).format(typeof value === "string" ? parseDateKey(value) : value);
}

function formatShortDate(value) {
  if (!value) return "";
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? parseDateKey(text) : new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return new Intl.DateTimeFormat("da-DK", { day: "numeric", month: "short" }).format(date);
}

function formatTime(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("da-DK", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function eventDateKey(event) {
  return event.local_date || String(event.start_at || "").slice(0, 10);
}

function formatEventTime(event) {
  if (event.all_day) return "Hele dagen";
  const start = event.local_start_time || formatTime(event.start_at);
  const end = event.local_end_time || formatTime(event.end_at);
  return `${start} – ${end}`;
}

function getCookie(name) {
  return document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.split("=").slice(1).join("=") || "";
}

// FastAPI sender valideringsfejl som en liste af objekter, ikke som en
// tekst. new Error() på en liste giver "[object Object]", som forklarer
// intet, så vi skriver felterne ud i stedet.
function fejltekst(detail) {
  if (typeof detail === "string") return detail.trim() || "Noget gik galt";
  if (Array.isArray(detail)) {
    const linjer = detail.map((fejl) => {
      if (!fejl || typeof fejl !== "object") return String(fejl);
      const sted = Array.isArray(fejl.loc) ? fejl.loc.filter((del) => del !== "body").join(".") : "";
      return sted ? `${sted}: ${fejl.msg || "ugyldig værdi"}` : fejl.msg || "ugyldig værdi";
    });
    return linjer.length ? linjer.join(". ") : "Noget gik galt";
  }
  if (detail && typeof detail === "object") return JSON.stringify(detail);
  return "Noget gik galt";
}

async function api(path, options = {}) {
  const request = { credentials: "same-origin", ...options, headers: { ...(options.headers || {}) } };
  if (request.body && !(request.body instanceof FormData)) {
    request.headers["Content-Type"] = "application/json";
    if (typeof request.body !== "string") request.body = JSON.stringify(request.body);
  }
  if (["POST", "PUT", "PATCH", "DELETE"].includes((request.method || "GET").toUpperCase())) {
    const csrf = getCookie("fd_csrf");
    if (csrf) request.headers["X-FD-CSRF"] = csrf;
  }
  const response = await fetch(path, request);
  if (response.status === 401) {
    // En enkelt anmodning må ikke smide brugeren ud. Først spørger vi
    // serveren, om sessionen stadig er gyldig, og logger først ud når den
    // virkelig er væk. Ellers ville ét fejlsving kaste brugeren på
    // loginskærmen hvert 60. sekund, selv om han stadig er logget ind.
    if (!(await sessionStillValid())) showLogin();
    throw new Error("Login required");
  }
  const payload = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(fejltekst(payload.detail));
  return payload;
}

/// Spørger serveren om sessionen stadig holder, uden at bruge api(), så
/// den ikke kan kalde sig selv rekursivt.
async function sessionStillValid() {
  try {
    const response = await fetch("/api/auth/status", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) return false;
    const status = await response.json().catch(() => ({}));
    return status.authenticated === true;
  } catch {
    // Kan ikke nå serveren, så vi kan ikke bevise at sessionen er væk.
    return true;
  }
}

function setConnection(online, label) {
  const pill = $("#connection-pill");
  pill.classList.toggle("online", online);
  pill.classList.toggle("offline", !online);
  pill.innerHTML = `<span class="status-dot"></span> ${escapeHtml(label || (online ? "Opdateret" : "Offline"))}`;
}

function showToast(message, error = false) {
  const toast = document.createElement("div");
  toast.className = `toast${error ? " error" : ""}`;
  toast.textContent = message;
  toastRoot.append(toast);
  window.setTimeout(() => toast.remove(), 3600);
}

function showLogin() {
  if (state.clockTimer) window.clearInterval(state.clockTimer);
  if (state.refreshTimer) window.clearInterval(state.refreshTimer);
  if (state.cameraTimer) window.clearInterval(state.cameraTimer);
  state.cameraTimer = null;
  if (state.sonosTimer) window.clearInterval(state.sonosTimer);
  state.sonosTimer = null;
  if (state.cameraRetryTimer) window.clearTimeout(state.cameraRetryTimer);
  state.cameraRetryTimer = null;
  if (state.themeTimer) window.clearInterval(state.themeTimer);
  state.themeTimer = null;
  if (state.haTimer) window.clearInterval(state.haTimer);
  state.haTimer = null;
  stopDetectTimers();
  appShell.hidden = true;
  loginScreen.hidden = false;
  window.setTimeout(() => $("#login-password")?.focus(), 0);
}

function showApp() {
  loginScreen.hidden = true;
  appShell.hidden = false;
  fitForsideHoursIcons($("#forside-hours"));
  updateClock();
  if (state.clockTimer) window.clearInterval(state.clockTimer);
  state.clockTimer = window.setInterval(updateClock, 1000);
  if (state.refreshTimer) window.clearInterval(state.refreshTimer);
  state.refreshTimer = window.setInterval(() => loadSummary(true), 60000);
  if (state.haTimer) window.clearInterval(state.haTimer);
  state.haTimer = window.setInterval(() => {
    if (state.activeView !== "forside") return;
    if (state.forsideTab === "events" && !state.settings?.homeassistant_configured) return;
    loadHaState();
  }, 15000);
  watchTheme();
  loadCameras(true);
  if (state.settings.notes_imap_configured) loadIcloudNote(true);
  measureChrome();
  window.addEventListener("resize", measureChrome);
  if (window.ResizeObserver) new ResizeObserver(measureChrome).observe(document.querySelector(".topbar"));
}

/// Topbar og navigation er sticky, så oversigten skal trække deres højde fra
/// skærmhøjeden for at kunne fylde resten uden at siden kommer til at scrolle.
function measureChrome() {
  const topbar = document.querySelector(".topbar");
  const nav = document.querySelector(".main-nav");
  if (!topbar || !nav) return;
  const chrome = Math.round(topbar.getBoundingClientRect().height + nav.getBoundingClientRect().height);
  // Forsiden og "I dag" må fylde præcis den plads der er tilbage. Træk
  // både footer og content-padding fra, ellers bliver siden højere end
  // vinduet, scrollbaren dukker op, og alle kasser rykker sideværts.
  const content = document.querySelector(".content");
  const footer = document.querySelector(".app-footer");
  let available = window.innerHeight - chrome;
  if (content && typeof getComputedStyle === "function") {
    const style = getComputedStyle(content);
    available -= (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  }
  if (footer) available -= footer.getBoundingClientRect().height;
  const root = document.documentElement.style;
  // Navigationen klæber under topbaren, og topbaren skifter højde på mobil
  // og på forsiden. Derfor måles den i stedet for at stå fast i CSS'en.
  root.setProperty("--topbar-height", `${Math.round(topbar.getBoundingClientRect().height)}px`);
  root.setProperty("--chrome-height", `${chrome}px`);
  root.setProperty("--view-height", `${Math.max(320, Math.round(available))}px`);
}

function updateClock() {
  const now = new Date();
  const showSeconds = state.summary?.settings?.show_seconds !== "false";
  $("#clock").textContent = new Intl.DateTimeFormat("da-DK", { hour: "2-digit", minute: "2-digit", second: showSeconds ? "2-digit" : undefined }).format(now);
  $("#top-date").textContent = formatDate(now);
  const forsideClock = $("#forside-clock");
  if (forsideClock) {
    forsideClock.textContent = new Intl.DateTimeFormat("da-DK", { hour: "2-digit", minute: "2-digit" }).format(now);
  }
  const weekday = $("#forside-weekday");
  const day = $("#forside-day");
  if (weekday && day) {
    weekday.textContent = formatDate(now, { weekday: "long" });
    day.textContent = formatDate(now, { day: "numeric", month: "long" });
  }
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 11) return "Godmorgen";
  if (hour < 17) return "God eftermiddag";
  return "Godaften";
}

/// "07:30" bliver 450 minutter. Noget der ikke ligner et klokkeslæt
/// giver standardværdien, så en tom indstilling ikke sortérer sort.
function clockMinutes(value, fallback) {
  const dele = String(value == null ? "" : value).split(":");
  if (dele.length !== 2) return fallback;
  const time = Number(dele[0]);
  const minut = Number(dele[1]);
  if (!Number.isFinite(time) || !Number.isFinite(minut)) return fallback;
  if (time < 0 || time > 23 || minut < 0 || minut > 59) return fallback;
  return time * 60 + minut;
}

/// Which theme is showing. "auto" follows the clock, so the wall display
/// is not a lamp in a dark living room at midnight. The night stretch runs
/// from the evening cut-off to the morning one, and it wraps around
/// midnight, so the test has to handle both orderings of the two times.
function themeForNow(settings, now = new Date()) {
  const valgt = String((settings && settings.theme) || "auto").toLowerCase();
  if (valgt === "dark" || valgt === "light") return valgt;
  const nu = now.getHours() * 60 + now.getMinutes();
  const dag = clockMinutes(settings && settings.theme_day_start, 7 * 60);
  const nat = clockMinutes(settings && settings.theme_night_start, 20 * 60);
  const erLys = nat > dag ? nu >= dag && nu < nat : nu >= dag || nu < nat;
  return erLys ? "light" : "dark";
}

/// Puts the theme on <html>, so the whole stylesheet flips at once, and
/// drags the browser's own colours along with it.
function applyTheme(settings) {
  const tema = themeForNow(settings);
  const rod = document.documentElement;
  if (rod.dataset.theme !== tema) {
    rod.dataset.theme = tema;
    rod.style.colorScheme = tema;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", tema === "light" ? "#eef2fb" : "#0b1020");
    // Remembered so a reload does not flash the wrong theme while the
    // server is still answering.
    try { localStorage.setItem("fd-theme", tema); } catch (error) { /* privat browsertilstand */ }
  }
  return tema;
}


/* ---- Sæson-tema ----
   Ren CSS/SVG-dekoration uden scripts, der kører. Det eneste der bevæger
   sig, er sneen i jul, og det sker med én langsom transform-animation
   (hardware-accelereret), så temaet ikke bruger ekstra CPU eller varme.
   Guirlanden hænger langs den øverste kant, jord-motiverne (træer,
   græskar …) står kun i hjørnerne på forsiden, og intet fanger klik. */

const SEASON_THEMES = ["jul", "halloween", "foraar", "efteraar", "sommer"];

function seasonTheme(settings = state.settings) {
  return SEASON_THEMES.includes(settings?.season_theme) ? settings.season_theme : "none";
}

function seasonLeaf(x, y, rotation, scale, color) {
  return `<path d="M0 -9 C6 -3 7 4 0 10 C-7 4 -6 -3 0 -9Z" fill="${color}" transform="translate(${x} ${y}) rotate(${rotation}) scale(${scale})"/>`;
}

function seasonGarlandMotif(kind, x, y, color, index) {
  if (kind === "jul") {
    return `<circle cx="${x}" cy="${y + 12}" r="10" fill="${color}" opacity="0.16"/><line x1="${x}" y1="${y}" x2="${x}" y2="${y + 6}" stroke="#6d7268" stroke-width="1.6"/><circle cx="${x}" cy="${y + 13}" r="5" fill="${color}"/>`;
  }
  if (kind === "halloween") {
    if (index % 4 === 3) {
      return `<path d="M-11 0 C-7 -6 -2 -5 0 -1 C2 -5 7 -6 11 0 C7 2 3 2 0 1 C-3 2 -7 2 -11 0Z" fill="#8d81a8" transform="translate(${x} ${y + 8})"/>`;
    }
    return `<ellipse cx="${x}" cy="${y + 9}" rx="9" ry="7.5" fill="${color}"/><path d="M${x} ${y + 2} q1 -4 4 -5" fill="none" stroke="#7fa05c" stroke-width="2" stroke-linecap="round"/><path d="M${x - 3} ${y + 3} q-2 6 0 12 M${x + 3} ${y + 3} q2 6 0 12" fill="none" stroke="rgba(90,40,0,0.35)" stroke-width="1.4"/>`;
  }
  if (kind === "foraar") {
    return `<circle cx="${x - 4}" cy="${y + 5}" r="4.6" fill="${color}"/><circle cx="${x + 4}" cy="${y + 5}" r="4.6" fill="${color}"/><circle cx="${x}" cy="${y + 1}" r="4.6" fill="${color}"/><circle cx="${x}" cy="${y + 5}" r="1.9" fill="#e9c46a"/>`;
  }
  if (kind === "efteraar") {
    return seasonLeaf(x, y + 8, (index * 47) % 70 - 35, 1, color);
  }
  return `<polygon points="${x - 8},${y + 1} ${x + 8},${y + 1} ${x},${y + 17}" fill="${color}"/>`;
}

function seasonGarland(kind) {
  const palettes = {
    jul: ["#e0a83e", "#c9605a", "#7fae7f", "#7d9fc4"],
    halloween: ["#cf7a32", "#bd6a2a", "#dc8a42"],
    foraar: ["#e8a7b8", "#f2c4ce", "#e58aa5"],
    efteraar: ["#c97b43", "#b45a32", "#d9a441", "#96613c"],
    sommer: ["#dfa05f", "#87b06a", "#7fb3c0", "#e5cf7d"],
  };
  const wires = { jul: "#5b6b52", halloween: "#6a5f78", foraar: "#8a7a68", efteraar: "#7a6248", sommer: "#9a8f78" };
  const palette = palettes[kind] || palettes.jul;
  const motifs = [];
  for (let i = 0; i < 22; i += 1) {
    const x = Math.round((i + 0.5) * (1440 / 22));
    const y = Math.round(4 + 26 * Math.sin(Math.PI * (x % 720) / 720));
    motifs.push(seasonGarlandMotif(kind, x, y, palette[i % palette.length], i));
  }
  return `<svg class="season-garland" viewBox="0 0 1440 72" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path d="M-10 4 C240 40 480 40 720 4 C960 40 1200 40 1450 4" fill="none" stroke="${wires[kind] || wires.jul}" stroke-width="2" opacity="0.55"/>${motifs.join("")}</svg>`;
}

function seasonSunflower(cx, cy, scale) {
  const petals = [];
  for (let i = 0; i < 8; i += 1) {
    petals.push(`<ellipse cx="0" cy="-16" rx="6" ry="13" fill="#e9c46a" transform="rotate(${i * 45})"/>`);
  }
  return `<g transform="translate(${cx} ${cy}) scale(${scale})">${petals.join("")}<circle r="10" fill="#7a5138"/><circle r="5.5" fill="#5d3d29"/></g>`;
}

function seasonGround(kind) {
  let art = "";
  if (kind === "jul") {
    art = `<svg viewBox="0 0 120 160" aria-hidden="true"><circle cx="60" cy="11" r="10" fill="#e8c85a" opacity="0.25"/><circle cx="60" cy="11" r="5" fill="#e8c85a"/><rect x="54" y="132" width="12" height="20" rx="3" fill="#7a5138"/><polygon points="60,14 92,64 28,64" fill="#39684a"/><polygon points="60,46 100,100 20,100" fill="#2f5d3e"/><polygon points="60,80 106,138 14,138" fill="#264d34"/><ellipse cx="44" cy="62" rx="10" ry="3" fill="#ffffff" opacity="0.5"/><ellipse cx="80" cy="98" rx="11" ry="3" fill="#ffffff" opacity="0.45"/><circle cx="40" cy="90" r="4" fill="#e0a83e"/><circle cx="78" cy="98" r="4" fill="#c9605a"/><circle cx="58" cy="118" r="4" fill="#7d9fc4"/><circle cx="84" cy="124" r="4" fill="#e0a83e"/><circle cx="44" cy="126" r="4" fill="#c9605a"/></svg>`;
  } else if (kind === "halloween") {
    art = `<svg viewBox="0 0 170 120" aria-hidden="true"><path d="M88 42 q4 -14 15 -17" fill="none" stroke="#6b8f4e" stroke-width="8" stroke-linecap="round"/><ellipse cx="86" cy="80" rx="52" ry="40" fill="#cf7a32"/><path d="M86 42 C70 58 70 102 86 118 M86 42 C102 58 102 102 86 118" fill="none" stroke="rgba(90,40,0,0.35)" stroke-width="4"/><ellipse cx="30" cy="95" rx="26" ry="20" fill="#bd6a2a"/><path d="M30 77 C22 88 22 102 30 113" fill="none" stroke="rgba(90,40,0,0.35)" stroke-width="3"/><ellipse cx="142" cy="99" rx="20" ry="16" fill="#dc8a42"/><circle cx="78" cy="72" r="5" fill="#3a2b20"/><circle cx="96" cy="72" r="5" fill="#3a2b20"/></svg>`;
  } else if (kind === "foraar") {
    art = `<svg viewBox="0 0 170 130" aria-hidden="true"><path d="M42 128 C40 100 44 70 42 52 M86 128 C86 96 84 62 86 34 M126 128 C128 104 122 78 126 62" fill="none" stroke="#5f7f4a" stroke-width="4" stroke-linecap="round"/><ellipse cx="58" cy="102" rx="14" ry="6" fill="#6d9153" transform="rotate(-28 58 102)"/><ellipse cx="112" cy="96" rx="14" ry="6" fill="#6d9153" transform="rotate(24 112 96)"/><circle cx="34" cy="46" r="10" fill="#e8a7b8"/><circle cx="50" cy="46" r="10" fill="#e8a7b8"/><circle cx="42" cy="38" r="10" fill="#f2c4ce"/><circle cx="42" cy="46" r="5" fill="#e9c46a"/><circle cx="86" cy="28" r="11" fill="#e58aa5"/><circle cx="74" cy="36" r="10" fill="#f2c4ce"/><circle cx="98" cy="36" r="10" fill="#f2c4ce"/><circle cx="86" cy="34" r="5.5" fill="#e9c46a"/><circle cx="118" cy="56" r="9" fill="#e8a7b8"/><circle cx="134" cy="56" r="9" fill="#e8a7b8"/><circle cx="126" cy="49" r="9" fill="#f2c4ce"/><circle cx="126" cy="56" r="4.5" fill="#e9c46a"/><path d="M14 130 q4 -18 10 -22 M160 130 q-4 -18 -10 -22" fill="none" stroke="#5f7f4a" stroke-width="3.5" stroke-linecap="round"/></svg>`;
  } else if (kind === "efteraar") {
    const leaves = [
      [28, 104, -24, 2.6, "#c97b43"], [66, 112, 18, 3, "#b45a32"], [104, 106, -8, 2.4, "#d9a441"],
      [138, 112, 32, 2.8, "#96613c"], [48, 92, 44, 2, "#d9a441"], [120, 92, -38, 2.1, "#c97b43"],
    ];
    art = `<svg viewBox="0 0 170 130" aria-hidden="true">${leaves.map(([x, y, r, sc, c]) => seasonLeaf(x, y, r, sc, c)).join("")}</svg>`;
  } else if (kind === "sommer") {
    art = `<svg viewBox="0 0 170 160" aria-hidden="true"><path d="M52 158 C50 124 56 96 50 64 M118 158 C120 130 112 108 118 82" fill="none" stroke="#5f7f4a" stroke-width="5" stroke-linecap="round"/><ellipse cx="70" cy="118" rx="18" ry="8" fill="#6d9153" transform="rotate(-26 70 118)"/><ellipse cx="102" cy="128" rx="16" ry="7" fill="#6d9153" transform="rotate(22 102 128)"/>${seasonSunflower(50, 48, 1.15)}${seasonSunflower(120, 66, 0.8)}</svg>`;
  }
  if (!art) return "";
  return `<span class="season-ground season-ground--left">${art}</span><span class="season-ground season-ground--right">${art}</span>`;
}

function renderSeasonDecor(season) {
  const root = $("#season-decor");
  if (!root) return;
  if (!season || season === "none") {
    root.hidden = true;
    root.innerHTML = "";
    return;
  }
  root.hidden = false;
  root.innerHTML = `${seasonGarland(season)}${season === "jul" ? `<div class="season-snow"></div>` : ""}${seasonGround(season)}`;
}

function applySeasonTheme(settings = state.settings) {
  const season = seasonTheme(settings);
  document.documentElement.dataset.season = season;
  renderSeasonDecor(season);
  return season;
}

/// Watches the clock so an automatic switch happens without a reload.
function watchTheme() {
  if (state.themeTimer) clearInterval(state.themeTimer);
  state.themeTimer = setInterval(function () {
    if (themeForNow(state.settings) !== document.documentElement.dataset.theme) {
      applyTheme(state.settings);
    }
  }, 30000);
}

function renderSummary() {
  const summary = state.summary;
  if (!summary) return;
  const settings = summary.settings || {};
  state.settings = settings;
  applyTheme(settings);
  applySeasonTheme(settings);
  const displayName = settings.display_name || "Familiedashboard";
  $("#brand-title").textContent = displayName;
  $("#brand-subtitle").textContent = settings.location_name || "Din families hjem";
  $("#hero-greeting").textContent = settings.greeting || greeting();
  $("#hero-title").textContent = settings.header_title || "Familietid";
  const today = summary.date || localDateKey(new Date());
  const calendarEvents = (summary.events || []).filter((event) => event.source_kind !== "school");
  const schoolEvents = (summary.events || []).filter((event) => event.source_kind === "school");
  const todayEvents = calendarEvents.filter((event) => eventDateKey(event) === today);
  const todaySchoolEvents = schoolEvents.filter((event) => eventDateKey(event) === today);
  $("#today-event-count").textContent = todayEvents.length;
  $("#today-event-foot").textContent = todayEvents.length ? (todayEvents.length === 1 ? "familieaftale i dag" : "familieaftaler i dag") : "Ingen familieaftaler";
  const nextBirthday = (summary.birthdays || [])[0];
  $("#next-birthday-count").textContent = nextBirthday ? (nextBirthday.days_until === 0 ? "I dag" : `${nextBirthday.days_until}d`) : "—";
  $("#next-birthday-name").textContent = nextBirthday ? nextBirthday.name : "Endnu ingen fødselsdage";
  renderWeather(summary.weather, settings);
  renderTodayEvents(calendarEvents);
  renderTodaySchoolEvents(todaySchoolEvents);
  renderBirthdayPreview(summary.birthdays || []);
  renderForside(summary);
  // Det sekundære layout viser dagens gøremål på forsiden. De hentes
  // stille med, når forsiden vises (eller ved en ny dag), så afsnittet
  // kan skifte hen over dagen uden at skærmen skal genindlæses.
  const dayChanged = !state.chores || state.chores.date !== localDateKey(new Date());
  if (forsideLayout(settings) === "secondary" && (state.activeView === "forside" || dayChanged)) {
    loadChores(true);
  }
  renderMembers(summary.members || []);
  renderChecklist(summary.checklist || []);
  renderBirthdayGrid(summary.birthdays || []);
  renderSources(summary.sources || []);
  renderFrames(summary.frames || []);
  loadLayout(summary.settings || {});
  applyTodayLayout();
  if (state.activeView === "layout") renderLayoutEditor();
  renderSettings(summary);
  renderIcloudNote();
  $("#last-updated").textContent = `Opdateret ${formatTime(summary.generated_at)}`;
  $("#dashboard-url").textContent = window.location.origin;
}

// Hele WMO-tabellen. Den gamle liste havde huljer, saa almindelig
// skyet regn faldt tilbage til et klipletegn, naar koden var 53 eller 55.
const WEATHER_GLYPHS = {
  0: "☼", 1: "◐", 2: "◒", 3: "☁", 45: "≈", 48: "≈",
  51: "·", 53: "·", 55: "·", 56: "·", 57: "·",
  61: "·", 63: "·", 65: "·", 66: "·", 67: "·",
  71: "❄", 73: "❄", 75: "❄", 77: "❄",
  80: "·", 81: "·", 82: "·", 85: "·", 86: "·",
  95: "ϟ", 96: "ϟ", 99: "ϟ",
};

const WEATHER_ICONS_SVG = {
  meteocons: {
    0: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="clear-day__clear-day"><g id="clear-day__Sun"><circle id="clear-day__Core" cx="64" cy="64" r="19.5" fill="url(#clear-day__paint0_linear_1802_5186)" stroke="#f8af18"/><g id="clear-day__Rays"><path fill="#f8af18" d="M61 19a3 3 0 1 1 6 0v14a3 3 0 0 1-6 0zM93.699 30.059A3 3 0 1 1 97.94 34.3l-9.9 9.9a3 3 0 1 1-4.242-4.243zM109 61a3 3 0 1 1 0 6H95a3 3 0 1 1 0-6zM97.941 93.699a3 3 0 1 1-4.243 4.242l-9.899-9.9a3 3 0 1 1 4.243-4.242zM61 95a3 3 0 1 1 6 0v14a3 3 0 1 1-6 0zM39.958 83.799a3 3 0 1 1 4.243 4.243l-9.9 9.9a3 3 0 1 1-4.242-4.243zM33 61a3 3 0 1 1 0 6H19a3 3 0 0 1 0-6zM44.201 39.958a3 3 0 1 1-4.243 4.243l-9.9-9.9a3 3 0 1 1 4.243-4.242z"/><animateTransform attributeName="transform" begin="0s" dur="6s" repeatCount="indefinite" type="rotate" values="0 64.0 64.0;360 64.0 64.0"/></g></g></g><defs><linearGradient id="clear-day__paint0_linear_1802_5186" x1="64" x2="64" y1="44" y2="84" gradientUnits="userSpaceOnUse"><stop stop-color="#fbbf24"/><stop offset="1" stop-color="#f8af18"/></linearGradient></defs></svg>',
    1: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="mostly-clear-day__mostly-clear-day" clip-path="url(#mostly-clear-day__clip0_1858_8340)"><g id="mostly-clear-day__Sky"><g id="mostly-clear-day__Sun"><circle id="mostly-clear-day__Core" cx="50" cy="62" r="12.5" fill="url(#mostly-clear-day__paint0_linear_1858_8340)" stroke="#f8af18"/><g id="mostly-clear-day__Rays"><path fill="#f8af18" d="M48 32a2 2 0 1 1 4 0v9.333a2 2 0 1 1-4 0zM69.799 39.373a2 2 0 1 1 2.828 2.828l-6.6 6.6a2 2 0 0 1-2.828-2.829zM80 60a2 2 0 1 1 0 4h-9.333a2 2 0 1 1 0-4zM72.627 81.799a2 2 0 1 1-2.828 2.828l-6.6-6.6a2 2 0 0 1 2.829-2.828zM48 82.667a2 2 0 1 1 4 0V92a2 2 0 1 1-4 0zM33.972 75.2a2 2 0 0 1 2.829 2.828l-6.6 6.6a2 2 0 1 1-2.828-2.829zM29.333 60a2 2 0 1 1 0 4H20a2 2 0 1 1 0-4zM36.8 45.972a2 2 0 0 1-2.828 2.829l-6.6-6.6a2 2 0 1 1 2.829-2.828z"/><animateTransform attributeName="transform" begin="0s" dur="6s" repeatCount="indefinite" type="rotate" values="0 50.0 62.0;360 50.0 62.0"/></g></g><g id="mostly-clear-day__Clouds"><g id="mostly-clear-day__Cloud"><path id="mostly-clear-day__Cloud_2" fill="url(#mostly-clear-day__paint1_linear_1858_8340)" stroke="#e6effc" stroke-miterlimit="10" d="M58.014 59.889c3.322-5.529 10.351-7.921 16.294-5.364 5.984 2.575 9.206 9.392 7.678 15.698l-.156.647.665-.03c4.915-.22 9.005 3.93 9.005 8.82 0 4.737-3.855 8.839-8.617 8.839-12.371-.011-24.747.001-37.116.001-4.784.001-8.79-3.869-9.226-8.612-.437-4.752 2.796-9.317 7.5-10.23l.477-.094-.08-.48c-.558-3.337.853-6.826 3.625-8.764 2.735-1.911 6.422-2.019 9.26-.263l.43.265z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g></g><defs><linearGradient id="mostly-clear-day__paint0_linear_1858_8340" x1="50" x2="50" y1="49" y2="75" gradientUnits="userSpaceOnUse"><stop stop-color="#fbbf24"/><stop offset="1" stop-color="#f8af18"/></linearGradient><linearGradient id="mostly-clear-day__paint1_linear_1858_8340" x1="64.001" x2="64.001" y1="53" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="mostly-clear-day__clip0_1858_8340"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    2: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="partly-cloudy-day__partly-cloudy-day" clip-path="url(#partly-cloudy-day__clip0_1858_8241)"><g id="partly-cloudy-day__Sky"><g id="partly-cloudy-day__Sun"><circle id="partly-cloudy-day__Core" cx="39" cy="51" r="8.5" fill="url(#partly-cloudy-day__paint0_linear_1858_8241)" stroke="#f8af18"/><g id="partly-cloudy-day__Rays"><path fill="#f8af18" d="M37.688 31.313a1.312 1.312 0 1 1 2.624 0v6.125a1.312 1.312 0 1 1-2.624 0zM51.993 36.15a1.312 1.312 0 1 1 1.856 1.857l-4.33 4.33a1.312 1.312 0 1 1-1.857-1.855zM58.688 49.688a1.312 1.312 0 1 1 0 2.624h-6.126a1.312 1.312 0 1 1 0-2.624zM53.85 63.993a1.312 1.312 0 1 1-1.857 1.856l-4.33-4.33a1.312 1.312 0 1 1 1.855-1.857zM37.688 64.563a1.312 1.312 0 1 1 2.624 0v6.124a1.312 1.312 0 1 1-2.624 0zM28.482 59.662a1.312 1.312 0 1 1 1.856 1.856l-4.331 4.331a1.312 1.312 0 1 1-1.856-1.856zM25.438 49.688a1.312 1.312 0 1 1 0 2.624h-6.125a1.312 1.312 0 1 1 0-2.624zM30.338 40.482a1.312 1.312 0 1 1-1.856 1.856l-4.331-4.331a1.312 1.312 0 1 1 1.856-1.856z"/><animateTransform attributeName="transform" begin="0s" dur="6s" repeatCount="indefinite" type="rotate" values="0 39.0 51.0;360 39.0 51.0"/></g></g><g id="partly-cloudy-day__Clouds"><g id="partly-cloudy-day__Cloud"><path id="partly-cloudy-day__Cloud_2" fill="url(#partly-cloudy-day__paint1_linear_1858_8241)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g></g><defs><linearGradient id="partly-cloudy-day__paint0_linear_1858_8241" x1="39" x2="39" y1="42" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#fbbf24"/><stop offset="1" stop-color="#f8af18"/></linearGradient><linearGradient id="partly-cloudy-day__paint1_linear_1858_8241" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="partly-cloudy-day__clip0_1858_8241"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    3: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="overcast__overcast" clip-path="url(#overcast__clip0_1858_8153)"><g id="overcast__Sky"><g id="overcast__Clouds"><g id="overcast__Secondary Cloud"><path id="overcast__Cloud" fill="url(#overcast__paint0_linear_1858_8153)" stroke="#94a3b8" stroke-miterlimit="10" d="M83.84 48.693c2.404-3.735 7.375-5.164 11.478-3.516 4.043 1.624 6.496 6.012 5.392 10.26l-.17.653.675-.029c3.281-.137 6.285 2.404 6.285 5.713 0 3.202-2.831 5.726-6.011 5.726H74.977c-3.21 0-6.132-2.382-6.448-5.593-.315-3.2 2.088-6.066 5.235-6.636l.491-.09-.088-.49c-.394-2.198.645-4.442 2.518-5.664 1.925-1.256 4.492-1.32 6.483-.17l.413.237z"/><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 -3;0 0;0 -3"/></g><g id="overcast__Cloud_2"><path id="overcast__Cloud_3" fill="url(#overcast__paint1_linear_1858_8153)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g></g></g><defs><linearGradient id="overcast__paint0_linear_1858_8153" x1="88" x2="88" y1="44" y2="68" gradientUnits="userSpaceOnUse"><stop stop-color="#b0bccd"/><stop offset="1" stop-color="#94a3b8"/></linearGradient><linearGradient id="overcast__paint1_linear_1858_8153" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="overcast__clip0_1858_8153"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    45: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="fog__fog" clip-path="url(#fog__clip0_1858_9374)"><g id="fog__Sky"><g id="fog__Clouds"><g id="fog__Cloud"><path id="fog__Cloud_2" fill="url(#fog__paint0_linear_1858_9374)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="fog__Precipitation"><path id="fog__Line 2" stroke="#e2e8f0" stroke-linecap="round" stroke-miterlimit="10" stroke-width="3" d="M40 95h48"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;3 0;0 0"/></path><path id="fog__Line 1" stroke="#e2e8f0" stroke-linecap="round" stroke-miterlimit="10" stroke-width="3" d="M40 103h48"><animateTransform attributeName="transform" begin="-2.8s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;3 0;0 0"/></path></g></g><defs><linearGradient id="fog__paint0_linear_1858_9374" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="fog__clip0_1858_9374"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    48: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="fog__fog" clip-path="url(#fog__clip0_1858_9374)"><g id="fog__Sky"><g id="fog__Clouds"><g id="fog__Cloud"><path id="fog__Cloud_2" fill="url(#fog__paint0_linear_1858_9374)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="fog__Precipitation"><path id="fog__Line 2" stroke="#e2e8f0" stroke-linecap="round" stroke-miterlimit="10" stroke-width="3" d="M40 95h48"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;3 0;0 0"/></path><path id="fog__Line 1" stroke="#e2e8f0" stroke-linecap="round" stroke-miterlimit="10" stroke-width="3" d="M40 103h48"><animateTransform attributeName="transform" begin="-2.8s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;3 0;0 0"/></path></g></g><defs><linearGradient id="fog__paint0_linear_1858_9374" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="fog__clip0_1858_9374"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    51: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="drizzle__drizzle" clip-path="url(#drizzle__clip0_1858_8512)"><g id="drizzle__Sky"><g id="drizzle__Clouds"><g id="drizzle__Cloud"><path id="drizzle__Cloud_2" fill="url(#drizzle__paint0_linear_1858_8512)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="drizzle__Precipitation"><g id="drizzle__Raindrops"><path id="drizzle__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 87v3"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="drizzle__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 87v3"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="drizzle__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 87v3"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="drizzle__paint0_linear_1858_8512" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="drizzle__clip0_1858_8512"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    53: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="drizzle__drizzle" clip-path="url(#drizzle__clip0_1858_8512)"><g id="drizzle__Sky"><g id="drizzle__Clouds"><g id="drizzle__Cloud"><path id="drizzle__Cloud_2" fill="url(#drizzle__paint0_linear_1858_8512)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="drizzle__Precipitation"><g id="drizzle__Raindrops"><path id="drizzle__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 87v3"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="drizzle__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 87v3"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="drizzle__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 87v3"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="drizzle__paint0_linear_1858_8512" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="drizzle__clip0_1858_8512"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    55: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="drizzle__drizzle" clip-path="url(#drizzle__clip0_1858_8512)"><g id="drizzle__Sky"><g id="drizzle__Clouds"><g id="drizzle__Cloud"><path id="drizzle__Cloud_2" fill="url(#drizzle__paint0_linear_1858_8512)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="drizzle__Precipitation"><g id="drizzle__Raindrops"><path id="drizzle__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 87v3"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="drizzle__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 87v3"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="drizzle__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 87v3"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="drizzle__paint0_linear_1858_8512" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="drizzle__clip0_1858_8512"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    56: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="sleet__sleet" clip-path="url(#sleet__clip0_1858_9090)"><g id="sleet__Sky"><g id="sleet__Clouds"><g id="sleet__Cloud"><path id="sleet__Cloud_2" fill="url(#sleet__paint0_linear_1858_9090)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="sleet__Precipitation"><g id="sleet__Snowflakes"><path id="sleet__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g><g id="sleet__Raindrops"><path id="sleet__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 88v3"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 88v3"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 88v3"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="sleet__paint0_linear_1858_9090" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="sleet__clip0_1858_9090"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    57: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="sleet__sleet" clip-path="url(#sleet__clip0_1858_9090)"><g id="sleet__Sky"><g id="sleet__Clouds"><g id="sleet__Cloud"><path id="sleet__Cloud_2" fill="url(#sleet__paint0_linear_1858_9090)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="sleet__Precipitation"><g id="sleet__Snowflakes"><path id="sleet__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g><g id="sleet__Raindrops"><path id="sleet__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 88v3"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 88v3"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 88v3"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="sleet__paint0_linear_1858_9090" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="sleet__clip0_1858_9090"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    61: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="rain__rain" clip-path="url(#rain__clip0_1858_8370)"><g id="rain__Sky"><g id="rain__Clouds"><g id="rain__Cloud"><path id="rain__Cloud_2" fill="url(#rain__paint0_linear_1858_8370)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="rain__Precipitation"><g id="rain__Raindrops"><path id="rain__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 83v12"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 83v12"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 83v12"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="rain__paint0_linear_1858_8370" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="rain__clip0_1858_8370"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    63: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="rain__rain" clip-path="url(#rain__clip0_1858_8370)"><g id="rain__Sky"><g id="rain__Clouds"><g id="rain__Cloud"><path id="rain__Cloud_2" fill="url(#rain__paint0_linear_1858_8370)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="rain__Precipitation"><g id="rain__Raindrops"><path id="rain__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 83v12"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 83v12"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 83v12"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="rain__paint0_linear_1858_8370" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="rain__clip0_1858_8370"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    65: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="rain__rain" clip-path="url(#rain__clip0_1858_8370)"><g id="rain__Sky"><g id="rain__Clouds"><g id="rain__Cloud"><path id="rain__Cloud_2" fill="url(#rain__paint0_linear_1858_8370)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="rain__Precipitation"><g id="rain__Raindrops"><path id="rain__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 83v12"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 83v12"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 83v12"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="rain__paint0_linear_1858_8370" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="rain__clip0_1858_8370"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    66: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="sleet__sleet" clip-path="url(#sleet__clip0_1858_9090)"><g id="sleet__Sky"><g id="sleet__Clouds"><g id="sleet__Cloud"><path id="sleet__Cloud_2" fill="url(#sleet__paint0_linear_1858_9090)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="sleet__Precipitation"><g id="sleet__Snowflakes"><path id="sleet__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g><g id="sleet__Raindrops"><path id="sleet__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 88v3"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 88v3"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 88v3"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="sleet__paint0_linear_1858_9090" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="sleet__clip0_1858_9090"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    67: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="sleet__sleet" clip-path="url(#sleet__clip0_1858_9090)"><g id="sleet__Sky"><g id="sleet__Clouds"><g id="sleet__Cloud"><path id="sleet__Cloud_2" fill="url(#sleet__paint0_linear_1858_9090)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="sleet__Precipitation"><g id="sleet__Snowflakes"><path id="sleet__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g><g id="sleet__Raindrops"><path id="sleet__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 88v3"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 88v3"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="sleet__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 88v3"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="sleet__paint0_linear_1858_9090" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="sleet__clip0_1858_9090"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    71: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="snow__snow" clip-path="url(#snow__clip0_1858_8860)"><g id="snow__Sky"><g id="snow__Clouds"><g id="snow__Cloud"><path id="snow__Cloud_2" fill="url(#snow__paint0_linear_1858_8860)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="snow__Precipitation"><g id="snow__Snowflakes"><path id="snow__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="snow__paint0_linear_1858_8860" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="snow__clip0_1858_8860"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    73: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="snow__snow" clip-path="url(#snow__clip0_1858_8860)"><g id="snow__Sky"><g id="snow__Clouds"><g id="snow__Cloud"><path id="snow__Cloud_2" fill="url(#snow__paint0_linear_1858_8860)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="snow__Precipitation"><g id="snow__Snowflakes"><path id="snow__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="snow__paint0_linear_1858_8860" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="snow__clip0_1858_8860"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    75: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="snow__snow" clip-path="url(#snow__clip0_1858_8860)"><g id="snow__Sky"><g id="snow__Clouds"><g id="snow__Cloud"><path id="snow__Cloud_2" fill="url(#snow__paint0_linear_1858_8860)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="snow__Precipitation"><g id="snow__Snowflakes"><path id="snow__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="snow__paint0_linear_1858_8860" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="snow__clip0_1858_8860"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    77: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="snow__snow" clip-path="url(#snow__clip0_1858_8860)"><g id="snow__Sky"><g id="snow__Clouds"><g id="snow__Cloud"><path id="snow__Cloud_2" fill="url(#snow__paint0_linear_1858_8860)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="snow__Precipitation"><g id="snow__Snowflakes"><path id="snow__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="snow__paint0_linear_1858_8860" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="snow__clip0_1858_8860"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    80: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="rain__rain" clip-path="url(#rain__clip0_1858_8370)"><g id="rain__Sky"><g id="rain__Clouds"><g id="rain__Cloud"><path id="rain__Cloud_2" fill="url(#rain__paint0_linear_1858_8370)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="rain__Precipitation"><g id="rain__Raindrops"><path id="rain__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 83v12"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 83v12"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 83v12"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="rain__paint0_linear_1858_8370" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="rain__clip0_1858_8370"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    81: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="rain__rain" clip-path="url(#rain__clip0_1858_8370)"><g id="rain__Sky"><g id="rain__Clouds"><g id="rain__Cloud"><path id="rain__Cloud_2" fill="url(#rain__paint0_linear_1858_8370)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="rain__Precipitation"><g id="rain__Raindrops"><path id="rain__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 83v12"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 83v12"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 83v12"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="rain__paint0_linear_1858_8370" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="rain__clip0_1858_8370"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    82: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="rain__rain" clip-path="url(#rain__clip0_1858_8370)"><g id="rain__Sky"><g id="rain__Clouds"><g id="rain__Cloud"><path id="rain__Cloud_2" fill="url(#rain__paint0_linear_1858_8370)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="rain__Precipitation"><g id="rain__Raindrops"><path id="rain__Raindrop 1" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M52 83v12"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 2" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M64 83v12"><animateTransform attributeName="transform" begin="-0.6s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.6s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="rain__Raindrop 3" stroke="#0a5ad4" stroke-linecap="round" stroke-width="4" d="M76 83v12"><animateTransform attributeName="transform" begin="-0.19999999999999996s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.19999999999999996s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="rain__paint0_linear_1858_8370" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="rain__clip0_1858_8370"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    85: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="snow__snow" clip-path="url(#snow__clip0_1858_8860)"><g id="snow__Sky"><g id="snow__Clouds"><g id="snow__Cloud"><path id="snow__Cloud_2" fill="url(#snow__paint0_linear_1858_8860)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="snow__Precipitation"><g id="snow__Snowflakes"><path id="snow__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="snow__paint0_linear_1858_8860" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="snow__clip0_1858_8860"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    86: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="snow__snow" clip-path="url(#snow__clip0_1858_8860)"><g id="snow__Sky"><g id="snow__Clouds"><g id="snow__Cloud"><path id="snow__Cloud_2" fill="url(#snow__paint0_linear_1858_8860)" stroke="#e6effc" stroke-miterlimit="10" d="M55.262 48.475c4.86-7.864 15.035-11.095 23.553-7.532 8.506 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.34-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="snow__Precipitation"><g id="snow__Snowflakes"><path id="snow__Snowflake 1" fill="#86c3db" d="m52.578 90.366-1.205-.689a2.9 2.9 0 0 0-.002-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 48.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 2" fill="#86c3db" d="m67.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 63.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.30000000000000004s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.30000000000000004s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="snow__Snowflake 3" fill="#86c3db" d="m82.578 90.366-1.204-.689a2.9 2.9 0 0 0-.003-1.353l1.207-.69a.83.83 0 0 0 .309-1.141.85.85 0 0 0-1.153-.306l-1.206.69a2.9 2.9 0 0 0-1.184-.677v-1.38A.85.85 0 0 0 78.5 84a.843.843 0 0 0-.844.82v1.38a2.96 2.96 0 0 0-1.185.674l-1.205-.689a.848.848 0 0 0-1.259.616.83.83 0 0 0 .415.832l1.204.689c-.106.445-.105.909.003 1.353l-1.207.69a.83.83 0 0 0-.415.832.83.83 0 0 0 .62.7.85.85 0 0 0 .64-.084l1.205-.69c.334.318.74.55 1.184.675v1.382a.85.85 0 0 0 .844.82.843.843 0 0 0 .844-.82v-1.383c.441-.129.847-.36 1.184-.673l1.206.69a.847.847 0 0 0 1.259-.616.83.83 0 0 0-.415-.832m-4.712-.28a1.24 1.24 0 0 1-.622-1.25 1.25 1.25 0 0 1 .93-1.048 1.27 1.27 0 0 1 1.329.445 1.25 1.25 0 0 1 .093 1.393 1.28 1.28 0 0 1-1.73.46"><animateTransform attributeName="transform" begin="-0.8s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.8s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g></g><defs><linearGradient id="snow__paint0_linear_1858_8860" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><clipPath id="snow__clip0_1858_8860"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    95: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="thunderstorms-day__thunderstorms-day" clip-path="url(#thunderstorms-day__clip0_1858_9913)"><g id="thunderstorms-day__Sky"><g id="thunderstorms-day__Sun"><circle id="thunderstorms-day__Core" cx="39" cy="51" r="8.5" fill="url(#thunderstorms-day__paint0_linear_1858_9913)" stroke="#f8af18"/><g id="thunderstorms-day__Rays"><path fill="#f8af18" d="M37.688 31.313a1.312 1.312 0 1 1 2.624 0v6.125a1.312 1.312 0 1 1-2.624 0zM51.993 36.15a1.312 1.312 0 1 1 1.856 1.857l-4.33 4.33a1.312 1.312 0 1 1-1.857-1.855zM58.688 49.688a1.312 1.312 0 1 1 0 2.624h-6.126a1.312 1.312 0 1 1 0-2.624zM53.85 63.993a1.312 1.312 0 1 1-1.857 1.856l-4.33-4.33a1.312 1.312 0 1 1 1.855-1.857zM37.688 64.563a1.312 1.312 0 1 1 2.624 0v6.124a1.312 1.312 0 1 1-2.624 0zM28.482 59.662a1.312 1.312 0 1 1 1.856 1.856l-4.331 4.331a1.312 1.312 0 1 1-1.856-1.856zM25.438 49.688a1.312 1.312 0 1 1 0 2.624h-6.125a1.312 1.312 0 1 1 0-2.624zM30.338 40.482a1.312 1.312 0 1 1-1.856 1.856l-4.331-4.331a1.312 1.312 0 1 1 1.856-1.856z"/><animateTransform attributeName="transform" begin="0s" dur="6s" repeatCount="indefinite" type="rotate" values="0 39.0 51.0;360 39.0 51.0"/></g></g><g id="thunderstorms-day__Clouds"><g id="thunderstorms-day__Cloud"><path id="thunderstorms-day__Cloud_2" fill="url(#thunderstorms-day__paint1_linear_1858_9913)" stroke="#e6effc" stroke-miterlimit="10" d="M55.263 48.475c4.86-7.864 15.035-11.095 23.552-7.532 8.507 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.341-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="thunderstorms-day__Lightning"><path id="thunderstorms-day__Lightning Bolt" fill="url(#thunderstorms-day__paint2_linear_1858_9913)" stroke="#f6a823" stroke-miterlimit="10" d="m71.173 68.5-7.616 14.541-.384.731h11.829l-18.05 24.12 3.537-16.88.127-.603h-7.912L60.355 68.5z"><animate attributeName="opacity" begin="0s" dur="2s" keyTimes="0;0.25;0.33;0.42;0.5;0.57;0.63;0.67;1" repeatCount="indefinite" values="1;1;0;1;0;1;0;1;1"/></path></g></g><defs><linearGradient id="thunderstorms-day__paint0_linear_1858_9913" x1="39" x2="39" y1="42" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#fbbf24"/><stop offset="1" stop-color="#f8af18"/></linearGradient><linearGradient id="thunderstorms-day__paint1_linear_1858_9913" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><linearGradient id="thunderstorms-day__paint2_linear_1858_9913" x1="64.528" x2="84.414" y1="66.038" y2="77.457" gradientUnits="userSpaceOnUse"><stop stop-color="#f7b23b"/><stop offset="1" stop-color="#f6a823"/></linearGradient><clipPath id="thunderstorms-day__clip0_1858_9913"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    96: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="thunderstorms-day-hail__thunderstorms-day-hail" clip-path="url(#thunderstorms-day-hail__clip0_1858_10002)"><g id="thunderstorms-day-hail__Sky"><g id="thunderstorms-day-hail__Sun"><circle id="thunderstorms-day-hail__Core" cx="39" cy="51" r="8.5" fill="url(#thunderstorms-day-hail__paint0_linear_1858_10002)" stroke="#f8af18"/><g id="thunderstorms-day-hail__Rays"><path fill="#f8af18" d="M37.688 31.313a1.312 1.312 0 1 1 2.624 0v6.125a1.312 1.312 0 1 1-2.624 0zM51.993 36.15a1.312 1.312 0 1 1 1.856 1.857l-4.33 4.33a1.312 1.312 0 1 1-1.857-1.855zM58.688 49.688a1.312 1.312 0 1 1 0 2.624h-6.126a1.312 1.312 0 1 1 0-2.624zM53.85 63.993a1.312 1.312 0 1 1-1.857 1.856l-4.33-4.33a1.312 1.312 0 1 1 1.855-1.857zM37.688 64.563a1.312 1.312 0 1 1 2.624 0v6.124a1.312 1.312 0 1 1-2.624 0zM28.482 59.662a1.312 1.312 0 1 1 1.856 1.856l-4.331 4.331a1.312 1.312 0 1 1-1.856-1.856zM25.438 49.688a1.312 1.312 0 1 1 0 2.624h-6.125a1.312 1.312 0 1 1 0-2.624zM30.338 40.482a1.312 1.312 0 1 1-1.856 1.856l-4.331-4.331a1.312 1.312 0 1 1 1.856-1.856z"/><animateTransform attributeName="transform" begin="0s" dur="6s" repeatCount="indefinite" type="rotate" values="0 39.0 51.0;360 39.0 51.0"/></g></g><g id="thunderstorms-day-hail__Clouds"><g id="thunderstorms-day-hail__Cloud"><path id="thunderstorms-day-hail__Cloud_2" fill="url(#thunderstorms-day-hail__paint1_linear_1858_10002)" stroke="#e6effc" stroke-miterlimit="10" d="M55.263 48.475c4.86-7.864 15.035-11.095 23.552-7.532 8.507 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.341-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="thunderstorms-day-hail__Precipitation"><g id="thunderstorms-day-hail__Ice balls"><path id="thunderstorms-day-hail__Ice Ball 1" fill="#86c3db" d="M52 86a3 3 0 1 0 0 5.999A3 3 0 0 0 52 86"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="thunderstorms-day-hail__Ice Ball 2" fill="#86c3db" d="M64 86a3 3 0 1 0 0 5.999A3 3 0 0 0 64 86"><animateTransform attributeName="transform" begin="-0.7s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.7s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="thunderstorms-day-hail__Ice Ball 3" fill="#86c3db" d="M76 86a3 3 0 1 0 0 5.999A3 3 0 0 0 76 86"><animateTransform attributeName="transform" begin="-0.4s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.4s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g><g id="thunderstorms-day-hail__Lightning"><path id="thunderstorms-day-hail__Lightning Bolt" fill="url(#thunderstorms-day-hail__paint2_linear_1858_10002)" stroke="#f6a823" stroke-miterlimit="10" d="m71.173 68.5-7.616 14.541-.384.731h11.829l-18.05 24.12 3.537-16.88.127-.603h-7.912L60.355 68.5z"><animate attributeName="opacity" begin="0s" dur="2s" keyTimes="0;0.25;0.33;0.42;0.5;0.57;0.63;0.67;1" repeatCount="indefinite" values="1;1;0;1;0;1;0;1;1"/></path></g></g><defs><linearGradient id="thunderstorms-day-hail__paint0_linear_1858_10002" x1="39" x2="39" y1="42" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#fbbf24"/><stop offset="1" stop-color="#f8af18"/></linearGradient><linearGradient id="thunderstorms-day-hail__paint1_linear_1858_10002" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><linearGradient id="thunderstorms-day-hail__paint2_linear_1858_10002" x1="64.528" x2="84.414" y1="66.038" y2="77.457" gradientUnits="userSpaceOnUse"><stop stop-color="#f7b23b"/><stop offset="1" stop-color="#f6a823"/></linearGradient><clipPath id="thunderstorms-day-hail__clip0_1858_10002"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
    99: '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 128 128" aria-hidden="true" focusable="false"><g id="thunderstorms-day-hail__thunderstorms-day-hail" clip-path="url(#thunderstorms-day-hail__clip0_1858_10002)"><g id="thunderstorms-day-hail__Sky"><g id="thunderstorms-day-hail__Sun"><circle id="thunderstorms-day-hail__Core" cx="39" cy="51" r="8.5" fill="url(#thunderstorms-day-hail__paint0_linear_1858_10002)" stroke="#f8af18"/><g id="thunderstorms-day-hail__Rays"><path fill="#f8af18" d="M37.688 31.313a1.312 1.312 0 1 1 2.624 0v6.125a1.312 1.312 0 1 1-2.624 0zM51.993 36.15a1.312 1.312 0 1 1 1.856 1.857l-4.33 4.33a1.312 1.312 0 1 1-1.857-1.855zM58.688 49.688a1.312 1.312 0 1 1 0 2.624h-6.126a1.312 1.312 0 1 1 0-2.624zM53.85 63.993a1.312 1.312 0 1 1-1.857 1.856l-4.33-4.33a1.312 1.312 0 1 1 1.855-1.857zM37.688 64.563a1.312 1.312 0 1 1 2.624 0v6.124a1.312 1.312 0 1 1-2.624 0zM28.482 59.662a1.312 1.312 0 1 1 1.856 1.856l-4.331 4.331a1.312 1.312 0 1 1-1.856-1.856zM25.438 49.688a1.312 1.312 0 1 1 0 2.624h-6.125a1.312 1.312 0 1 1 0-2.624zM30.338 40.482a1.312 1.312 0 1 1-1.856 1.856l-4.331-4.331a1.312 1.312 0 1 1 1.856-1.856z"/><animateTransform attributeName="transform" begin="0s" dur="6s" repeatCount="indefinite" type="rotate" values="0 39.0 51.0;360 39.0 51.0"/></g></g><g id="thunderstorms-day-hail__Clouds"><g id="thunderstorms-day-hail__Cloud"><path id="thunderstorms-day-hail__Cloud_2" fill="url(#thunderstorms-day-hail__paint1_linear_1858_10002)" stroke="#e6effc" stroke-miterlimit="10" d="M55.263 48.475c4.86-7.864 15.035-11.095 23.552-7.532 8.507 3.56 13.323 13.06 11.088 22.022l-.161.65.669-.03c7.01-.306 13.089 5.407 13.089 12.443 0 6.811-5.728 12.472-12.523 12.472H37.954c-6.826.002-12.751-5.33-13.395-12.14-.643-6.808 4.178-13.148 10.884-14.415l.483-.092-.084-.484c-.816-4.745 1.284-9.652 5.263-12.356 3.99-2.712 9.341-2.86 13.475-.373l.423.255z"/></g><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="3s" keySplines=".42 0 .58 1; .42 0 .58 1" repeatCount="indefinite" type="translate" values="0 0;0 -3;0 0"/></g></g><g id="thunderstorms-day-hail__Precipitation"><g id="thunderstorms-day-hail__Ice balls"><path id="thunderstorms-day-hail__Ice Ball 1" fill="#86c3db" d="M52 86a3 3 0 1 0 0 5.999A3 3 0 0 0 52 86"><animateTransform attributeName="transform" begin="0s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="0s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="thunderstorms-day-hail__Ice Ball 2" fill="#86c3db" d="M64 86a3 3 0 1 0 0 5.999A3 3 0 0 0 64 86"><animateTransform attributeName="transform" begin="-0.7s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.7s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path><path id="thunderstorms-day-hail__Ice Ball 3" fill="#86c3db" d="M76 86a3 3 0 1 0 0 5.999A3 3 0 0 0 76 86"><animateTransform attributeName="transform" begin="-0.4s" calcMode="spline" dur="1s" keySplines=".42 0 1 1" repeatCount="indefinite" type="translate" values="0 0;0 20"/><animate attributeName="opacity" begin="-0.4s" dur="1s" keyTimes="0;0.15;0.85;1" repeatCount="indefinite" values="0;1;1;0"/></path></g></g><g id="thunderstorms-day-hail__Lightning"><path id="thunderstorms-day-hail__Lightning Bolt" fill="url(#thunderstorms-day-hail__paint2_linear_1858_10002)" stroke="#f6a823" stroke-miterlimit="10" d="m71.173 68.5-7.616 14.541-.384.731h11.829l-18.05 24.12 3.537-16.88.127-.603h-7.912L60.355 68.5z"><animate attributeName="opacity" begin="0s" dur="2s" keyTimes="0;0.25;0.33;0.42;0.5;0.57;0.63;0.67;1" repeatCount="indefinite" values="1;1;0;1;0;1;0;1;1"/></path></g></g><defs><linearGradient id="thunderstorms-day-hail__paint0_linear_1858_10002" x1="39" x2="39" y1="42" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#fbbf24"/><stop offset="1" stop-color="#f8af18"/></linearGradient><linearGradient id="thunderstorms-day-hail__paint1_linear_1858_10002" x1="64.001" x2="64.001" y1="39" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#f3f7fe"/><stop offset="1" stop-color="#e6effc"/></linearGradient><linearGradient id="thunderstorms-day-hail__paint2_linear_1858_10002" x1="64.528" x2="84.414" y1="66.038" y2="77.457" gradientUnits="userSpaceOnUse"><stop stop-color="#f7b23b"/><stop offset="1" stop-color="#f6a823"/></linearGradient><clipPath id="thunderstorms-day-hail__clip0_1858_10002"><rect width="128" height="128" fill="#fff"/></clipPath></defs></svg>',
  },
  meteocons_night: {
    0: '<svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="clear-night"><g id="Moon"><path id="Moon_2" d="M60.3018 32.582C55.2817 53.6999 73.6001 74.3477 95.3252 72.5146C91.5193 85.7702 79.1986 95.4998 64.5361 95.5C46.8375 95.5 32.5001 81.3444 32.5 63.8984C32.5 47.8688 44.6066 34.6278 60.3018 32.582Z" fill="url(#paint0_linear_1837_5080)" stroke="#72B9D5" stroke-linecap="round" stroke-linejoin="round"/><animateTransform attributeName="transform" type="rotate" values="-6 63.9 64.0;6 63.9 64.0;-6 63.9 64.0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g></g><defs><linearGradient id="paint0_linear_1837_5080" x1="64" y1="32" x2="64" y2="96" gradientUnits="userSpaceOnUse"><stop stop-color="#86C3DB"/><stop offset="1" stop-color="#72B9D5"/></linearGradient></defs></svg>',
    1: '<svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="mostly-clear-night" clip-path="url(#clip0_1858_8342)"><g id="Sky"><g id="Moon"><path id="Moon_2" d="M52.2529 42.5869C48.9384 57.2007 61.6736 71.1024 76.3213 70.0273C73.6524 78.9635 65.298 85.5 55.3682 85.5C43.2847 85.4999 33.5 75.8355 33.5 63.9297C33.5002 53.0673 41.6473 44.0798 52.2529 42.5869Z" fill="url(#paint0_linear_1858_8342)" stroke="#72B9D5" stroke-linecap="round" stroke-linejoin="round"/><animateTransform attributeName="transform" type="rotate" values="-6 54.9 64.0;6 54.9 64.0;-6 54.9 64.0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g><g id="Clouds"><g id="Cloud"><path id="Cloud_2" d="M58.0142 59.8887C61.3363 54.3602 68.3655 51.9679 74.3082 54.5254C80.2917 57.1004 83.5145 63.9169 81.9859 70.2227L81.8297 70.8701L82.4947 70.8408C87.4096 70.6202 91.4996 74.7706 91.4996 79.6602C91.4994 84.3966 87.6454 88.499 82.8834 88.499C70.5117 88.4877 58.1362 88.5 45.7672 88.5C40.9829 88.5012 36.9766 84.6313 36.5406 79.8877C36.104 75.1358 39.3371 70.5714 44.0406 69.6572L44.5181 69.5635L44.438 69.084C43.8797 65.7473 45.2907 62.2583 48.063 60.3203C50.7976 58.4089 54.4855 58.3015 57.3228 60.0566L57.7535 60.3223L58.0142 59.8887Z" fill="url(#paint1_linear_1858_8342)" stroke="#E6EFFC" stroke-miterlimit="10"/></g><animateTransform attributeName="transform" type="translate" values="0 0;0 -3;0 0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g></g></g><defs><linearGradient id="paint0_linear_1858_8342" x1="55" y1="42" x2="55" y2="86" gradientUnits="userSpaceOnUse"><stop stop-color="#86C3DB"/><stop offset="1" stop-color="#72B9D5"/></linearGradient><linearGradient id="paint1_linear_1858_8342" x1="64.0008" y1="53" x2="64.0008" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#F3F7FE"/><stop offset="1" stop-color="#E6EFFC"/></linearGradient><clipPath id="clip0_1858_8342"><rect width="128" height="128" fill="white"/></clipPath></defs></svg>',
    2: '<svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="partly-cloudy-night" clip-path="url(#clip0_1858_8252)"><g id="Sky"><g id="Moon"><path id="Moon_2" d="M35.1152 34.5947C33.3777 43.1625 40.7532 51.2141 49.3135 50.7832C47.6732 55.8338 42.8891 59.4999 37.2178 59.5C30.188 59.5 24.5002 53.8786 24.5 46.959C24.5 40.7451 29.0879 35.5838 35.1152 34.5947Z" fill="url(#paint0_linear_1858_8252)" stroke="#72B9D5" stroke-linecap="round" stroke-linejoin="round"/><animateTransform attributeName="transform" type="rotate" values="-6 36.9 47.0;6 36.9 47.0;-6 36.9 47.0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g><g id="Clouds"><g id="Cloud"><path id="Cloud_2" d="M55.2623 48.4746C60.1227 40.6111 70.2975 37.38 78.8151 40.9434C87.3214 44.5023 92.138 54.0026 89.903 62.9648L89.7418 63.6143L90.4108 63.585C97.4203 63.2791 103.5 68.9917 103.5 76.0283C103.5 82.8395 97.7717 88.4997 90.9772 88.5H37.9537C31.1275 88.5018 25.2029 83.1709 24.5592 76.3604C23.9158 69.5518 28.7369 63.2124 35.443 61.9453L35.9264 61.8535L35.8424 61.3691C35.0256 56.6239 37.1258 51.7168 41.1051 49.0127C45.0951 46.3014 50.4459 46.1537 54.5797 48.6396L55.0026 48.8945L55.2623 48.4746Z" fill="url(#paint1_linear_1858_8252)" stroke="#E6EFFC" stroke-miterlimit="10"/></g><animateTransform attributeName="transform" type="translate" values="0 0;0 -3;0 0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g></g></g><defs><linearGradient id="paint0_linear_1858_8252" x1="37" y1="34" x2="37" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#86C3DB"/><stop offset="1" stop-color="#72B9D5"/></linearGradient><linearGradient id="paint1_linear_1858_8252" x1="64.0008" y1="39" x2="64.0008" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#F3F7FE"/><stop offset="1" stop-color="#E6EFFC"/></linearGradient><clipPath id="clip0_1858_8252"><rect width="128" height="128" fill="white"/></clipPath></defs></svg>',
    95: '<svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="thunderstorms-night" clip-path="url(#clip0_1858_9915)"><g id="Sky"><g id="Moon"><path id="Moon_2" d="M35.1152 34.5947C33.3777 43.1625 40.7532 51.2141 49.3135 50.7832C47.6732 55.8338 42.8891 59.4999 37.2178 59.5C30.188 59.5 24.5002 53.8786 24.5 46.959C24.5 40.7451 29.0879 35.5838 35.1152 34.5947Z" fill="url(#paint0_linear_1858_9915)" stroke="#72B9D5" stroke-linecap="round" stroke-linejoin="round"/><animateTransform attributeName="transform" type="rotate" values="-6 36.9 47.0;6 36.9 47.0;-6 36.9 47.0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g><g id="Clouds"><g id="Cloud"><path id="Cloud_2" d="M55.2625 48.4746C60.1228 40.6111 70.2976 37.38 78.8152 40.9434C87.3215 44.5023 92.1381 54.0026 89.9031 62.9648L89.7419 63.6143L90.4109 63.585C97.4205 63.2791 103.5 68.9917 103.5 76.0283C103.5 82.8395 97.7719 88.4997 90.9773 88.5H37.9539C31.1276 88.5018 25.203 83.1709 24.5593 76.3604C23.9159 69.5518 28.7371 63.2124 35.4431 61.9453L35.9265 61.8535L35.8425 61.3691C35.0258 56.6239 37.1259 51.7168 41.1052 49.0127C45.0952 46.3014 50.4461 46.1537 54.5798 48.6396L55.0027 48.8945L55.2625 48.4746Z" fill="url(#paint1_linear_1858_9915)" stroke="#E6EFFC" stroke-miterlimit="10"/></g><animateTransform attributeName="transform" type="translate" values="0 0;0 -3;0 0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g></g><g id="Lightning"><path id="Lightning Bolt" d="M71.1729 68.5L63.5566 83.041L63.1729 83.7725H75.002L56.9521 107.892L60.4893 91.0117L60.6162 90.4092H52.7041L60.3555 68.5H71.1729Z" fill="url(#paint2_linear_1858_9915)" stroke="#F6A823" stroke-miterlimit="10"><animate attributeName="opacity" values="1;1;0;1;0;1;0;1;1" dur="2s" begin="0s" repeatCount="indefinite" keyTimes="0;0.25;0.33;0.42;0.5;0.57;0.63;0.67;1"/></path></g></g><defs><linearGradient id="paint0_linear_1858_9915" x1="37" y1="34" x2="37" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#86C3DB"/><stop offset="1" stop-color="#72B9D5"/></linearGradient><linearGradient id="paint1_linear_1858_9915" x1="64.0009" y1="39" x2="64.0009" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#F3F7FE"/><stop offset="1" stop-color="#E6EFFC"/></linearGradient><linearGradient id="paint2_linear_1858_9915" x1="64.528" y1="66.0377" x2="84.4144" y2="77.4572" gradientUnits="userSpaceOnUse"><stop stop-color="#F7B23B"/><stop offset="1" stop-color="#F6A823"/></linearGradient><clipPath id="clip0_1858_9915"><rect width="128" height="128" fill="white"/></clipPath></defs></svg>',
    96: '<svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="thunderstorms-night" clip-path="url(#clip0_1858_9915)"><g id="Sky"><g id="Moon"><path id="Moon_2" d="M35.1152 34.5947C33.3777 43.1625 40.7532 51.2141 49.3135 50.7832C47.6732 55.8338 42.8891 59.4999 37.2178 59.5C30.188 59.5 24.5002 53.8786 24.5 46.959C24.5 40.7451 29.0879 35.5838 35.1152 34.5947Z" fill="url(#paint0_linear_1858_9915)" stroke="#72B9D5" stroke-linecap="round" stroke-linejoin="round"/><animateTransform attributeName="transform" type="rotate" values="-6 36.9 47.0;6 36.9 47.0;-6 36.9 47.0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g><g id="Clouds"><g id="Cloud"><path id="Cloud_2" d="M55.2625 48.4746C60.1228 40.6111 70.2976 37.38 78.8152 40.9434C87.3215 44.5023 92.1381 54.0026 89.9031 62.9648L89.7419 63.6143L90.4109 63.585C97.4205 63.2791 103.5 68.9917 103.5 76.0283C103.5 82.8395 97.7719 88.4997 90.9773 88.5H37.9539C31.1276 88.5018 25.203 83.1709 24.5593 76.3604C23.9159 69.5518 28.7371 63.2124 35.4431 61.9453L35.9265 61.8535L35.8425 61.3691C35.0258 56.6239 37.1259 51.7168 41.1052 49.0127C45.0952 46.3014 50.4461 46.1537 54.5798 48.6396L55.0027 48.8945L55.2625 48.4746Z" fill="url(#paint1_linear_1858_9915)" stroke="#E6EFFC" stroke-miterlimit="10"/></g><animateTransform attributeName="transform" type="translate" values="0 0;0 -3;0 0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g></g><g id="Lightning"><path id="Lightning Bolt" d="M71.1729 68.5L63.5566 83.041L63.1729 83.7725H75.002L56.9521 107.892L60.4893 91.0117L60.6162 90.4092H52.7041L60.3555 68.5H71.1729Z" fill="url(#paint2_linear_1858_9915)" stroke="#F6A823" stroke-miterlimit="10"><animate attributeName="opacity" values="1;1;0;1;0;1;0;1;1" dur="2s" begin="0s" repeatCount="indefinite" keyTimes="0;0.25;0.33;0.42;0.5;0.57;0.63;0.67;1"/></path></g></g><defs><linearGradient id="paint0_linear_1858_9915" x1="37" y1="34" x2="37" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#86C3DB"/><stop offset="1" stop-color="#72B9D5"/></linearGradient><linearGradient id="paint1_linear_1858_9915" x1="64.0009" y1="39" x2="64.0009" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#F3F7FE"/><stop offset="1" stop-color="#E6EFFC"/></linearGradient><linearGradient id="paint2_linear_1858_9915" x1="64.528" y1="66.0377" x2="84.4144" y2="77.4572" gradientUnits="userSpaceOnUse"><stop stop-color="#F7B23B"/><stop offset="1" stop-color="#F6A823"/></linearGradient><clipPath id="clip0_1858_9915"><rect width="128" height="128" fill="white"/></clipPath></defs></svg>',
    99: '<svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="thunderstorms-night" clip-path="url(#clip0_1858_9915)"><g id="Sky"><g id="Moon"><path id="Moon_2" d="M35.1152 34.5947C33.3777 43.1625 40.7532 51.2141 49.3135 50.7832C47.6732 55.8338 42.8891 59.4999 37.2178 59.5C30.188 59.5 24.5002 53.8786 24.5 46.959C24.5 40.7451 29.0879 35.5838 35.1152 34.5947Z" fill="url(#paint0_linear_1858_9915)" stroke="#72B9D5" stroke-linecap="round" stroke-linejoin="round"/><animateTransform attributeName="transform" type="rotate" values="-6 36.9 47.0;6 36.9 47.0;-6 36.9 47.0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g><g id="Clouds"><g id="Cloud"><path id="Cloud_2" d="M55.2625 48.4746C60.1228 40.6111 70.2976 37.38 78.8152 40.9434C87.3215 44.5023 92.1381 54.0026 89.9031 62.9648L89.7419 63.6143L90.4109 63.585C97.4205 63.2791 103.5 68.9917 103.5 76.0283C103.5 82.8395 97.7719 88.4997 90.9773 88.5H37.9539C31.1276 88.5018 25.203 83.1709 24.5593 76.3604C23.9159 69.5518 28.7371 63.2124 35.4431 61.9453L35.9265 61.8535L35.8425 61.3691C35.0258 56.6239 37.1259 51.7168 41.1052 49.0127C45.0952 46.3014 50.4461 46.1537 54.5798 48.6396L55.0027 48.8945L55.2625 48.4746Z" fill="url(#paint1_linear_1858_9915)" stroke="#E6EFFC" stroke-miterlimit="10"/></g><animateTransform attributeName="transform" type="translate" values="0 0;0 -3;0 0" dur="3s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines=".42 0 .58 1; .42 0 .58 1"/></g></g><g id="Lightning"><path id="Lightning Bolt" d="M71.1729 68.5L63.5566 83.041L63.1729 83.7725H75.002L56.9521 107.892L60.4893 91.0117L60.6162 90.4092H52.7041L60.3555 68.5H71.1729Z" fill="url(#paint2_linear_1858_9915)" stroke="#F6A823" stroke-miterlimit="10"><animate attributeName="opacity" values="1;1;0;1;0;1;0;1;1" dur="2s" begin="0s" repeatCount="indefinite" keyTimes="0;0.25;0.33;0.42;0.5;0.57;0.63;0.67;1"/></path></g></g><defs><linearGradient id="paint0_linear_1858_9915" x1="37" y1="34" x2="37" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#86C3DB"/><stop offset="1" stop-color="#72B9D5"/></linearGradient><linearGradient id="paint1_linear_1858_9915" x1="64.0009" y1="39" x2="64.0009" y2="89" gradientUnits="userSpaceOnUse"><stop stop-color="#F3F7FE"/><stop offset="1" stop-color="#E6EFFC"/></linearGradient><linearGradient id="paint2_linear_1858_9915" x1="64.528" y1="66.0377" x2="84.4144" y2="77.4572" gradientUnits="userSpaceOnUse"><stop stop-color="#F7B23B"/><stop offset="1" stop-color="#F6A823"/></linearGradient><clipPath id="clip0_1858_9915"><rect width="128" height="128" fill="white"/></clipPath></defs></svg>',
  },
  erikflowers: {
    0: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="32" cy="30" r="13" fill="currentColor" stroke="none"/><path d="M28.1 14.5 L35.9 14.5 L32.0 7.0 Z M40.2 16.3 L45.7 21.8 L48.3 13.7 Z M47.5 26.1 L47.5 33.9 L55.0 30.0 Z M45.7 38.2 L40.2 43.7 L48.3 46.3 Z M35.9 45.5 L28.1 45.5 L32.0 53.0 Z M23.8 43.7 L18.3 38.2 L15.7 46.3 Z M16.5 33.9 L16.5 26.1 L9.0 30.0 Z M18.3 21.8 L23.8 16.3 L15.7 13.7 Z" fill="currentColor" stroke="none"/></g></svg>',
    1: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M19.3 10.3 L24.7 10.3 L22.0 3.0 Z M27.7 11.6 L31.4 15.3 L34.7 8.3 Z M32.7 18.3 L32.7 23.7 L40.0 21.0 Z M31.4 26.7 L27.7 30.4 L34.7 33.7 Z M24.7 31.7 L19.3 31.7 L22.0 39.0 Z M16.3 30.4 L12.6 26.7 L9.3 33.7 Z M11.3 23.7 L11.3 18.3 L4.0 21.0 Z M12.6 15.3 L16.3 11.6 L9.3 8.3 Z" fill="currentColor" stroke="none"/><circle cx="30" cy="37" r="9"/><circle cx="41" cy="35" r="10"/><rect x="21" y="41" width="25" height="8" rx="4"/></g></svg>',
    2: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M19.3 10.3 L24.7 10.3 L22.0 3.0 Z M27.7 11.6 L31.4 15.3 L34.7 8.3 Z M32.7 18.3 L32.7 23.7 L40.0 21.0 Z M31.4 26.7 L27.7 30.4 L34.7 33.7 Z M24.7 31.7 L19.3 31.7 L22.0 39.0 Z M16.3 30.4 L12.6 26.7 L9.3 33.7 Z M11.3 23.7 L11.3 18.3 L4.0 21.0 Z M12.6 15.3 L16.3 11.6 L9.3 8.3 Z" fill="currentColor" stroke="none"/><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/></g></svg>',
    3: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/></g></svg>',
    45: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><path d="M14 44 H50" stroke-width="4" stroke-linecap="round"/><path d="M18 51 H46" stroke-width="4" stroke-linecap="round"/><path d="M22 58 H42" stroke-width="4" stroke-linecap="round"/></g></svg>',
    48: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><path d="M14 44 H50" stroke-width="4" stroke-linecap="round"/><path d="M18 51 H46" stroke-width="4" stroke-linecap="round"/><path d="M22 58 H42" stroke-width="4" stroke-linecap="round"/></g></svg>',
    51: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    53: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    55: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M44 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    56: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    57: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    61: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    63: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    65: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M44 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    66: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    67: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    71: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M20 55 H28 M24 51 V59" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></g></svg>',
    73: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M20 55 H28 M24 51 V59" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M32 58 H40 M36 54 V62" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></g></svg>',
    75: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M20 55 H28 M24 51 V59" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M32 58 H40 M36 54 V62" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M42 55 H50 M46 51 V59" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></g></svg>',
    77: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M20 55 H28 M24 51 V59" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></g></svg>',
    80: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M19.3 10.3 L24.7 10.3 L22.0 3.0 Z M27.7 11.6 L31.4 15.3 L34.7 8.3 Z M32.7 18.3 L32.7 23.7 L40.0 21.0 Z M31.4 26.7 L27.7 30.4 L34.7 33.7 Z M24.7 31.7 L19.3 31.7 L22.0 39.0 Z M16.3 30.4 L12.6 26.7 L9.3 33.7 Z M11.3 23.7 L11.3 18.3 L4.0 21.0 Z M12.6 15.3 L16.3 11.6 L9.3 8.3 Z" fill="currentColor" stroke="none"/><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    81: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M19.3 10.3 L24.7 10.3 L22.0 3.0 Z M27.7 11.6 L31.4 15.3 L34.7 8.3 Z M32.7 18.3 L32.7 23.7 L40.0 21.0 Z M31.4 26.7 L27.7 30.4 L34.7 33.7 Z M24.7 31.7 L19.3 31.7 L22.0 39.0 Z M16.3 30.4 L12.6 26.7 L9.3 33.7 Z M11.3 23.7 L11.3 18.3 L4.0 21.0 Z M12.6 15.3 L16.3 11.6 L9.3 8.3 Z" fill="currentColor" stroke="none"/><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    82: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M19.3 10.3 L24.7 10.3 L22.0 3.0 Z M27.7 11.6 L31.4 15.3 L34.7 8.3 Z M32.7 18.3 L32.7 23.7 L40.0 21.0 Z M31.4 26.7 L27.7 30.4 L34.7 33.7 Z M24.7 31.7 L19.3 31.7 L22.0 39.0 Z M16.3 30.4 L12.6 26.7 L9.3 33.7 Z M11.3 23.7 L11.3 18.3 L4.0 21.0 Z M12.6 15.3 L16.3 11.6 L9.3 8.3 Z" fill="currentColor" stroke="none"/><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M44 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    85: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M19.3 10.3 L24.7 10.3 L22.0 3.0 Z M27.7 11.6 L31.4 15.3 L34.7 8.3 Z M32.7 18.3 L32.7 23.7 L40.0 21.0 Z M31.4 26.7 L27.7 30.4 L34.7 33.7 Z M24.7 31.7 L19.3 31.7 L22.0 39.0 Z M16.3 30.4 L12.6 26.7 L9.3 33.7 Z M11.3 23.7 L11.3 18.3 L4.0 21.0 Z M12.6 15.3 L16.3 11.6 L9.3 8.3 Z" fill="currentColor" stroke="none"/><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M20 55 H28 M24 51 V59" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></g></svg>',
    86: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M19.3 10.3 L24.7 10.3 L22.0 3.0 Z M27.7 11.6 L31.4 15.3 L34.7 8.3 Z M32.7 18.3 L32.7 23.7 L40.0 21.0 Z M31.4 26.7 L27.7 30.4 L34.7 33.7 Z M24.7 31.7 L19.3 31.7 L22.0 39.0 Z M16.3 30.4 L12.6 26.7 L9.3 33.7 Z M11.3 23.7 L11.3 18.3 L4.0 21.0 Z M12.6 15.3 L16.3 11.6 L9.3 8.3 Z" fill="currentColor" stroke="none"/><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M20 55 H28 M24 51 V59" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M32 58 H40 M36 54 V62" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></g></svg>',
    95: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M35 40 L27 54 h7 l-4 11 13-16 h-7 l5-9 Z" fill="currentColor" stroke="none"/></g></svg>',
    96: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M35 40 L27 54 h7 l-4 11 13-16 h-7 l5-9 Z" fill="currentColor" stroke="none"/><circle cx="26" cy="54" r="3" fill="currentColor" stroke="none"/><circle cx="36" cy="58" r="3" fill="currentColor" stroke="none"/><circle cx="45" cy="54" r="3" fill="currentColor" stroke="none"/></g></svg>',
    99: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="currentColor" stroke="none"><circle cx="25" cy="35" r="11"/><circle cx="39" cy="33" r="13"/><circle cx="47" cy="40" r="9"/><rect x="17" y="40" width="31" height="9" rx="4.5"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M35 40 L27 54 h7 l-4 11 13-16 h-7 l5-9 Z" fill="currentColor" stroke="none"/><circle cx="26" cy="54" r="3" fill="currentColor" stroke="none"/><circle cx="36" cy="58" r="3" fill="currentColor" stroke="none"/><circle cx="45" cy="54" r="3" fill="currentColor" stroke="none"/></g></svg>',
  },
  weathericons: {
    0: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M28.2 13.4 L35.8 13.4 L32.0 5.0 Z M41.0 15.6 L46.4 21.0 L49.7 12.3 Z M48.6 26.2 L48.6 33.8 L57.0 30.0 Z M46.4 39.0 L41.0 44.4 L49.7 47.7 Z M35.8 46.6 L28.2 46.6 L32.0 55.0 Z M23.0 44.4 L17.6 39.0 L14.3 47.7 Z M15.4 33.8 L15.4 26.2 L7.0 30.0 Z M17.6 21.0 L23.0 15.6 L14.3 12.3 Z" fill="currentColor" stroke="none"/><circle cx="32" cy="30" r="13" fill="currentColor" stroke="none"/></g></svg>',
    1: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.3 9.3 L24.7 9.3 L22.0 1.0 Z M28.4 10.8 L32.2 14.6 L36.1 6.9 Z M33.7 18.3 L33.7 23.7 L42.0 21.0 Z M32.2 27.4 L28.4 31.2 L36.1 35.1 Z M24.7 32.7 L19.3 32.7 L22.0 41.0 Z M15.6 31.2 L11.8 27.4 L7.9 35.1 Z M10.3 23.7 L10.3 18.3 L2.0 21.0 Z M11.8 14.6 L15.6 10.8 L7.9 6.9 Z" fill="currentColor" stroke="none"/><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/></g></svg>',
    2: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.3 9.3 L24.7 9.3 L22.0 1.0 Z M28.4 10.8 L32.2 14.6 L36.1 6.9 Z M33.7 18.3 L33.7 23.7 L42.0 21.0 Z M32.2 27.4 L28.4 31.2 L36.1 35.1 Z M24.7 32.7 L19.3 32.7 L22.0 41.0 Z M15.6 31.2 L11.8 27.4 L7.9 35.1 Z M10.3 23.7 L10.3 18.3 L2.0 21.0 Z M11.8 14.6 L15.6 10.8 L7.9 6.9 Z" fill="currentColor" stroke="none"/><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/></g></svg>',
    3: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/></g></svg>',
    45: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M14 44 H50" stroke-width="4" stroke-linecap="round"/><path d="M18 51 H46" stroke-width="4" stroke-linecap="round"/><path d="M22 58 H42" stroke-width="4" stroke-linecap="round"/></g></svg>',
    48: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M14 44 H50" stroke-width="4" stroke-linecap="round"/><path d="M18 51 H46" stroke-width="4" stroke-linecap="round"/><path d="M22 58 H42" stroke-width="4" stroke-linecap="round"/></g></svg>',
    51: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    53: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    55: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M44 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    56: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    57: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    61: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    63: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    65: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M44 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    66: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    67: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    71: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M20.0 55.0 L28.0 55.0 M22.0 51.5 L26.0 58.5 M26.0 51.5 L22.0 58.5" stroke-width="2.2"/></g></svg>',
    73: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M20.0 55.0 L28.0 55.0 M22.0 51.5 L26.0 58.5 M26.0 51.5 L22.0 58.5" stroke-width="2.2"/><path d="M32.0 58.0 L40.0 58.0 M34.0 54.5 L38.0 61.5 M38.0 54.5 L34.0 61.5" stroke-width="2.2"/></g></svg>',
    75: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M20.0 55.0 L28.0 55.0 M22.0 51.5 L26.0 58.5 M26.0 51.5 L22.0 58.5" stroke-width="2.2"/><path d="M32.0 58.0 L40.0 58.0 M34.0 54.5 L38.0 61.5 M38.0 54.5 L34.0 61.5" stroke-width="2.2"/><path d="M42.0 55.0 L50.0 55.0 M44.0 51.5 L48.0 58.5 M48.0 51.5 L44.0 58.5" stroke-width="2.2"/></g></svg>',
    77: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M20.0 55.0 L28.0 55.0 M22.0 51.5 L26.0 58.5 M26.0 51.5 L22.0 58.5" stroke-width="2.2"/></g></svg>',
    80: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.3 9.3 L24.7 9.3 L22.0 1.0 Z M28.4 10.8 L32.2 14.6 L36.1 6.9 Z M33.7 18.3 L33.7 23.7 L42.0 21.0 Z M32.2 27.4 L28.4 31.2 L36.1 35.1 Z M24.7 32.7 L19.3 32.7 L22.0 41.0 Z M15.6 31.2 L11.8 27.4 L7.9 35.1 Z M10.3 23.7 L10.3 18.3 L2.0 21.0 Z M11.8 14.6 L15.6 10.8 L7.9 6.9 Z" fill="currentColor" stroke="none"/><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    81: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.3 9.3 L24.7 9.3 L22.0 1.0 Z M28.4 10.8 L32.2 14.6 L36.1 6.9 Z M33.7 18.3 L33.7 23.7 L42.0 21.0 Z M32.2 27.4 L28.4 31.2 L36.1 35.1 Z M24.7 32.7 L19.3 32.7 L22.0 41.0 Z M15.6 31.2 L11.8 27.4 L7.9 35.1 Z M10.3 23.7 L10.3 18.3 L2.0 21.0 Z M11.8 14.6 L15.6 10.8 L7.9 6.9 Z" fill="currentColor" stroke="none"/><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    82: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.3 9.3 L24.7 9.3 L22.0 1.0 Z M28.4 10.8 L32.2 14.6 L36.1 6.9 Z M33.7 18.3 L33.7 23.7 L42.0 21.0 Z M32.2 27.4 L28.4 31.2 L36.1 35.1 Z M24.7 32.7 L19.3 32.7 L22.0 41.0 Z M15.6 31.2 L11.8 27.4 L7.9 35.1 Z M10.3 23.7 L10.3 18.3 L2.0 21.0 Z M11.8 14.6 L15.6 10.8 L7.9 6.9 Z" fill="currentColor" stroke="none"/><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M44 52 l-1 6" stroke-width="4" stroke-linecap="round"/></g></svg>',
    85: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.3 9.3 L24.7 9.3 L22.0 1.0 Z M28.4 10.8 L32.2 14.6 L36.1 6.9 Z M33.7 18.3 L33.7 23.7 L42.0 21.0 Z M32.2 27.4 L28.4 31.2 L36.1 35.1 Z M24.7 32.7 L19.3 32.7 L22.0 41.0 Z M15.6 31.2 L11.8 27.4 L7.9 35.1 Z M10.3 23.7 L10.3 18.3 L2.0 21.0 Z M11.8 14.6 L15.6 10.8 L7.9 6.9 Z" fill="currentColor" stroke="none"/><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M20.0 55.0 L28.0 55.0 M22.0 51.5 L26.0 58.5 M26.0 51.5 L22.0 58.5" stroke-width="2.2"/></g></svg>',
    86: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.3 9.3 L24.7 9.3 L22.0 1.0 Z M28.4 10.8 L32.2 14.6 L36.1 6.9 Z M33.7 18.3 L33.7 23.7 L42.0 21.0 Z M32.2 27.4 L28.4 31.2 L36.1 35.1 Z M24.7 32.7 L19.3 32.7 L22.0 41.0 Z M15.6 31.2 L11.8 27.4 L7.9 35.1 Z M10.3 23.7 L10.3 18.3 L2.0 21.0 Z M11.8 14.6 L15.6 10.8 L7.9 6.9 Z" fill="currentColor" stroke="none"/><circle cx="22" cy="21" r="8" fill="currentColor" stroke="none"/><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M20.0 55.0 L28.0 55.0 M22.0 51.5 L26.0 58.5 M26.0 51.5 L22.0 58.5" stroke-width="2.2"/><path d="M32.0 58.0 L40.0 58.0 M34.0 54.5 L38.0 61.5 M38.0 54.5 L34.0 61.5" stroke-width="2.2"/></g></svg>',
    95: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M35 40 L27 54 h7 l-4 11 13-16 h-7 l5-9 Z" fill="currentColor" stroke="none"/></g></svg>',
    96: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M35 40 L27 54 h7 l-4 11 13-16 h-7 l5-9 Z" fill="currentColor" stroke="none"/><circle cx="26" cy="54" r="3" fill="currentColor" stroke="none"/><circle cx="36" cy="58" r="3" fill="currentColor" stroke="none"/><circle cx="45" cy="54" r="3" fill="currentColor" stroke="none"/></g></svg>',
    99: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 47 h27 a10 10 0 0 0 1.5 -19.8 a15 15 0 0 0 -28.5 -4 A9.5 9.5 0 0 0 17 47 Z" stroke-width="4"/><path d="M24 52 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M34 55 l-1 6" stroke-width="4" stroke-linecap="round"/><path d="M35 40 L27 54 h7 l-4 11 13-16 h-7 l5-9 Z" fill="currentColor" stroke="none"/><circle cx="26" cy="54" r="3" fill="currentColor" stroke="none"/><circle cx="36" cy="58" r="3" fill="currentColor" stroke="none"/><circle cx="45" cy="54" r="3" fill="currentColor" stroke="none"/></g></svg>',
  },
};

function weatherGlyph(code) {
  return WEATHER_GLYPHS[Number(code)] || "◌";
}

function weatherIconMarkup(code, settings, isDay) {
  const set = settings?.weather_icon_set || "meteocons";
  const map = WEATHER_ICONS_SVG[set] || WEATHER_ICONS_SVG.meteocons;
  const nightMap = WEATHER_ICONS_SVG[`${set}_night`];
  const night = isDay === 0 || isDay === false;
  const svg = (night && nightMap && nightMap[Number(code)]) || map[Number(code)];
  if (svg) return svg;
  const fallback = WEATHER_GLYPHS[Number(code)] || "◌";
  return `<span aria-hidden="true">${fallback}</span>`;
}

function toDisplayTemperature(celsius, settings) {
  // Number(null) er 0, saa en manglende temperatur ellers ville vise
  // 0 grader, som om det var frossent.
  if (celsius === null || celsius === undefined || celsius === "") return null;
  const value = Number(celsius);
  if (!Number.isFinite(value)) return null;
  return settings?.temperature_unit === "fahrenheit" ? value * 9 / 5 + 32 : value;
}

function renderWeather(weather, settings) {
  const icon = $("#weather-icon");
  const temperature = $("#weather-temperature");
  const location = $("#weather-location");
  if (!weather) {
    icon.innerHTML = weatherIconMarkup(null, settings);
    temperature.textContent = "--°";
    location.textContent = settings.location_name || "Vejr";
    return;
  }
  const value = toDisplayTemperature(weather.temperature, settings);
  icon.innerHTML = weatherIconMarkup(weather.weather_code, settings, weather.is_day);
  temperature.textContent = `${value === null ? "--" : Math.round(value)}°`;
  location.textContent = weather.location || settings.location_name || "Vejr";
}

/// Alt paa forsiden skal kunne laeses paa nogle meters afstand, saa der
/// staar sa lidt som muligt. Vejret er det, der skifter mest, og derfor
/// staar time og temperatur foerst.
function renderForsideHours(weather, settings) {
  const target = $("#forside-hours");
  const place = $("#forside-place");
  if (place) place.textContent = weather?.location || settings?.location_name || "";
  const hourly = Array.isArray(weather?.hourly) ? weather.hourly.slice(0, 6) : [];
  if (!hourly.length) {
    target.innerHTML = `<p class="forside-empty">Timevejr kunne ikke hentes</p>`;
    return;
  }
  target.innerHTML = hourly.map((hour, index) => {
    const temperature = toDisplayTemperature(hour.temperature, settings);
    const rain = Number(hour.precipitation_probability);
    // Under tredive procent regner det sjældent nok til at sige noget,
    // og tomme felter bare støjer paa en stor skærm.
    const wet = Number.isFinite(rain) && rain >= 30;
    const label = index === 0 ? "Nu" : String(hour.time || "").slice(11, 13);
    const vist = temperature === null ? "--" : `${Math.round(temperature)}°`;
    // Paa smalle skaerme kan en to-cifret minusvaerdi som -12° loebe ind
    // i naboen. Sådanne temperaturer får derfor en mindre skrift.
    const lang = vist.length >= 4 ? " hour__temp--lang" : "";
    return `<div class="hour${wet ? " er-vaad" : ""}">
      <p class="hour__tid">${escapeHtml(label)}</p>
      <p class="hour__vejr">${weatherIconMarkup(hour.weather_code, settings, hour.is_day)}</p>
      <p class="hour__temp${lang}">${vist}</p>
      <p class="hour__regn">${wet ? `${Math.round(rain)}%` : ""}</p>
    </div>`;
  }).join("");
  fitForsideHoursIcons(target);
}

// Meteocons tegner i en 128x128-boks, men motivet fylder kun ca. 65% af
// bredden, saa ikonerne ser smaa ud. Vi skalerer hvert ikon om kassens
// midte, indtil motivet fylder naesten hele kassen. Nogle ikoner (fx solen)
// drejer og fylder derfor mere i nogle oejeblikke end i andre, og regnens
// draaber falder ned gennem kassen. Vi maaler derfor det stoerste udsving
// fra midten over hele animationsforloebet og holder os inden for kassen,
// saa teksten aldrig bliver daekket.
function fitForsideHoursIcons(root) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll(".hour__vejr svg").forEach((svg) => {
    const vb = svg.viewBox && svg.viewBox.baseVal;
    if (!vb || !vb.width || typeof svg.getBBox !== "function") return;
    const midX = vb.x + vb.width / 2;
    const midY = vb.y + vb.height / 2;
    let maxAfstand = 0;
    const kanSætteTid = typeof svg.setCurrentTime === "function";
    const kanPause = typeof svg.pauseAnimations === "function";
    const varTid = kanSætteTid ? svg.getCurrentTime() : 0;
    if (kanPause) svg.pauseAnimations();
    for (let t = 0; t <= 6; t += 0.25) {
      try { if (kanSætteTid) svg.setCurrentTime(t); } catch (error) { break; }
      let box;
      try { box = svg.getBBox(); } catch (error) { box = null; }
      if (!box) continue;
      maxAfstand = Math.max(
        maxAfstand,
        Math.abs(box.x - midX),
        Math.abs(box.x + box.width - midX),
        Math.abs(box.y - midY),
        Math.abs(box.y + box.height - midY),
      );
    }
    if (kanPause) {
      try {
        if (kanSætteTid) svg.setCurrentTime(varTid);
        svg.unpauseAnimations();
      } catch (error) { /* rør ikke animationen */ }
    }
    if (!maxAfstand) return;
    const halv = Math.min(midX - vb.x, vb.x + vb.width - midX, midY - vb.y, vb.y + vb.height - midY);
    const scale = (1.0 * halv) / maxAfstand;
    if (!Number.isFinite(scale) || scale <= 1.001) return;
    svg.style.transformOrigin = "center";
    svg.style.transform = `scale(${Math.min(scale, 2).toFixed(3)})`;
  });
}

/// Kun familieaftaler de næste 24 timer. Skolekortene har hver deres
/// egen side, saa de skal ikke fylde her.
function familyEventsInNext24h(events, now = new Date()) {
  const start = now.getTime();
  const end = start + 24 * 60 * 60 * 1000;
  const today = eventDateKey({ local_date: localDateKey(now) });
  const tomorrow = eventDateKey({ local_date: localDateKey(new Date(now.getTime() + 24 * 60 * 60 * 1000)) });
  return events
    .filter((event) => event.source_kind !== "school")
    .filter((event) => {
      // Heldagsbegivenheder har ingen tid at regne efter, saa de tages
      // med naar de ligger i dag eller i morgen.
      if (event.all_day || !event.start_at) return eventDateKey(event) === today || eventDateKey(event) === tomorrow;
      const starts = new Date(event.start_at).getTime();
      const ends = event.end_at ? new Date(event.end_at).getTime() : starts;
      if (!Number.isFinite(starts) || !Number.isFinite(ends)) return false;
      // En aftale der er i gang tæller stadig, ellers forsvandt den
      // præcis mens folkene var ved at gå hjem.
      return ends >= start && starts < end;
    })
    .sort((a, b) => new Date(a.start_at || 0).getTime() - new Date(b.start_at || 0).getTime());
}

function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/// Den lille ugedag oven over tiden skal aldrig skubbe til titlen.
/// Skriftstoerrelsen trappes derfor op efter laengden paa tidsteksten,
/// saa dag-navnet passer til den kolonnebrede tiden selv laver: er der
/// plads nok (fx "Hele dagen"), kan ugedagen blive stoerre.
function dagslinjeDagSkala(tidLaengde) {
  if (tidLaengde >= 11) return "stor";
  if (tidLaengde >= 8) return "mellem";
  if (tidLaengde >= 5) return "lille";
  return "";
}

function weekdayForEvent(event) {
  const key = eventDateKey(event);
  if (!key) return "";
  return formatDate(key, { weekday: "long" });
}

function renderForsideEvents(events) {
  const target = $("#forside-events");
  if (!events.length) {
    target.innerHTML = `<p class="forside-empty">Ingen aftaler de næste 24 timer</p>`;
    return;
  }
  target.innerHTML = events.map((event) => {
    const started = !event.all_day && event.start_at && new Date(event.start_at).getTime() <= Date.now();
    const color = escapeHtml(event.source_color || "#5c7cfa");
    const tid = event.all_day ? "Hele dagen" : event.local_start_time || formatTime(event.start_at);
    const skala = dagslinjeDagSkala(tid.length);
    return `<div class="dagslinje">
      <span class="dagslinje__hvornaar">
        <span class="dagslinje__dag${skala ? ` dagslinje__dag--${skala}` : ""}">${escapeHtml(weekdayForEvent(event))}</span>
        <span class="dagslinje__tid">${escapeHtml(tid)}</span>
      </span>
      <span class="dagslinje__strek" style="background:${color}"></span>
      <span class="dagslinje__titel">${escapeHtml(event.title)}</span>
      ${started ? `<span class="dagslinje__tag">igang</span>` : ""}
    </div>`;
  }).join("");
}

/// Dage-tallet skal ikke konkurrere med navnet. Det er personen, man
/// skal kunne laese paa tværs af rummet, ikke optællingen.
function renderForsideBirthday(birthdays) {
  const target = $("#forside-birthday");
  const next = birthdays[0];
  if (!next) {
    target.innerHTML = `<p class="forside-empty">Ingen fødselsdage endnu</p>`;
    return;
  }
  const days = next.days_until === 0 ? "I dag" : next.days_until === 1 ? "I morgen" : `om ${next.days_until} dage`;
  // Ikonet er en fødselsdagskage (🎂, U+1F382) som tegnes i CSS:before.
  // Det bruger systemets emoji-skrift, så det virker på kiosken uden
  // nogen ekstra ikonfil eller CDN.
  target.innerHTML = `
    <p class="fodselsdag__navn"><span class="fodselsdag__flag" aria-hidden="true"></span><span class="fodselsdag__navn-tekst">${escapeHtml(next.name)}</span></p>
    <p class="fodselsdag__dato">${escapeHtml(formatDate(next.next_occurrence, { day: "numeric", month: "long" }))} · ${next.age} år</p>
    <p class="fodselsdag__dage">${escapeHtml(days)}</p>`;
}

function renderForsideTicker(hints = []) {
  const ticker = $("#forside-ticker");
  const inner = $("#forside-ticker-inner");
  if (!ticker || !inner) return;
  const liste = Array.isArray(hints) ? hints : [];
  if (!liste.length) {
    ticker.hidden = true;
    inner.innerHTML = "";
    return;
  }
  ticker.hidden = false;
  const label = $("#forside-ticker-label");
  if (label) {
    label.textContent = liste.every((hint) => hint.source_kind === "aula_post") ? "Aula" : "Husk";
  }
  const items = liste.map((hint) => {
    const tid = hint.all_day ? "Hele dagen" : hint.in_progress ? "igang" : hint.local_time || "";
    return `${hint.text || ""}${tid ? ` · ${tid}` : ""}`;
  });
  const separator = `<span class="forside-ticker-sep" aria-hidden="true"></span>`;
  const copy = `${items.map((text) => `<span class="forside-ticker-item">${escapeHtml(text)}</span>`).join(separator)}${separator}`;
  // Samme indhold to gange, så animationen kan løbe i et loop uden hop:
  // når den har rullet præcis én kopi, ser det ud som starten igen.
  inner.innerHTML = `<div class="forside-ticker-copy">${copy}</div><div class="forside-ticker-copy" aria-hidden="true">${copy}</div>`;
  if (inner.classList) inner.classList.remove("is-static");
  // Hastigheden følger teksten, så både korte og lange linjer ruller
  // i samme rolige tempo i stedet for at suse af sted.
  const chars = items.join("").length;
  inner.style.animationDuration = `${Math.min(90, Math.max(15, Math.round(chars * 0.22)))}s`;
  // Hvis alt indholdet kan være der på én gang, skal det ikke rulle.
  const track = ticker.querySelector ? ticker.querySelector(".forside-ticker-track") : null;
  const firstCopy = inner.querySelector ? inner.querySelector(".forside-ticker-copy") : null;
  const copyWidth = firstCopy?.getBoundingClientRect?.().width || 0;
  const trackWidth = track?.getBoundingClientRect?.().width || 0;
  if (copyWidth && trackWidth && copyWidth <= trackWidth && inner.classList) {
    inner.classList.add("is-static");
    // Den anden kopi bruges kun til rulningen. Uden rulning ville dens
    // start stå og dublere sig selv i højre kant, så den fjernes.
    const secondCopy = inner.querySelectorAll ? inner.querySelectorAll(".forside-ticker-copy")[1] : null;
    if (secondCopy) secondCopy.remove();
  }
}

function renderForsideHints(hints = []) {
  const liste = Array.isArray(hints) ? hints : [];
  // På det sekundære layout bor huskelinjerne ikke i det smalle
  // fødselsdagspanel, hvor de vokser ud over kanten. De løber i stedet
  // som en ticker i bunden, og panelet får lov at vise fødselsdagen.
  if (forsideLayout() === "secondary") {
    const target = $("#forside-hints");
    if (target) {
      target.hidden = true;
      target.innerHTML = "";
    }
    renderForsideTicker(liste);
    return;
  }
  const ticker = $("#forside-ticker");
  if (ticker) ticker.hidden = true;
  const target = $("#forside-hints");
  // Uden en aktiv huskelinje skal der ikke stå en tom boks med en
  // "Husk"-overskrift paa vaeggen. Skjult er renere end tomt.
  if (!liste.length) {
    target.hidden = true;
    target.innerHTML = "";
    return;
  }
  target.hidden = false;
  target.innerHTML = liste.map((hint) => {
    const tid = hint.all_day ? "Hele dagen" : hint.in_progress ? "igang" : hint.local_time || "";
    return `<p class="forside-hint">
      <span class="forside-hint__tekst">${escapeHtml(hint.text)}</span>
      ${tid ? `<span class="forside-hint__hvornår">${escapeHtml(tid)}</span>` : ""}
    </p>`;
  }).join("");
}

function forsideTab(settings = state.settings) {
  return ["events", "switches", "temperatures"].includes(settings?.forside_tab)
    ? settings.forside_tab
    : "events";
}

function applyForsideTab(tab) {
  const valgt = ["events", "switches", "temperatures"].includes(tab) ? tab : "events";
  state.forsideTab = valgt;
  $$("[data-forside-tab]").forEach((button) => {
    button.setAttribute("aria-selected", button.dataset.forsideTab === valgt ? "true" : "false");
  });
  const aftaler = $("#forside-events");
  const knapper = $("#forside-ha-switches");
  const temperaturer = $("#forside-ha-temperatures");
  if (aftaler) aftaler.hidden = valgt !== "events";
  if (knapper) knapper.hidden = valgt !== "switches";
  if (temperaturer) temperaturer.hidden = valgt !== "temperatures";
  if (valgt === "switches") renderHaSwitches();
  if (valgt === "temperatures") renderHaTemperatures();
  if (valgt !== "events" && !state.ha) loadHaState();
}

async function setForsideTab(tab) {
  applyForsideTab(tab);
  const select = $("#setting-forside-tab");
  if (select) select.value = state.forsideTab;
  try {
    await api("/api/settings", { method: "PATCH", body: { forside_tab: state.forsideTab } });
  } catch (error) {
    showToast(error.message, true);
  }
}

function haEmptyText(ha, what) {
  if (ha?.error) return ha.error;
  if (!ha?.configured && !(ha?.switches || []).length && !(ha?.temperatures || []).length) {
    return "Forbind Home Assistant under Indstillinger for at se " + what + ".";
  }
  return `Ingen ${what} valgt endnu. Vælg dem under Indstillinger.`;
}

/// Knapperne vises som store fliser med tydelig tændt/slukket-status, så de
/// kan bruges fra vægskærmen og ikke kun med mus.
function renderHaSwitches() {
  const target = $("#forside-ha-switches");
  if (!target) return;
  const ha = state.ha || {};
  const items = Array.isArray(ha.switches) ? ha.switches : [];
  if (!items.length) {
    target.innerHTML = `<p class="forside-empty">${escapeHtml(haEmptyText(ha, "knapper"))}</p>`;
    return;
  }
  target.innerHTML = items.map((item) => {
    const on = item.on === true;
    const status = item.unavailable ? "Ikke tilgængelig" : (on ? "Tændt" : "Slukket");
    return `<button class="ha-tile ha-tile--switch${on ? " is-on" : ""}" type="button" data-ha-entity="${escapeHtml(item.entity_id)}" data-ha-service="${on ? "turn_off" : "turn_on"}" aria-pressed="${on ? "true" : "false"}"${item.unavailable ? " disabled" : ""}><span class="ha-tile__navn">${escapeHtml(item.name || item.entity_id)}</span><span class="ha-tile__status">${escapeHtml(status)}</span></button>`;
  }).join("");
}

function renderHaTemperatures() {
  const target = $("#forside-ha-temperatures");
  if (!target) return;
  const ha = state.ha || {};
  const items = Array.isArray(ha.temperatures) ? ha.temperatures : [];
  if (!items.length) {
    target.innerHTML = `<p class="forside-empty">${escapeHtml(haEmptyText(ha, "temperaturer"))}</p>`;
    return;
  }
  target.innerHTML = items.map((item) => {
    const tekst = item.unavailable || item.value === null || item.value === undefined
      ? "--"
      : `${item.value}${item.unit || "°C"}`;
    return `<div class="ha-tile"><span class="ha-tile__navn">${escapeHtml(item.name || item.entity_id)}</span><span class="ha-tile__temp">${escapeHtml(tekst)}</span><span class="ha-tile__entity">${escapeHtml(item.entity_id)}</span></div>`;
  }).join("");
}

function renderHaForside() {
  renderHaSwitches();
  renderHaTemperatures();
}

async function loadHaState() {
  try {
    state.ha = await api("/api/homeassistant/state");
  } catch (error) {
    state.ha = {
      configured: !!state.settings?.homeassistant_configured,
      switches: [],
      temperatures: [],
      error: error.message,
    };
  }
  renderHaForside();
}

async function haToggle(entityId, service, button) {
  if (state.haBusy) return;
  state.haBusy = true;
  if (button) button.disabled = true;
  try {
    const updated = await api("/api/homeassistant/toggle", {
      method: "POST",
      body: { entity_id: entityId, service },
    });
    if (state.ha && Array.isArray(state.ha.switches)) {
      state.ha.switches = state.ha.switches.map((item) => (item.entity_id === entityId ? updated : item));
    }
    renderHaSwitches();
  } catch (error) {
    showToast(error.message, true);
    await loadHaState();
  } finally {
    state.haBusy = false;
    if (button) button.disabled = false;
  }
}

function renderForside(summary) {
  const settings = summary?.settings || {};
  renderForsideHours(summary?.weather, settings);
  renderForsideEvents(familyEventsInNext24h(summary?.events || []));
  renderForsideBirthday(summary?.birthdays || []);
  renderForsideHints(summary?.event_hints || []);
  renderForsideChores();
  applyForsideTab(forsideTab(settings));
}


function eventItem(event, compact = false) {
  const sourceLabel = event.source_kind === "school" ? `Skole · ${event.source_name || "Skoleskema"}` : event.source_name || "Kalender";
  return `<div class="event-item" data-event-id="${escapeHtml(event.id)}"><span class="event-color" style="background:${escapeHtml(event.source_color || "#5c7cfa")}"></span><div class="event-main"><p class="event-title">${escapeHtml(event.title)}</p><div class="event-meta">${event.location ? `<span>${escapeHtml(event.location)}</span>` : ""}<span>${escapeHtml(sourceLabel)}</span></div></div><span class="event-time">${escapeHtml(compact ? formatEventTime(event) : formatEventTime(event))}</span></div>`;
}

function renderTodayEvents(events) {
  const target = $("#today-events");
  if (!events.length) {
    target.innerHTML = `<div class="empty-state">Der er ingen familieaftaler de næste dage.<br>Tilføj en kalender under indstillinger.</div>`;
    return;
  }
  target.innerHTML = events.slice(0, 8).map((event) => eventItem(event)).join("");
}

function groupEventsBySource(events) {
  const grouped = new Map();
  for (const event of events) {
    const sourceId = String(event.source_id || event.source_name || "calendar");
    if (!grouped.has(sourceId)) grouped.set(sourceId, { name: event.source_name || "Kalender", color: event.source_color || "#5c7cfa", events: [] });
    grouped.get(sourceId).events.push(event);
  }
  return [...grouped.values()];
}

function renderTodaySchoolEvents(events) {
  const target = $("#today-school-events");
  if (!events.length) {
    target.innerHTML = `<div class="empty-state">Ingen skoletimer i dag.</div>`;
    return;
  }
  target.innerHTML = groupEventsBySource(events).map((group) => `<section class="agenda-group"><h3><i style="background:${escapeHtml(group.color)}"></i><span class="agenda-source-name">${escapeHtml(group.name)}</span><span class="agenda-count">${group.events.length}</span></h3><div class="event-list">${group.events.map((event) => eventItem(event)).join("")}</div></section>`).join("");
}

function birthdayItem(birthday) {
  const days = birthday.days_until === 0 ? "I dag" : birthday.days_until === 1 ? "I morgen" : `Om ${birthday.days_until} dage`;
  return `<div class="birthday-item"><div class="avatar" style="background:${escapeHtml(birthday.color || "#f59e0b")}">${escapeHtml(initials(birthday.name))}</div><div class="birthday-copy"><strong>${escapeHtml(birthday.name)}</strong><span>${escapeHtml(formatDate(birthday.next_occurrence, { day: "numeric", month: "long" }))} · ${birthday.age} år</span></div><span class="birthday-days">${escapeHtml(days)}</span></div>`;
}

function renderBirthdayPreview(birthdays) {
  const target = $("#today-birthdays");
  target.innerHTML = birthdays.length ? birthdays.slice(0, 4).map(birthdayItem).join("") : `<div class="empty-state">Tilføj fødselsdage for at se dem her.</div>`;
}

function renderMembers(members) {
  const target = $("#today-members");
  target.innerHTML = members.length ? members.map((member) => `<div class="member-item"><div class="avatar" style="background:${escapeHtml(member.color || "#5c7cfa")}">${member.avatar_url ? `<img class="avatar-image" src="${escapeHtml(member.avatar_url)}" alt="">` : escapeHtml(initials(member.name))}</div><div class="member-copy"><strong>${escapeHtml(member.name)}</strong><span>Familiemedlem</span></div></div>`).join("") : `<div class="empty-state">Ingen familiemedlemmer endnu.</div>`;
}

function renderChecklist(items) {
  const target = $("#today-checklist");
  target.innerHTML = items.length ? items.slice(0, 12).map((item) => `<div class="check-row ${item.done ? "done" : ""}"><input type="checkbox" data-check-id="${item.id}" ${item.done ? "checked" : ""} aria-label="${escapeHtml(item.text)}"><label>${escapeHtml(item.text)}</label>${item.source === "icloud" ? `<span class="check-badge">iCloud</span>` : ""}<span class="check-actions"><button class="icon-button" data-edit-check="${item.id}" type="button" aria-label="Rediger opgave" title="Rediger">${icon("pencil")}</button><button class="icon-button" data-delete-check="${item.id}" type="button" aria-label="Slet opgave" title="Slet">${icon("trash")}</button></span></div>`).join("") : `<div class="empty-state">Ingen opgaver lige nu.</div>`;
}

/* ================= Daglige gøremål ================= */

function findChore(id) {
  for (const column of state.chores?.columns || []) {
    for (const period of column.periods || []) {
      for (const chore of period.chores || []) {
        if (String(chore.id) === String(id)) return { chore, column };
      }
    }
  }
  return null;
}

function choreDateLabel(value) {
  const parsed = parseDateKey(value);
  const label = formatDate(parsed, { weekday: "long", day: "numeric", month: "long" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/* ---- Forsidens sekundære layout ----
   Det sekundære layout er forsiden som den plejer, plus dagens gøremål.
   Kun det afsnit der hører til tidspunktet på dagen fylder panelet, så
   skærmen skifter fra morgen- til eftermiddags- og aftengøremål af sig
   selv. Gøremål-fanen viser altid alle afsnit og alle personer. */

function forsideLayout(settings = state.settings) {
  return settings?.forside_layout === "secondary" ? "secondary" : "primary";
}

const CHORE_PERIOD_ORDER = ["morning", "afternoon", "evening", "weekend"];
const CHORE_PERIOD_LABELS = {
  morning: "Morgen",
  afternoon: "Eftermiddag",
  evening: "Aften",
  weekend: "Weekend",
};

function chorePeriodForTime(value = new Date(), weekend = false) {
  if (weekend) return "weekend";
  const hour = value instanceof Date ? value.getHours() : Number(value) || 0;
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

function forsideChoreModel(payload, now = new Date()) {
  if (!payload) return null;
  const weekend = typeof payload.weekend === "boolean"
    ? payload.weekend
    : now.getDay() === 0 || now.getDay() === 6;
  const preferred = chorePeriodForTime(now, weekend);
  const byPeriod = new Map();
  for (const column of payload.columns || []) {
    for (const period of column.periods || []) {
      const entry = byPeriod.get(period.period) || {
        period: period.period,
        label: period.label || CHORE_PERIOD_LABELS[period.period] || period.period,
        total: 0,
        done: 0,
      };
      entry.total += period.chores?.length || 0;
      entry.done += (period.chores || []).filter((chore) => chore.done).length;
      byPeriod.set(period.period, entry);
    }
  }
  const grandTotal = (payload.columns || []).reduce((sum, column) => sum + (column.total || 0), 0);
  const grandDone = (payload.columns || []).reduce((sum, column) => sum + (column.done || 0), 0);
  const base = {
    period: preferred,
    label: CHORE_PERIOD_LABELS[preferred],
    total: 0,
    done: 0,
    complete: false,
    columns: [],
    others: [],
    grandTotal,
    grandDone,
  };
  if (!grandTotal) return base;
  // Det aktuelle afsnit først, derefter resten af dagen i rækkefølge (med
  // omvikling), så et tomt afsnit aldrig giver et tomt panel, mens der
  // stadig er ubrugte gøremål senere i dag.
  const start = Math.max(0, CHORE_PERIOD_ORDER.indexOf(preferred));
  const order = CHORE_PERIOD_ORDER.map((_, index) => CHORE_PERIOD_ORDER[(start + index) % CHORE_PERIOD_ORDER.length]);
  const chosen = order.find((key) => {
    const entry = byPeriod.get(key);
    return entry && entry.total > entry.done;
  }) || order.find((key) => byPeriod.get(key)?.total > 0) || preferred;
  const chosenEntry = byPeriod.get(chosen);
  const columns = (payload.columns || []).flatMap((column) => {
    const period = (column.periods || []).find((item) => item.period === chosen);
    if (!period?.chores?.length) return [];
    return [{
      name: column.name,
      color: column.color,
      avatar_url: column.avatar_url,
      chores: period.chores,
    }];
  });
  return {
    ...base,
    period: chosen,
    label: chosenEntry?.label || CHORE_PERIOD_LABELS[chosen] || chosen,
    total: chosenEntry?.total || 0,
    done: chosenEntry?.done || 0,
    complete: Boolean(chosenEntry && chosenEntry.total > 0 && chosenEntry.done === chosenEntry.total),
    columns,
    others: CHORE_PERIOD_ORDER
      .filter((key) => key !== chosen && byPeriod.get(key)?.total > 0)
      .map((key) => ({ ...byPeriod.get(key) })),
  };
}

function renderForsideChores() {
  const panel = $("#forside-chores-panel");
  const layout = forsideLayout();
  const view = document.querySelector('[data-view-panel="forside"]');
  if (view?.dataset) view.dataset.forsideLayout = layout;
  if (!panel) return;
  panel.hidden = layout !== "secondary";
  if (layout !== "secondary") return;
  const target = $("#forside-chores");
  if (!target) return;
  const title = $("#forside-chores-title");
  const foot = $("#forside-chores-foot");
  const payload = state.chores;
  if (!payload) {
    if (title) title.textContent = "Gøremål i dag";
    target.innerHTML = `<p class="forside-empty">Henter dagens gøremål…</p>`;
    if (foot) foot.textContent = "";
    return;
  }
  const model = forsideChoreModel(payload);
  if (!model || !model.grandTotal) {
    if (title) title.textContent = "Gøremål i dag";
    target.innerHTML = `<p class="forside-empty">Ingen gøremål endnu</p>`;
    if (foot) foot.textContent = "Opret dem på Gøremål-fanen";
    return;
  }
  if (title) title.textContent = `Gøremål · ${model.label}`;
  target.innerHTML = model.columns.map((column) => {
    const done = column.chores.filter((chore) => chore.done).length;
    const avatar = column.avatar_url
      ? `<img class="avatar-image" src="${escapeHtml(column.avatar_url)}" alt="">`
      : escapeHtml(initials(column.name));
    const rows = column.chores.map((chore) => `
      <label class="forside-chore-row${chore.done ? " done" : ""}">
        <input class="forside-chore-check" type="checkbox" data-forside-chore-check="${chore.id}" ${chore.done ? "checked" : ""} aria-label="${escapeHtml(chore.title)}">
        <span class="forside-chore-title">${escapeHtml(chore.title)}</span>
      </label>`).join("");
    return `<div class="forside-chore-person">
      <div class="forside-chore-person-head">
        <span class="forside-chore-dot" style="background:${escapeHtml(column.color || "#8e8e93")}">${avatar}</span>
        <strong>${escapeHtml(column.name)}</strong>
        <span class="forside-chore-person-count">${done}/${column.chores.length}</span>
      </div>
      ${rows}
    </div>`;
  }).join("");
  if (foot) {
    const parts = [];
    if (model.complete) parts.push(`${model.label} er klaret`);
    for (const other of model.others) parts.push(`${other.label} ${other.done}/${other.total}`);
    foot.textContent = parts.join(" · ");
  }
}

function renderChores() {
  const grid = $("#chores-grid");
  if (!grid) return;
  const payload = state.chores;
  if (!payload) {
    grid.innerHTML = `<div class="empty-state chores-empty">Indlæser dagens gøremål…</div>`;
    return;
  }
  const columns = payload.columns || [];
  const total = columns.reduce((sum, column) => sum + column.total, 0);
  const done = columns.reduce((sum, column) => sum + column.done, 0);
  const percent = total ? Math.round((done / total) * 100) : 0;

  $("#chores-intro").textContent = `${choreDateLabel(payload.date)}${payload.weekend ? " · weekend" : ""} · nulstilles hver dag`;
  $("#chores-progress-label").textContent = `${done} af ${total} klaret`;
  $("#chores-progress-bar").style.width = `${percent}%`;
  const track = $(".chores-progress-track");
  if (track) track.setAttribute("aria-valuenow", String(percent));

  if (!total) {
    grid.innerHTML = `<div class="panel chores-empty">
      <h2>Ingen gøremål endnu</h2>
      <p>Opret de faste rutiner med ét tryk, eller tilføj dem selv. Hver person får sin egen kolonne.</p>
      <div class="chores-empty-actions">
        <button class="button secondary" data-chore-template type="button">Opret standardrutiner</button>
        <button class="text-button" data-add-chore type="button">${icon("plus", 14)} Tilføj selv</button>
      </div>
    </div>`;
    return;
  }

  grid.innerHTML = columns.map((column) => {
    const columnPercent = column.total ? Math.round((column.done / column.total) * 100) : 0;
    const avatar = column.avatar_url
      ? `<img class="avatar-image" src="${escapeHtml(column.avatar_url)}" alt="">`
      : escapeHtml(initials(column.name));
    const memberId = column.member?.id ?? "";
    const periods = (column.periods || []).map((period) => `
      <section class="chore-period">
        <h3>${escapeHtml(period.label)}<span>${period.chores.filter((chore) => chore.done).length}/${period.chores.length}</span></h3>
        ${period.chores.map((chore) => {
          const fieldId = `chore-${chore.id}`;
          return `<div class="chore-row${chore.done ? " done" : ""}">
            <input class="chore-check" id="${fieldId}" type="checkbox" data-chore-check="${chore.id}" ${chore.done ? "checked" : ""}>
            <label class="chore-title" for="${fieldId}">${escapeHtml(chore.title)}</label>
            <button class="icon-button chore-edit" data-edit-chore="${chore.id}" type="button" aria-label="Rediger ${escapeHtml(chore.title)}" title="Rediger">${icon("pencil", 14)}</button>
          </div>`;
        }).join("")}
      </section>`).join("");
    const summary = column.total ? `${column.done} af ${column.total} klaret` : "Ingen gøremål endnu";
    const counter = column.total
      ? `<span class="chore-count${columnPercent === 100 ? " is-complete" : ""}">${columnPercent}%</span>`
      : "";
    const meter = column.total
      ? `<div class="chore-meter" aria-hidden="true"><span style="width:${columnPercent}%"></span></div>`
      : "";
    return `<article class="panel chore-column" data-chore-column="${escapeHtml(memberId)}">
      <header class="chore-column-head">
        <div class="member-item">
          <div class="avatar" style="background:${escapeHtml(column.color)}">${avatar}</div>
          <div class="member-copy"><strong>${escapeHtml(column.name)}</strong><span>${summary}</span></div>
        </div>
        ${counter}
      </header>
      ${meter}
      ${periods || `<p class="chore-column-empty">Ingen gøremål til ${escapeHtml(column.name)}.</p>`}
      <button class="text-button chore-add" data-add-chore-member="${escapeHtml(memberId)}" type="button">${icon("plus", 14)} Tilføj gøremål</button>
    </article>`;
  }).join("");
}

async function loadChores(silent = false) {
  try {
    state.chores = await api("/api/chores");
    renderChores();
    renderForsideChores();
  } catch (error) {
    const grid = $("#chores-grid");
    if (grid) {
      grid.innerHTML = `<div class="empty-state chores-empty"><strong>Kunne ikke hente gøremålene.</strong><span>${escapeHtml(error.message)}</span><button class="button secondary" data-reload-chores type="button">Prøv igen</button></div>`;
    }
    if (state.chores) renderForsideChores();
    else if (forsideLayout() === "secondary") {
      const target = $("#forside-chores");
      if (target) target.innerHTML = `<p class="forside-empty">Kunne ikke hente gøremålene</p>`;
    }
    if (!silent) showToast(error.message, true);
  }
}

function openChoreModal(chore = null, presetMember = "") {
  const members = state.summary?.members || [];
  const memberId = chore?.member_id ?? (presetMember === "" ? "" : presetMember);
  const options = [`<option value="" ${memberId === "" || memberId == null ? "selected" : ""}>Fælles</option>`]
    .concat(members.map((member) => `<option value="${member.id}" ${String(memberId) === String(member.id) ? "selected" : ""}>${escapeHtml(member.name)}</option>`))
    .join("");
  const periods = [
    ["morning", "Morgen"],
    ["afternoon", "Eftermiddag"],
    ["evening", "Aften"],
    ["weekend", "Weekend"],
  ].map(([value, label]) => `<option value="${value}" ${(chore?.period || "morning") === value ? "selected" : ""}>${label}</option>`).join("");
  const body = `${field("Gøremål", "title", chore?.title || "", "text", "required maxlength=200")}
    <div class="form-row">
      <div><label for="field-chore-member">Hvem</label><select id="field-chore-member" name="member_id">${options}</select></div>
      <div><label for="field-chore-period">Hvornår</label><select id="field-chore-period" name="period">${periods}</select></div>
    </div>
    <p class="muted small-copy">Weekend-gøremål vises kun lørdag og søndag. Alle andre vises hver dag.</p>`;
  openModal(chore ? "Rediger gøremål" : "Nyt gøremål", body, async (values) => {
    const payload = {
      title: values.title.trim(),
      member_id: values.member_id ? Number(values.member_id) : null,
      period: values.period,
    };
    await api(chore ? `/api/chores/${chore.id}` : "/api/chores", { method: chore ? "PATCH" : "POST", body: payload });
    await loadChores(true);
    showToast(chore ? "Gøremålet er opdateret" : "Gøremålet er tilføjet");
  }, chore ? "Gem ændringer" : "Tilføj gøremål");

  if (!chore) return;
  const actions = $(".modal-actions", modalRoot);
  if (!actions) return;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "button danger";
  remove.textContent = "Slet";
  remove.addEventListener("click", async () => {
    if (!window.confirm(`Slet “${chore.title}”?`)) return;
    try {
      await api(`/api/chores/${chore.id}`, { method: "DELETE" });
      closeModal();
      await loadChores(true);
      showToast("Gøremålet er slettet");
    } catch (error) {
      showToast(error.message, true);
    }
  });
  actions.prepend(remove);
}

async function createChoreTemplate() {
  try {
    const result = await api("/api/chores/template", { method: "POST" });
    await loadChores(true);
    showToast(result.created ? "Standardrutinerne er oprettet" : "Der er allerede gøremål");
  } catch (error) {
    showToast(error.message, true);
  }
}

async function resetChores() {
  if (!window.confirm("Fjern alle tjekmarker for i dag?")) return;
  try {
    const result = await api("/api/chores/reset", { method: "POST" });
    await loadChores(true);
    showToast(result.reset ? "Dagen er nulstillet" : "Der var ingen tjekmarker");
  } catch (error) {
    showToast(error.message, true);
  }
}

async function toggleChoreCheck(id, done) {
  const found = findChore(id);
  if (!found) return;
  found.chore.done = done;
  found.column.done = Math.max(0, found.column.done + (done ? 1 : -1));
  renderChores();
  renderForsideChores();
  try {
    await api(`/api/chores/${id}/check`, { method: "PUT", body: { done } });
  } catch (error) {
    showToast(error.message, true);
    await loadChores(true);
  }
}

function renderIcloudNote() {
  const card = $("#icloud-note-card");
  const configured = state.settings.notes_imap_configured;
  const note = state.icloudNote;
  card.hidden = !configured;
  if (!configured) return;
  $("#icloud-note-title").textContent = (note?.title || "") || $("#setting-notes-title").value || "iCloud-note";
  const body = $("#today-icloud-note");
  if (note?.error && note.error !== "disabled") {
    body.innerHTML = `<p class="muted small-copy">${escapeHtml(note.error)}</p><p class="muted small-copy">Tjek Apple-id/app-specifikt password under <a href="#" data-view-link="settings" class="text-button">Indstillinger</a>.</p>`;
  } else if (!note?.enabled) {
    body.innerHTML = `<p class="muted small-copy">iCloud-note er gemt, men visningen er slået fra – marker “Aktivér visning af note” under <a href="#" data-view-link="settings" class="text-button">Indstillinger</a> og gem igen.</p>`;
  } else if (note?.found === false) {
    const diagnostic = note.debug
      ? `<p class="muted small-copy debug-copy"><strong>Diagnostik:</strong> ${escapeHtml(note.debug)}</p>`
      : "";
    body.innerHTML = `<p class="muted small-copy">Noten <strong>“${escapeHtml(note.title || $("#setting-notes-title").value || "")}”</strong> blev ikke fundet i iCloud. Tjek at titlen i “Note-titel”-feltet staver præcist som i Notes-appen – kun en note med nøjagtig samme titel vises.</p>${diagnostic}`;
  } else if (note.content) {
    body.innerHTML = `<p>${escapeHtml(note.content)}</p>`;
  } else {
    body.innerHTML = `<p class="muted small-copy">Noten er tom eller blev ikke fundet endnu.</p>`;
  }
}

function renderBirthdayGrid(birthdays) {
  const target = $("#birthday-grid");
  if (!birthdays.length) {
    target.innerHTML = `<div class="empty-state">Ingen fødselsdage endnu. Tryk på “Tilføj fødselsdag” for at komme i gang.</div>`;
    return;
  }
  target.innerHTML = birthdays.map((birthday) => `<article class="panel birthday-card ${birthday.is_today ? "is-today" : ""}" style="color:${escapeHtml(birthday.color || "#f5c76b")}"><div class="card-actions"><button class="icon-button" data-edit-birthday="${birthday.id}" type="button" aria-label="Rediger">${icon("pencil")}</button><button class="icon-button" data-delete-birthday="${birthday.id}" type="button" aria-label="Slet">${icon("trash")}</button></div><p class="eyebrow" style="color:inherit">${birthday.is_today ? "I dag" : birthday.days_until === 1 ? "I morgen" : `Om ${birthday.days_until} dage`}</p><div class="big-days">${birthday.days_until === 0 ? "I dag" : birthday.days_until}</div><p class="birthday-name">${escapeHtml(birthday.name)}</p><p class="birthday-meta">${escapeHtml(formatDate(birthday.next_occurrence, { day: "numeric", month: "long", year: "numeric" }))} · ${birthday.age} år</p>${birthday.notes ? `<p class="birthday-meta">${escapeHtml(birthday.notes)}</p>` : ""}</article>`).join("");
}

function sourceStatus(source) {
  if (source.last_error) return "Fejl";
  if (source.last_synced_at) return `Synk ${formatShortDate(source.last_synced_at)}`;
  return "Ikke synk";
}

function sourceActions(source) {
  return `<div class="source-actions"><span class="source-status ${source.last_error ? "error" : ""}">${escapeHtml(sourceStatus(source))}</span><button class="icon-button" data-sync-source="${source.id}" type="button" aria-label="Synk">${icon("refresh")}</button><button class="icon-button" data-edit-source="${source.id}" type="button" aria-label="Rediger">${icon("pencil")}</button><button class="icon-button" data-delete-source="${source.id}" type="button" aria-label="Slet">${icon("trash")}</button></div>`;
}

/* ================= Husk paa aftaler ================= */

/* Kalenderens egen huskelinjer. Det er ikke iCloud-Paamindelser og
   har intet med dem at gøre; de to skal bare ikke forveksles. */
function reminderSourceLabel(rule, sources) {
  const kind = rule.source_kind === "school" ? "Skoleskema" : "Familiekalender";
  if (rule.source_id === null || rule.source_id === undefined) return `${kind} · alle`;
  const source = sources.find((item) => String(item.id) === String(rule.source_id));
  return `${kind} · ${source ? source.name : "ukendt kalender"}`;
}

function reminderMatchLabel(rule) {
  return rule.match_mode === "contains" ? `indeholder “${rule.match_value}”` : `præcis “${rule.match_value}”`;
}

function renderEventReminders(reminders, sources) {
  const target = $("#event-reminder-list");
  if (!reminders.length) {
    target.innerHTML = `<div class="empty-state">Ingen huskelinjer endnu. Føj en regel for hver aftale, du vil huske noget til.</div>`;
    return;
  }
  // Der er plads til tre paa vaeggen. Hvis der er flere aktive, skal
  // brugeren kende det, ellers virker det som om en regel bare er
  // gaaet tabt.
  const total = state.summary?.event_hints_total;
  const skjult = typeof total === "number" && total > (state.summary?.event_hints || []).length
    ? `<p class="muted small-copy">${total} huskelinjer er aktive lige nu. Der vises kun de 3 første på væggen under fødselsdagen.</p>`
    : "";
  target.innerHTML = skjult + reminders.map((rule) => `<div class="settings-list-item ${rule.enabled ? "" : "is-off"}">
      <div class="member-copy">
        <strong>${escapeHtml(rule.text)}</strong>
        <span>${escapeHtml(reminderSourceLabel(rule, sources))} · ${escapeHtml(reminderMatchLabel(rule))} · ${rule.lead_hours} t før</span>
      </div>
      <div class="frame-actions">
        <button class="icon-button" data-toggle-reminder="${rule.id}" type="button" aria-label="${rule.enabled ? "Slå fra" : "Slå til"}">${rule.enabled ? "◉" : "○"}</button>
        <button class="icon-button" data-delete-reminder="${rule.id}" type="button" aria-label="Slet">${icon("trash")}</button>
      </div>
    </div>`).join("");
}

/* Kildelisten skal kun vise kalendere af den valgte slags, elfter
   ville en regel kunne pege paa et skoleskema og alligevel sige
   "Familiekalender". */
function renderReminderSourceOptions(sources) {
  const kind = $("#reminder-source-kind").value;
  const select = $("#reminder-source-id");
  const matching = sources.filter((source) => (source.kind || "calendar") === kind);
  const tidligere = select.value;
  select.innerHTML = `<option value="">Alle ${kind === "school" ? "skoleskemaer" : "familiekalendere"}</option>`
    + matching.map((source) => `<option value="${escapeHtml(source.id)}">${escapeHtml(source.name)}</option>`).join("");
  // Behold valget hvis den stadig findes, ellers fald tilbage til alle.
  select.value = matching.some((source) => String(source.id) === String(tidligere)) ? tidligere : "";
}

/* Datalisten er en hjælp til at skrive titlen rigtig. En titel der er
   forkert, matcher præcis intet, og brugeren kan ikke se hvorfor. */
function renderReminderTitleOptions(summary) {
  const kind = $("#reminder-source-kind").value;
  const titles = [...new Set((summary?.events || [])
    .filter((event) => (event.source_kind || "calendar") === kind)
    .map((event) => event.title)
    .filter(Boolean))].sort((a, b) => a.localeCompare(b, "da"));
  $("#reminder-title-options").innerHTML = titles.map((title) => `<option value="${escapeHtml(title)}"></option>`).join("");
}

async function deleteEventReminder(id) {
  if (!window.confirm("Vil du slette denne huskelinje?")) return;
  try {
    await api(`/api/event-reminders/${id}`, { method: "DELETE" });
    await Promise.all([loadEventReminders(), loadSummary(true)]);
    showToast("Huskelinje slettet");
  } catch (error) {
    showToast(error.message, true);
  }
}

/* En slået fra linje skal blive liggende, så brugeren kan tænde for den
   igen senere i stedet for at skulle skrive den fra bunden. */
async function toggleEventReminder(id) {
  try {
    const current = (state.eventReminders || []).find((rule) => String(rule.id) === String(id));
    if (!current) return;
    await api(`/api/event-reminders/${id}`, { method: "PATCH", body: { enabled: !current.enabled } });
    await Promise.all([loadEventReminders(), loadSummary(true)]);
  } catch (error) {
    showToast(error.message, true);
  }
}

async function loadEventReminders() {
  const [reminders, sources] = await Promise.all([
    api("/api/event-reminders").catch(() => ({ event_reminders: [] })),
    api("/api/calendars").catch(() => ({ calendars: [] })),
  ]);
  const sourceList = sources.calendars || [];
  state.calendars = sourceList;
  state.eventReminders = reminders.event_reminders || [];
  renderReminderSourceOptions(sourceList);
  renderEventReminders(reminders.event_reminders || [], sourceList);
  renderReminderTitleOptions(state.summary);
  return sourceList;
}

function renderSources(sources) {
  const target = $("#source-list");
  const calendars = sources.filter((source) => (source.kind || "calendar") === "calendar");
  target.innerHTML = calendars.length ? calendars.map((source) => `<div class="source-item"><div class="source-info"><strong>${escapeHtml(source.name)}</strong><span>${escapeHtml(source.url)}</span></div>${sourceActions(source)}</div>`).join("") : `<div class="empty-state">Ingen familiekalendere endnu. Tilføj en delt ICS- eller WebCal-url.</div>`;
}

function renderFrames(frames) {
  const target = $("#frame-grid");
  if (!frames.length) {
    target.innerHTML = `<div class="empty-state frame-empty">Ingen widgets endnu. Tilføj en iframe, for eksempel Home Assistant eller en nyhedsside.</div>`;
    return;
  }
  target.innerHTML = frames.map((frame) => `<article class="panel frame-item" style="min-height:${frame.height + 54}px"><div class="frame-header"><div><strong>${escapeHtml(frame.name)}</strong><span> · iframe</span></div><div class="frame-actions"><button class="icon-button" data-edit-frame="${frame.id}" type="button" aria-label="Rediger">${icon("pencil")}</button><button class="icon-button" data-delete-frame="${frame.id}" type="button" aria-label="Slet">${icon("trash")}</button></div></div><iframe src="${escapeHtml(frame.url)}" title="${escapeHtml(frame.name)}" height="${frame.height}" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"></iframe></article>`).join("");
}

/* ================= Layout-editor for I dag-siden ================= */

/* Kortene ligger i procent af skærmen, så miniature-editoren og den rigtige
   I dag-side bruger præcis de samme tal. */
const LAYOUT_CARDS = [
  { id: "hero", name: "Vejr, overskrift og tagline", hint: "Hero-kortet", x: 0, y: 0, w: 40, h: 30, align: "left", valign: "top", hidden: false },
  { id: "stat-events", name: "Familieaftaler i dag", hint: "Stat-kort", x: 41, y: 0, w: 28, h: 30, align: "left", valign: "top", hidden: false },
  { id: "stat-birthday", name: "Næste fødselsdag", hint: "Stat-kort", x: 70, y: 0, w: 30, h: 30, align: "left", valign: "top", hidden: false },
  { id: "calendar", name: "Familiekalender", hint: "Næste dage", x: 0, y: 31, w: 40, h: 34, align: "left", valign: "top", hidden: false },
  { id: "school", name: "Skoleskema", hint: "I skolen", x: 41, y: 31, w: 28, h: 34, align: "left", valign: "top", hidden: false },
  { id: "birthdays", name: "Fødselsdage", hint: "Det er værd at huske", x: 70, y: 31, w: 30, h: 34, align: "left", valign: "top", hidden: false },
  { id: "members", name: "Familien", hint: "Hjemme", x: 0, y: 66, w: 40, h: 34, align: "left", valign: "top", hidden: false },
  { id: "checklist", name: "Små opgaver", hint: "Checkliste", x: 41, y: 66, w: 28, h: 34, align: "left", valign: "top", hidden: false },
  { id: "icloud-note", name: "Note fra iCloud", hint: "Fra iCloud", x: 70, y: 66, w: 30, h: 34, align: "left", valign: "top", hidden: false },
];

const LAYOUT_MIN_W = 8;
const LAYOUT_MIN_H = 5;

function defaultLayout() {
  return LAYOUT_CARDS.map((card) => ({ ...card }));
}

/// Gemmer det, brugeren har ændret, så det kan sendes til serveren.
function layoutState() {
  if (!state.layout) state.layout = defaultLayout();
  return state.layout;
}

/// Læser det gemte layout og lader ukendte kort beholde standardværdier,
/// så et kort der kommer til senere ikke forsvinder helt.
function loadLayout(settings) {
  // Summary genindlæses automatisk hvert 60. sekund. Hvis brugeren er ved at
  // redigere, må de ugemte ændringer ikke forsvinde.
  if (state.layoutDirty) return;
  const stored = parseLayout(settings.today_layout);
  const byId = new Map((stored || []).map((item) => [item.id, item]));
  state.layout = LAYOUT_CARDS.map((card) => clampCard({ ...card, ...(byId.get(card.id) || {}) }));
  state.layoutMode = settings.today_layout_mode === "manual" ? "manual" : "auto";
  state.todayColumns = String(Number(settings.today_columns) || 4);
  state.customCss = settings.today_custom_css || "";
  if (state.selectedCard && !state.layout.some((item) => item.id === state.selectedCard)) {
    state.selectedCard = null;
  }
}

function parseLayout(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/// Holder et kort inden for skærmen, så intet kan trækkes ud af kanvas.
function clampCard(card) {
  const w = Math.min(100, Math.max(LAYOUT_MIN_W, num(card.w, 25)));
  const h = Math.min(100, Math.max(LAYOUT_MIN_H, num(card.h, 30)));
  return {
    ...card,
    w,
    h,
    x: Math.min(100 - w, Math.max(0, num(card.x, 0))),
    y: Math.min(100 - h, Math.max(0, num(card.y, 0))),
    align: ["left", "center", "right"].includes(card.align) ? card.align : "left",
    valign: ["top", "center", "bottom"].includes(card.valign) ? card.valign : "top",
    hidden: !!card.hidden,
  };
}

function renderLayoutEditor() {
  const mode = state.layoutMode === "manual" ? "manual" : "auto";
  const radio = $(`input[name="layout-mode"][value="${mode}"]`);
  if (radio) radio.checked = true;
  $("#layout-columns").value = state.todayColumns || "4";
  $("#layout-css").value = state.customCss || "";

  const canvas = $("#layout-canvas");
  canvas.style.setProperty("--fd-cols", String(Number(state.todayColumns) || 4));
  canvas.innerHTML = layoutState().map((card) => `
    <div class="layout-window${card.id === state.selectedCard ? " selected" : ""}${card.hidden ? " is-hidden" : ""}"
         data-layout-card="${escapeHtml(card.id)}" style="left:${card.x}%;top:${card.y}%;width:${card.w}%;height:${card.h}%">
      <span class="layout-window-name">${escapeHtml(card.name)}</span>
      <span class="layout-window-size">${Math.round(card.w)}×${Math.round(card.h)}</span>
      <span class="layout-window-handle" data-layout-resize aria-hidden="true"></span>
    </div>`).join("");
  renderLayoutToolbar();
}

function renderLayoutToolbar() {
  const card = layoutState().find((item) => item.id === state.selectedCard);
  $("#layout-selected-name").textContent = card ? card.name : "Ingen kort valgt";
  $("#layout-selected-hint").textContent = card
    ? `${card.hint} · ${Math.round(card.x)}, ${Math.round(card.y)} · ${Math.round(card.w)} bred × ${Math.round(card.h)} høj`
    : "Klik på et kort ovenfor.";
  $("#layout-align").value = card?.align || "left";
  $("#layout-valign").value = card?.valign || "top";
  $("#layout-hidden").checked = !!card?.hidden;
  ["#layout-align", "#layout-valign", "#layout-hidden", "#layout-fit"].forEach((sel) => {
    $(sel).disabled = !card;
  });
}

/// Sætter layoutet på den rigtige I dag-side. Manuelt betyder, at kortene
/// placeres frit i procent, præcis som de står i miniature-editoren.
function applyTodayLayout() {
  const view = $("#view-today");
  if (!view) return;
  const manual = state.layoutMode === "manual";
  view.dataset.layoutMode = manual ? "manual" : "auto";

  layoutState().forEach((card) => {
    const el = view.querySelector(`[data-card="${card.id}"]`);
    if (!el) return;
    el.classList.toggle("is-hidden", !!card.hidden);
    el.style.textAlign = card.align || "left";
    el.style.justifyContent = card.valign === "center" ? "center" : card.valign === "bottom" ? "flex-end" : "flex-start";
    if (!manual) {
      el.style.left = el.style.top = el.style.width = el.style.height = "";
      return;
    }
    el.style.left = `${card.x}%`;
    el.style.top = `${card.y}%`;
    el.style.width = `${card.w}%`;
    el.style.height = `${card.h}%`;
  });
  applyCustomCss(state.customCss || "");
}

/// Egen CSS skal kun kunne ramme I dag-siden, så den ikke ødelægger resten.
function applyCustomCss(css) {
  let tag = $("#fd-custom-css");
  if (!tag) {
    tag = document.createElement("style");
    tag.id = "fd-custom-css";
    document.head.appendChild(tag);
  }
  tag.textContent = css || "";
}

/// Binder knapper, felter og træk-og-størrelse i miniature-editoren.
function bindLayoutEditor() {
  const canvas = $("#layout-canvas");

  // Pointer-events dækker både mus og touch, så det virker på en tablet.
  let drag = null;
  canvas.addEventListener("pointerdown", (event) => {
    const windowEl = event.target.closest("[data-layout-card]");
    if (!windowEl) return;
    const card = layoutState().find((item) => item.id === windowEl.dataset.layoutCard);
    if (!card) return;
    state.selectedCard = card.id;
    drag = {
      card,
      resizing: !!event.target.closest("[data-layout-resize]"),
      startX: event.clientX,
      startY: event.clientY,
      origin: { x: card.x, y: card.y, w: card.w, h: card.h },
      moved: false,
    };
    windowEl.setPointerCapture(event.pointerId);
    windowEl.classList.add("dragging");
    renderLayoutToolbar();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const box = canvas.getBoundingClientRect();
    // Bevægelsen omregnes til procent, så det følger med uanset hvor stor
    // miniature-editoren er tegnet.
    const dx = ((event.clientX - drag.startX) / box.width) * 100;
    const dy = ((event.clientY - drag.startY) / box.height) * 100;
    const o = drag.origin;
    if (drag.resizing) {
      drag.card.w = o.w + dx;
      drag.card.h = o.h + dy;
    } else {
      drag.card.x = o.x + dx;
      drag.card.y = o.y + dy;
    }
    const snapped = clampCard(drag.card);
    Object.assign(drag.card, snapped);
    drag.moved = true;
    state.layoutDirty = true;
    // Under trækket opdateres kun den rørte vindue, så DOM'et ikke genopbygges.
    const el = canvas.querySelector(`[data-layout-card="${card.id}"]`);
    if (el) {
      el.style.left = `${drag.card.x}%`;
      el.style.top = `${drag.card.y}%`;
      el.style.width = `${drag.card.w}%`;
      el.style.height = `${drag.card.h}%`;
      el.querySelector(".layout-window-size").textContent = `${Math.round(drag.card.w)}×${Math.round(drag.card.h)}`;
    }
    applyTodayLayout();
    renderLayoutToolbar();
  });

  const endDrag = (event) => {
    if (!drag) return;
    const card = drag.card;
    canvas.querySelector(`[data-layout-card="${card?.id}"]`)?.classList.remove("dragging");
    // Kun et faktisk ryk tæller som en ændring, så et klik alene ikke
    // blokerer den automatiske genindlæsning.
    const moved = drag.moved;
    drag = null;
    if (event && moved) state.layoutDirty = true;
    renderLayoutEditor();
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  $("#layout-align").addEventListener("change", (event) => {
    const card = layoutState().find((item) => item.id === state.selectedCard);
    if (!card) return;
    card.align = event.target.value;
    state.layoutDirty = true;
    applyTodayLayout();
    renderLayoutEditor();
  });
  $("#layout-valign").addEventListener("change", (event) => {
    const card = layoutState().find((item) => item.id === state.selectedCard);
    if (!card) return;
    card.valign = event.target.value;
    state.layoutDirty = true;
    applyTodayLayout();
    renderLayoutEditor();
  });
  $("#layout-hidden").addEventListener("change", (event) => {
    const card = layoutState().find((item) => item.id === state.selectedCard);
    if (!card) return;
    card.hidden = event.target.checked;
    state.layoutDirty = true;
    applyTodayLayout();
    renderLayoutEditor();
  });

  // "Tilpas til indhold" giver et kort en højde, der passer til dets indhold,
  // så et kort med to linjer ikke får samme højde som et fuldt panel.
  $("#layout-fit").addEventListener("click", () => {
    const card = layoutState().find((item) => item.id === state.selectedCard);
    if (!card) return;
    const presets = { hero: 30, "stat-events": 18, "stat-birthday": 18, checklist: 26 };
    card.h = presets[card.id] || 22;
    state.layoutDirty = true;
    applyTodayLayout();
    renderLayoutEditor();
  });

  $$('input[name="layout-mode"]').forEach((radio) => radio.addEventListener("change", (event) => {
    if (!event.target.checked) return;
    state.layoutMode = event.target.value;
    state.layoutDirty = true;
    applyTodayLayout();
  }));

  $("#layout-columns").addEventListener("input", (event) => {
    const value = Math.max(1, Math.min(8, Number(event.target.value) || 4));
    state.todayColumns = String(value);
    state.layoutDirty = true;
    applyTodayLayout();
    if (state.activeView === "layout") $("#layout-canvas").style.setProperty("--fd-cols", value);
  });

  $("#layout-save").addEventListener("click", async () => {
    const css = $("#layout-css").value;
    state.customCss = css;
    state.layoutDirty = true;
    applyTodayLayout();
    await api("/api/settings", {
      method: "PATCH",
      body: {
        today_layout_mode: state.layoutMode,
        today_layout: JSON.stringify(layoutState().map(({ id, x, y, w, h, align, valign, hidden }) => ({ id, x, y, w, h, align, valign, hidden }))),
        today_columns: Math.max(1, Math.min(8, Number(state.todayColumns) || 4)),
        today_custom_css: css,
      },
    });
    state.layoutDirty = false;
    showToast("Layout gemt");
  });

  $("#layout-reset").addEventListener("click", async () => {
    state.layout = defaultLayout();
    state.layoutMode = "auto";
    state.todayColumns = "4";
    state.customCss = "";
    state.selectedCard = null;
    state.layoutDirty = false;
    applyTodayLayout();
    renderLayoutEditor();
    await api("/api/settings", {
      method: "PATCH",
      body: {
        today_layout_mode: "auto",
        today_layout: JSON.stringify(layoutState()),
        today_columns: 4,
        today_custom_css: "",
      },
    });
    showToast("Layout nulstillet til standard");
  });

  $("#layout-css-apply").addEventListener("click", () => {
    state.customCss = $("#layout-css").value;
    state.layoutDirty = true;
    applyCustomCss(state.customCss);
    showToast("CSS anvendt");
  });
  $("#layout-css-clear").addEventListener("click", () => {
    $("#layout-css").value = "";
    state.customCss = "";
    state.layoutDirty = true;
    applyCustomCss("");
  });
  $("#layout-css").addEventListener("input", (event) => {
    if (!$("#layout-css-live").checked) return;
    state.customCss = event.target.value;
    state.layoutDirty = true;
    applyCustomCss(state.customCss);
  });
}

function renderSettings(summary) {
  const settings = summary.settings || {};
  $("#setting-display-name").value = settings.display_name || "";
  $("#setting-header-title").value = settings.header_title || "";
  $("#setting-greeting").value = settings.greeting || "";
  $("#setting-location").value = settings.location_name || "";
  $("#setting-latitude").value = settings.latitude || "";
  $("#setting-longitude").value = settings.longitude || "";
  $("#setting-theme").value = ["light", "dark"].includes(settings.theme) ? settings.theme : "auto";
  $("#setting-theme-day").value = settings.theme_day_start || "07:00";
  $("#setting-theme-night").value = settings.theme_night_start || "20:00";
  if ($("#setting-forside-layout")) $("#setting-forside-layout").value = forsideLayout(settings);
  if ($("#setting-forside-tab")) $("#setting-forside-tab").value = forsideTab(settings);
  if ($("#setting-season-theme")) $("#setting-season-theme").value = seasonTheme(settings);
  if ($("#setting-weather-icon-set")) {
    const weatherSet = settings.weather_icon_set || "meteocons";
    if (["meteocons", "erikflowers", "weathericons"].includes(weatherSet)) {
      $("#setting-weather-icon-set").value = weatherSet;
    }
  }
  if ($("#setting-temperature-unit")) {
    const tempUnit = settings.temperature_unit || "celsius";
    if (["celsius", "fahrenheit"].includes(tempUnit)) {
      $("#setting-temperature-unit").value = tempUnit;
    }
  }
  const target = $("#member-settings-list");
  target.innerHTML = summary.members?.length ? summary.members.map((member) => `<div class="settings-list-item"><div class="member-item"><div class="avatar" style="background:${escapeHtml(member.color || "#5c7cfa")}">${escapeHtml(initials(member.name))}</div><div class="member-copy"><strong>${escapeHtml(member.name)}</strong><span>Familiemedlem</span></div></div><div class="frame-actions"><button class="icon-button" data-edit-member="${member.id}" type="button" aria-label="Rediger">${icon("pencil")}</button><button class="icon-button" data-delete-member="${member.id}" type="button" aria-label="Slet">${icon("trash")}</button></div></div>`).join("") : `<div class="empty-state">Ingen medlemmer endnu.</div>`;
  const sources = summary.sources || [];
  const calendarCount = sources.filter((source) => (source.kind || "calendar") === "calendar").length;
  const schoolCount = sources.filter((source) => source.kind === "school").length;
  $("#settings-status").textContent = `${calendarCount} kalendere · ${schoolCount} skoleskemaer · ${summary.frames?.length || 0} widgets · ${summary.birthdays?.length || 0} fødselsdage · ${state.cameras.length} kameraer`;
  const remindersForm = $("#icloud-reminders-form");
  const remindersSource = settings.reminders_source === "caldav" ? "caldav" : "bridge";
  remindersForm.elements.reminders_source.value = remindersSource;
  remindersForm.elements.reminders_enabled.checked = settings.reminders_enabled === true || settings.reminders_enabled === "true";
  remindersForm.elements.reminders_username.value = settings.reminders_username || "";
  remindersForm.elements.reminders_bridge_url.value = settings.reminders_bridge_url || "";
  remindersForm.elements.reminders_sync_minutes.value = settings.reminders_sync_minutes || "";
  toggleRemindersSourceFields(remindersSource);
  populateReminderListSelect(settings.reminders_list_href, settings.reminders_list_name);
  const remindersBadge = $("#reminders-status");
  const remindersSourceLabel = remindersSource === "bridge" ? "Mac mini" : "iCloud CalDAV";
  remindersBadge.textContent = settings.reminders_configured ? `Aktiv via ${remindersSourceLabel}` : "Ikke konfigureret";
  remindersBadge.classList.toggle("ok", !!settings.reminders_configured);
  remindersBadge.classList.toggle("error", !settings.reminders_configured);
  if (settings.reminders_configured && !settings.reminders_list_href) remindersBadge.textContent = "Manglende liste";
  if (settings.reminders_last_error) {
    const hint = remindersSource === "bridge"
      ? "Kontrollér at FamilyBridge kører på Mac mini'en, at adressen og tokenet er korrekte, og at Påmindelser er godkendt under Systemindstillinger > Anonymitet og sikkerhed > Påmindelser."
      : "Brug et app-specifikt password oprettet på appleid.apple.com (kræver to-faktor-login) og kopiér det præcist, uden mellemrum.";
    $("#reminders-help").innerHTML = `Sidste fejl: <span class="error-text">${escapeHtml(settings.reminders_last_error)}</span><br>${hint}`;
  }
  const aulaForm = $("#aula-settings-form");
  aulaForm.elements.aula_enabled.checked = settings.aula_enabled === true || settings.aula_enabled === "true";
  aulaForm.elements.aula_sync_minutes.value = settings.aula_sync_minutes || "15";
  if (aulaForm.elements.aula_posts_hint_hours) {
    aulaForm.elements.aula_posts_hint_hours.value = settings.aula_posts_hint_hours || "24";
  }
  const aulaBadge = $("#aula-settings-status");
  aulaBadge.textContent = settings.aula_configured ? "Logt ind" : "Ikke logt ind";
  aulaBadge.classList.toggle("ok", !!settings.aula_configured);
  aulaBadge.classList.toggle("error", !settings.aula_configured);
  $("#aula-logout").disabled = !settings.aula_configured;
  $("#aula-settings-help").textContent = settings.aula_last_error
    ? `Sidste fejl: ${settings.aula_last_error}`
    : (settings.aula_last_sync ? `Sidst opdateret ${formatShortDate(settings.aula_last_sync)} ${formatTime(settings.aula_last_sync)}.` : "Endnu ikke hentet fra Aula.");

  const notesForm = $("#icloud-notes-form");  notesForm.elements.notes_imap_enabled.checked = settings.notes_imap_enabled === true || settings.notes_imap_enabled === "true";
  notesForm.elements.notes_imap_username.value = settings.notes_imap_username || "";
  notesForm.elements.notes_imap_host.value = settings.notes_imap_host || "imap.mail.me.com";
  notesForm.elements.notes_imap_note_title.value = settings.notes_imap_note_title || "";
  const notesSource = settings.notes_source === "imap" ? "imap" : "bridge";
  notesForm.elements.notes_source.value = notesSource;
  const notesImapFields = $("#notes-imap-fields");
  if (notesImapFields) notesImapFields.hidden = notesSource !== "imap";
  const notesBadge = $("#notes-status");
  notesBadge.textContent = settings.notes_imap_configured
    ? (settings.reminders_bridge_configured && notesSource === "bridge" ? "Aktiv via Mac mini" : "Aktiv")
    : "Ikke konfigureret";
  notesBadge.classList.toggle("ok", !!settings.notes_imap_configured);
  notesBadge.classList.toggle("error", !settings.notes_imap_configured);
  if (settings.notes_imap_last_error) {
    $("#notes-help").innerHTML = `Sidste fejl: <span class="error-text">${escapeHtml(settings.notes_imap_last_error)}</span>`;
  }
  const reolinkForm = $("#reolink-form");
  reolinkForm.elements.reolink_poll_seconds.value = settings.reolink_poll_seconds || 5;
  reolinkForm.elements.reolink_close_delay.value = settings.reolink_close_delay ?? 0;
  reolinkForm.elements.reolink_live_delay.value = settings.reolink_live_delay ?? 3;
  const sonosForm = $("#sonos-settings-form");
  if (sonosForm) {
    sonosForm.elements.sonos_enabled.checked = settings.sonos_enabled === true || settings.sonos_enabled === "true";
    sonosForm.elements.sonos_poll_seconds.value = settings.sonos_poll_seconds || 5;
  }
  const loggingForm = $("#logging-form");
  if (loggingForm) loggingForm.elements.log_level.value = settings.log_level || "warning";
  renderHaSettings(settings);
}

function parseHaItems(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function haSettingKey(kind) {
  return kind === "switches" ? "homeassistant_switches" : "homeassistant_temperatures";
}

function haPickerList(kind, settings) {
  const selected = parseHaItems(settings?.[haSettingKey(kind)]);
  const discovered = Array.isArray(state.haDiscovery?.[kind]) ? state.haDiscovery[kind] : [];
  const selectedById = new Map(selected.map((item) => [item.entity_id, item]));
  const rows = discovered.map((item) => {
    const saved = selectedById.get(item.entity_id);
    return {
      entity_id: item.entity_id,
      name: item.name || item.entity_id,
      customName: saved?.name || "",
      checked: !!saved,
      meta: kind === "temperatures"
        ? `${item.state ?? "–"}${item.unit || ""}`
        : item.state || "",
    };
  });
  const seen = new Set(discovered.map((item) => item.entity_id));
  selected.forEach((item) => {
    if (seen.has(item.entity_id)) return;
    rows.push({
      entity_id: item.entity_id,
      name: item.name || item.entity_id,
      customName: item.name || "",
      checked: true,
      meta: "Tilføjet manuelt",
    });
  });
  return rows;
}

function renderHaPickers(settings = state.summary?.settings || {}) {
  ["switches", "temperatures"].forEach((kind) => {
    const target = $(kind === "switches" ? "#ha-switches-list" : "#ha-temperatures-list");
    if (!target) return;
    const rows = haPickerList(kind, settings);
    if (!rows.length) {
      target.innerHTML = state.haDiscovery
        ? `<p class="muted small-copy">Ingen ${kind === "switches" ? "knapper eller switches" : "temperatursensorer"} fundet i Home Assistant.</p>`
        : `<p class="muted small-copy">Tryk “Test og find enheder” for at hente listen, eller tilføj et entity-id nedenfor.</p>`;
      return;
    }
    target.innerHTML = rows.map((row, index) => {
      const checkboxId = `ha-${kind}-${index}`;
      return `<div class="ha-picker-row"><input id="${checkboxId}" type="checkbox" data-ha-kind="${kind}" value="${escapeHtml(row.entity_id)}"${row.checked ? " checked" : ""}><label class="ha-picker-copy" for="${checkboxId}"><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.entity_id)}${row.meta ? ` · ${escapeHtml(row.meta)}` : ""}</small></label><input class="ha-picker-name" type="text" data-ha-kind="${kind}" data-ha-name="${escapeHtml(row.entity_id)}" value="${escapeHtml(row.customName)}" placeholder="${escapeHtml(row.name)}" maxlength="60" aria-label="Visningsnavn for ${escapeHtml(row.entity_id)}"></div>`;
    }).join("");
  });
}

function renderHaSettings(settings) {
  const form = $("#ha-settings-form");
  if (!form) return;
  // En baggrundsopdatering må ikke overskrive noget, brugeren er i gang
  // med at indtaste i forbindelsesformularen.
  if (document.activeElement !== form.elements.homeassistant_url) {
    form.elements.homeassistant_url.value = settings.homeassistant_url || "";
  }
  if (document.activeElement !== form.elements.homeassistant_token) {
    form.elements.homeassistant_token.value = "";
  }
  const badge = $("#ha-settings-status");
  badge.textContent = settings.homeassistant_configured ? "Forbundet" : "Ikke forbundet";
  badge.classList.toggle("ok", !!settings.homeassistant_configured);
  badge.classList.toggle("error", !settings.homeassistant_configured);
  const help = $("#ha-settings-help");
  if (help && !state.haDiscovery) {
    help.textContent = settings.homeassistant_configured
      ? "Forbindelsen er gemt. Lad tokenfeltet stå tomt for at beholde det nuværende token."
      : "";
  }
  const pickers = $("#ha-pickers");
  if (pickers) pickers.hidden = false;
  renderHaPickers(settings);
}

async function saveHaSelection(kind, extra = []) {
  const checkboxes = $$(`input[type="checkbox"][data-ha-kind="${kind}"]`);
  const names = new Map(
    $$(`input[data-ha-name][data-ha-kind="${kind}"]`).map((input) => [input.dataset.haName, input.value.trim()]),
  );
  const byId = new Map();
  checkboxes.filter((box) => box.checked).forEach((box) => {
    const entityId = box.value.trim().toLowerCase();
    if (entityId) byId.set(entityId, { entity_id: entityId, name: names.get(entityId) || "" });
  });
  extra.forEach((item) => {
    if (item?.entity_id && !byId.has(item.entity_id)) byId.set(item.entity_id, item);
  });
  await api("/api/settings", { method: "PATCH", body: { [haSettingKey(kind)]: JSON.stringify([...byId.values()]) } });
  await loadSummary(true);
  await loadHaState();
}

function addManualHaEntity(kind) {
  const input = $(kind === "switches" ? "#ha-switch-manual" : "#ha-temperature-manual");
  const entityId = (input?.value || "").trim().toLowerCase();
  const pattern = kind === "switches"
    ? /^(light|switch|input_boolean|fan)\.[a-z][a-z0-9_]*$/
    : /^sensor\.[a-z][a-z0-9_]*$/;
  if (!pattern.test(entityId)) {
    showToast(
      kind === "switches" ? "Angiv en knap, fx light.stue_lys" : "Angiv en sensor, fx sensor.stue_temperatur",
      true,
    );
    return;
  }
  const current = parseHaItems(state.summary?.settings?.[haSettingKey(kind)]);
  if (current.some((item) => item.entity_id === entityId)) {
    showToast("Enheden er allerede valgt");
    input.value = "";
    return;
  }
  input.value = "";
  saveHaSelection(kind, [{ entity_id: entityId, name: "" }]).catch((error) => showToast(error.message, true));
}

async function discoverHaEntities() {
  const button = $("#ha-discover-button");
  if (!button) return;
  button.disabled = true;
  try {
    const form = $("#ha-settings-form");
    const values = {};
    const url = form.elements.homeassistant_url.value.trim();
    const token = form.elements.homeassistant_token.value.trim();
    if (url) values.homeassistant_url = url;
    if (token) values.homeassistant_token = token;
    if (Object.keys(values).length) {
      await api("/api/settings", { method: "PATCH", body: values });
      await loadSummary(true);
    }
    const result = await api("/api/homeassistant/discover");
    state.haDiscovery = result;
    renderHaPickers();
    await loadHaState();
    const help = $("#ha-settings-help");
    if (help) {
      help.textContent = `Fandt ${result.switches.length} knapper og ${result.temperatures.length} temperaturer. Vælg dem ovenfor.`;
    }
    showToast("Home Assistant-enheder hentet");
  } catch (error) {
    const help = $("#ha-settings-help");
    if (help) help.textContent = `Sidste fejl: ${error.message}`;
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function toggleRemindersSourceFields(source) {
  const bridge = $("#reminders-bridge-fields");
  const caldav = $("#reminders-caldav-fields");
  if (bridge) bridge.hidden = source !== "bridge";
  if (caldav) caldav.hidden = source === "bridge";
}

function populateReminderListSelect(href = "", name = "") {
  const select = $("#setting-reminders-list");
  const lists = state.reminderLists || [];
  const options = lists.map((list) => `<option value="${escapeHtml(list.href)}" data-name="${escapeHtml(list.name)}" ${href === list.href ? "selected" : ""}>${escapeHtml(list.name)}</option>`).join("");
  const fallback = !lists.length && href ? `<option value="${escapeHtml(href)}" data-name="${escapeHtml(name)}" selected>${escapeHtml(name || href)}</option>` : "";
  select.innerHTML = `<option value="" data-name="">— Vælg liste —</option>${options}${fallback}`;
}

function openModal(title, body, onSubmit, submitLabel = "Gem") {
  modalRoot.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title"><h2 id="modal-title">${escapeHtml(title)}</h2><form id="modal-form">${body}<div class="modal-actions"><button class="button secondary" data-close-modal type="button">Annullér</button><button class="button primary" type="submit">${escapeHtml(submitLabel)}</button></div></form></div>`;
  modalRoot.hidden = false;
  const form = $("#modal-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("button[type=submit]", form);
    button.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form).entries()));
      closeModal();
    } catch (error) {
      showToast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  $("[data-close-modal]", modalRoot)?.focus();
}

function closeModal() {
  modalRoot.hidden = true;
  modalRoot.innerHTML = "";
}

function field(label, name, value = "", type = "text", extra = "") {
  return `<label for="field-${name}">${escapeHtml(label)}</label><input id="field-${name}" name="${name}" type="${type}" value="${escapeHtml(value)}" ${extra}>`;
}

function openCalendarModal(source = null, kind = "calendar") {
  const selectedKind = source?.kind || kind;
  const isSchool = selectedKind === "school";
  const title = source ? `Rediger ${isSchool ? "skoleskema" : "kalender"}` : isSchool ? "Tilføj skoleskema" : "Tilføj kalender";
  const palette = isSchool ? ["#4fd1a1", "#f5c76b", "#a78bfa", "#f472b6"] : ["#5c7cfa", "#38bdf8", "#a78bfa", "#fb923c"];
  const peerCount = (state.summary?.sources || []).filter((item) => (item.kind || "calendar") === selectedKind).length;
  const defaultColor = palette[peerCount % palette.length];
  const kindControl = source ? `<div><label for="field-source-kind">Visning</label><select id="field-source-kind" name="kind"><option value="calendar" ${isSchool ? "" : "selected"}>Familiekalender</option><option value="school" ${isSchool ? "selected" : ""}>Skoleskema</option></select></div>` : `<input type="hidden" name="kind" value="${selectedKind}"><div class="source-kind-summary"><span>Vises som</span><strong>${isSchool ? "Skoleskema" : "Familiekalender"}</strong></div>`;
  const body = `${field("Navn", "name", source?.name || (isSchool ? "Skole" : "Familiekalender"), "text", "required maxlength=120")}${field("ICS / WebCal URL", "url", source?.url || "", "url", "required maxlength=2000")}<div class="form-row"><div><label for="field-source-type">Format</label><select id="field-source-type" name="source_type"><option value="ics" ${source?.source_type === "webcal" ? "" : "selected"}>ICS</option><option value="webcal" ${source?.source_type === "webcal" ? "selected" : ""}>WebCal</option></select></div>${kindControl}</div><label for="field-color">Farve</label><input id="field-color" name="color" type="color" value="${escapeHtml(source?.color || defaultColor)}"><label class="check-label"><input type="checkbox" name="enabled" ${source?.enabled !== false ? "checked" : ""}> Aktivér abonnementet</label>`;
  openModal(title, body, async (values) => {
    const payload = { name: values.name, url: values.url, source_type: values.source_type, kind: values.kind, color: values.color, enabled: values.enabled === "on" };
    const result = await api(source ? `/api/calendars/${source.id}` : "/api/calendars", { method: source ? "PATCH" : "POST", body: payload });
    if (source) {
      await synchroniseSingle(source.id);
    } else {
      let syncResult;
      try {
        syncResult = await api(`/api/calendars/${result.calendar.id}/sync`, { method: "POST" });
      } catch (error) {
        syncResult = { ok: false, error: error.message };
      }
      showToast(syncResult.ok ? "Abonnementet er tilføjet og synkroniseret" : `Abonnementet er tilføjet, men synkroniseringen fejlede: ${syncResult.error || "ukendt fejl"}`, !syncResult.ok);
      await loadSummary();
    }
  }, source ? "Gem ændringer" : title);
}

function openBirthdayModal(birthday = null) {
  const body = `${field("Navn", "name", birthday?.name || "", "text", "required maxlength=120")}${field("Fødselsdato", "birth_date", birthday?.birth_date || "", "date", "required")}<label for="field-birthday-color">Farve</label><input id="field-birthday-color" name="color" type="color" value="${escapeHtml(birthday?.color || "#f59e0b")}">${field("Noter", "notes", birthday?.notes || "", "text", "maxlength=2000")}`;
  openModal(birthday ? "Rediger fødselsdag" : "Tilføj fødselsdag", body, async (values) => {
    const payload = { name: values.name, birth_date: values.birth_date, color: values.color, notes: values.notes || "" };
    await api(birthday ? `/api/birthdays/${birthday.id}` : "/api/birthdays", { method: birthday ? "PATCH" : "POST", body: payload });
    await loadSummary();
  }, birthday ? "Gem ændringer" : "Tilføj");
}

function openFrameModal(frame = null) {
  const body = `${field("Navn", "name", frame?.name || "", "text", "required maxlength=120")}${field("URL", "url", frame?.url || "", "url", "required maxlength=2000")}${field("Højde", "height", frame?.height || 320, "number", 'min="160" max="1400" step="1" required')}<label for="field-accent">Accentfarve</label><input id="field-accent" name="accent" type="color" value="${escapeHtml(frame?.accent || "#5c7cfa")}">`;
  openModal(frame ? "Rediger widget" : "Tilføj iframe", body, async (values) => {
    const payload = { name: values.name, url: values.url, height: Number(values.height), accent: values.accent, visible: true };
    await api(frame ? `/api/frames/${frame.id}` : "/api/frames", { method: frame ? "PATCH" : "POST", body: payload });
    await loadSummary();
  }, frame ? "Gem ændringer" : "Tilføj widget");
}

function openMemberModal(member = null) {
  const body = `${field("Navn", "name", member?.name || "", "text", "required maxlength=120")}<label for="field-member-color">Farve</label><input id="field-member-color" name="color" type="color" value="${escapeHtml(member?.color || "#5c7cfa")}">${field("Avatar URL (valgfrit)", "avatar_url", member?.avatar_url || "", "url", "maxlength=2000")}`;
  openModal(member ? "Rediger medlem" : "Tilføj medlem", body, async (values) => {
    const payload = { name: values.name, color: values.color, avatar_url: values.avatar_url || null };
    await api(member ? `/api/members/${member.id}` : "/api/members", { method: member ? "PATCH" : "POST", body: payload });
    await loadSummary();
  }, member ? "Gem ændringer" : "Tilføj medlem");
}

function detectLabel(type) {
  const labels = { person: "Person", vehicle: "Køretøj", car: "Bil", pet: "Kæledyr", animal: "Dyr", package: "Pakke" };
  return labels[String(type || "").toLowerCase()] || type || "Aktivitet";
}

function renderCameras() {
  const target = $("#camera-grid");
  if (!state.cameras.length) {
    target.innerHTML = `<div class="empty-state">Ingen kameraer endnu. Tryk på “Tilføj kamera” for at komme i gang.</div>`;
    $("#camera-activity-log").hidden = true;
    return;
  }
  target.innerHTML = state.cameras.map((camera) => `<article class="panel camera-item"><div class="camera-header"><div class="camera-name"><strong>${escapeHtml(camera.name)}</strong><span>${escapeHtml(camera.host)}</span></div><div class="camera-actions">${camera.live_stream_url ? `<button class="icon-button camera-live-btn" data-live-camera="${camera.id}" type="button" aria-label="Vis live-stream" title="Live-stream">${icon("play")}</button>` : ""}<button class="icon-button" data-test-camera="${camera.id}" type="button" aria-label="Test forbindelse" title="Test">${icon("refresh")}</button><button class="icon-button" data-edit-camera="${camera.id}" type="button" aria-label="Rediger kamera" title="Rediger">${icon("pencil")}</button><button class="icon-button" data-delete-camera="${camera.id}" type="button" aria-label="Slet kamera" title="Slet">${icon("trash")}</button></div></div><div class="camera-snapshot" data-camera-snapshot-box>${camera.live_stream_url ? `<span class="camera-live">LIVE</span>` : ""}<img data-cam-img data-cam-id="${camera.id}" src="/api/cameras/${camera.id}/snapshot?t=${Date.now()}" alt="Snapshot fra ${escapeHtml(camera.name)}" loading="lazy"></div></article>`).join("");
  $$("img[data-cam-img]", target).forEach((image) => {
    image.addEventListener("error", () => {
      const box = image.closest("[data-camera-snapshot-box]");
      state.cameraBroken.add(String(image.dataset.camId));
      image.style.display = "none";
      let overlay = box?.querySelector(".camera-overlay");
      if (box && !overlay) {
        overlay = document.createElement("div");
        overlay.className = "camera-overlay";
        overlay.textContent = "Kunne ikke vise billede – tjek forbindelse, og at kameraet er online";
        box.append(overlay);
      }
    });
    image.addEventListener("load", () => state.cameraBroken.delete(String(image.dataset.camId)));
  });
  updateLiveButtons();
}

function updateLiveButtons() {
  $$("button[data-live-camera]").forEach((button) => {
    const id = String(button.dataset.liveCamera);
    button.classList.toggle("active", state.cameraLive.has(id));
    button.innerHTML = state.cameraLive.has(id) ? icon("stop", 14) : icon("play", 14);
    button.setAttribute("aria-label", state.cameraLive.has(id) ? "Stop live-stream" : "Vis live-stream");
    button.title = state.cameraLive.has(id) ? "Stop live-stream" : "Vis live-stream";
  });
}

function toggleCameraLive(cameraId) {
  const id = String(cameraId);
  const image = document.querySelector(`img[data-cam-id="${id}"]`);
  if (!image) return;
  image.style.display = "";
  image.closest("[data-camera-snapshot-box]")?.querySelector(".camera-overlay")?.remove();
  state.cameraBroken.delete(id);
  if (state.cameraLive.has(id)) {
    state.cameraLive.delete(id);
    image.src = `/api/cameras/${id}/snapshot?t=${Date.now()}`;
  } else {
    state.cameraLive.add(id);
    image.src = `/api/cameras/${id}/stream?max_seconds=300&t=${Date.now()}`;
  }
  updateLiveButtons();
}

function refreshCameraSnapshots() {
  $$("#camera-grid img[data-cam-img]").forEach((image) => {
    const id = String(image.dataset.camId);
    if (state.cameraBroken.has(id)) return;
    if (state.cameraLive.has(id)) return;
    image.src = `/api/cameras/${id}/snapshot?t=${Date.now()}`;
  });
}

function renderActivity(activity) {
  const recent = activity.recent || [];
  const panel = $("#camera-activity-log");
  const list = $("#camera-activity-list");
  if (!recent.length) { panel.hidden = true; return; }
  panel.hidden = false;
  const activeIds = new Set((activity.active || []).map((camera) => String(camera.id)));
  list.innerHTML = recent.map((entry) => {
    const ongoing = !entry.ended_at;
    const when = ongoing ? `Startet ${formatTime(entry.started_at)}` : `${formatTime(entry.started_at)} – ${formatTime(entry.ended_at)}`;
    return `<div class="activity-item${activeIds.has(String(entry.camera_id)) ? " active" : ""}"><span>${escapeHtml(entry.camera_name || "Kamera")}</span><span class="activity-type">${escapeHtml(detectLabel(entry.detection_type))}</span><span class="activity-time">${escapeHtml(when)}</span></div>`;
  }).join("");
}

function stopDetectTimers() {
  if (state.detectCloseTimer) window.clearTimeout(state.detectCloseTimer);
  if (state.detectLiveTimer) window.clearTimeout(state.detectLiveTimer);
  state.detectCloseTimer = null;
  state.detectLiveTimer = null;
}

// Rydder også billederne, så en igangværende ffmpeg-transkoding dør med
// poppen i stedet for at fortsætte i baggrunden til max_seconds er ovløbet.
function closeDetectPopup() {
  const popup = $("#detect-popup");
  popup.hidden = true;
  popup.innerHTML = "";
  state.detectKey = null;
}

// Manuel lukning må ikke følges af en genåbning i det næste poll, mens
// hændelsen stadig kører. Vi husker nøglen og ser bort fra netop den
// hændelse, indtil den er ovre eller en ny tager over.
function dismissDetectPopup() {
  state.detectDismissedKey = state.detectKey;
  stopDetectTimers();
  closeDetectPopup();
}

function bindDetectImage(image) {
  image.addEventListener("error", () => {
    const box = image.closest(".detect-shot");
    if (!box) return;
    if (image.dataset.detectFallback !== "1" && image.src.includes("/stream")) {
      image.dataset.detectFallback = "1";
      box.querySelector("[data-detect-live]")?.setAttribute("hidden", "");
      image.src = `/api/cameras/${image.dataset.detectCam}/snapshot?t=${Date.now()}`;
      return;
    }
    image.style.display = "none";
    if (!box.querySelector(".camera-overlay")) {
      const overlay = document.createElement("div");
      overlay.className = "camera-overlay";
      overlay.textContent = "Kunne ikke vise billede – tjek at kameraet er online";
      box.append(overlay);
    }
  });
  image.addEventListener("load", () => {
    image.style.display = "";
    image.closest(".detect-shot")?.querySelector(".camera-overlay")?.remove();
  });
}

function startLiveInPopup(key) {
  // Kun hvis det stadig er den samme hændelse. Ellers ville vi starte
  // en stream i en popup, der allerede er lukket.
  if (state.detectKey !== key) return;
  document.querySelectorAll("#detect-popup img[data-detect-cam]").forEach((img) => {
    const id = img.dataset.detectCam;
    const configured = state.cameras.find((item) => String(item.id) === String(id));
    if (!configured || !(configured.live_stream_url || "").trim()) return;
    img.src = `/api/cameras/${id}/stream?max_seconds=300&t=${Date.now()}`;
    img.closest(".detect-card")?.querySelector("[data-detect-live]")?.removeAttribute("hidden");
  });
}

function handleDetections(activity) {
  const popup = $("#detect-popup");
  // Kun kameraer med popup slået til. Aktivitetsloggen viser gerne alle,
  // men en popup fra gaden eller soveværelset hører ikke hjem midt i en
  // kveld. Serveren sender flaget med, så slipper vi et ekstra opslag.
  const active = (activity.active || []).filter((kamera) => kamera.popup_enabled !== false);
  if (!active.length) {
    state.detectDismissedKey = null;
    stopDetectTimers();
    closeDetectPopup();
    return;
  }

  // `since` er det første tidspunkt hændelsen blev set, så nøglen er
  // stabil gennem hele hændelsen. Det er grunden til, at poppen ikke
  // længere bygges om hvert femte sekund, hvilket dræbte live-streamen.
  const key = active.map((camera) => `${camera.id}:${camera.since}`).join("|");
  if (state.detectDismissedKey) {
    if (state.detectDismissedKey === key) return;
    state.detectDismissedKey = null;
  }
  const closeDelay = Math.max(0, Number(activity.close_delay || 0));
  const isNew = state.detectKey !== key;
  if (isNew) {
    stopDetectTimers();
    state.detectKey = key;
    const cards = active.map((camera) => {
      const types = (camera.types || []).map((item) => detectLabel(item.label || item.type)).join(" og ") || "Aktivitet";
      const configured = state.cameras.find((item) => String(item.id) === String(camera.id));
      const canStream = Boolean((configured?.live_stream_url || "").trim());
      // Start med et stillbillede. Det er billigt og kommer med det samme,
      // så man ved med det samme at der er noget ved døren. Den tunge
      // RTSP-stream tænder først efter live_delay sekunder.
      const src = `/api/cameras/${camera.id}/snapshot?t=${Date.now()}`;
      const foot = closeDelay > 0
        ? `<span>Lukker automatisk om ${closeDelay}&nbsp;s</span>`
        : `<span>Står åben, til du lukker den</span>`;
      return `<div class="detect-card"><div class="detect-head"><h2>${escapeHtml(camera.name)}</h2><span class="detect-types">${escapeHtml(types)}</span></div><div class="detect-shot">${canStream ? `<span class="camera-live detect-live" data-detect-live hidden>LIVE</span>` : ""}<img data-detect-cam="${escapeHtml(camera.id)}" src="${src}" alt="Kamerabillede"></div><div class="detect-foot"><span>Detekteret ${escapeHtml(formatTime(camera.since))}</span>${foot}</div></div>`;
    }).join("");
    popup.innerHTML = `<div class="detect-cards">${cards}</div><button class="detect-close" data-detect-close type="button" aria-label="Luk">✕</button>`;
    popup.querySelectorAll("img[data-detect-cam]").forEach(bindDetectImage);

    const liveDelay = Math.max(0, Number(activity.live_delay ?? 0) || 0);
    if (liveDelay > 0) {
      state.detectLiveTimer = window.setTimeout(() => startLiveInPopup(key), liveDelay * 1000);
    } else {
      startLiveInPopup(key);
    }

    // Sættes én gang pr. hændelse. Før blev den nulstillet ved hvert
    // poll, så poppen aldrig nåede at lukke sig selv.
    if (closeDelay > 0) {
      state.detectCloseTimer = window.setTimeout(() => {
        if (state.detectKey !== key) return;
        dismissDetectPopup();
      }, closeDelay * 1000);
    }
  }
  popup.hidden = false;
}

// Ét fejlslag må ikke dræbe overvågningen for alt. Kiosken kan stå
// dagevis, så en udløbet session eller et kort netværkshul ville ellers
// efterlade poppen død uden at nogen mærkede det. Vi prøver igen i stedet.
function scheduleCameraRetry() {
  if (state.cameraRetryTimer || appShell.hidden) return;
  state.cameraRetryTimer = window.setTimeout(() => {
    state.cameraRetryTimer = null;
    loadCameras();
  }, 5000);
}

async function pollCameras() {
  try {
    const activity = await api("/api/cameras/activity");
    renderActivity(activity);
    handleDetections(activity);
    const interval = Math.max(2, Number(activity.poll_seconds) || 5);
    if (state.cameraTimer) window.clearInterval(state.cameraTimer);
    state.cameraTimer = window.setInterval(() => { refreshCameraSnapshots(); pollCameras(); }, interval * 1000);
  } catch (error) {
    if (state.cameraTimer) window.clearInterval(state.cameraTimer);
    state.cameraTimer = null;
    scheduleCameraRetry();
  }
}

async function loadCameras(silent = true) {
  try {
    const result = await api("/api/cameras");
    state.cameras = result.cameras || [];
    renderCameras();
  } catch (error) {
    if (!silent) showToast(error.message, true);
    scheduleCameraRetry();
  } finally {
    // Overvågningen må ikke dø, fordi kameralisten ikke kunne hentes.
    // Poppen skal nok kunne åbnes, selv om LIVE-mærket mangler.
    if (!appShell.hidden && !state.cameraTimer) pollCameras();
  }
}

async function deleteCamera(cameraId) {
  if (!window.confirm("Vil du slette dette kamera?")) return;
  try {
    await api(`/api/cameras/${cameraId}`, { method: "DELETE" });
    state.cameraBroken.delete(String(cameraId));
    await loadCameras();
    showToast("Kameraet er slettet");
  } catch (error) {
    showToast(error.message, true);
  }
}

function splitCameraHost(url) {
  try {
    const parsed = new URL(url);
    const scheme = parsed.protocol.replace(":", "") || "http";
    const port = parsed.port ? Number(parsed.port) : (scheme === "https" ? 443 : 80);
    return { scheme, host: parsed.hostname, port };
  } catch {
    return { scheme: "http", host: url || "", port: 80 };
  }
}

function openCameraModal(camera = null) {
  const title = camera ? "Rediger kamera" : "Tilføj kamera";
  const pieces = splitCameraHost(camera?.host);
  const protocol = `<label for="field-scheme">Protokol</label><select id="field-scheme" name="scheme"><option value="http" ${pieces.scheme !== "https" ? "selected" : ""}>HTTP</option><option value="https" ${pieces.scheme === "https" ? "selected" : ""}>HTTPS</option></select>`;
  // Feltet er tomt med vilje, så den gemte kode ikke står i markup.
  // Pladsholderen fortæller derfor hvilken tilstand kameraet er i, så
  // man kan se om koden overhovedet er gemt.
  const gemtPassword = Boolean(camera && state.cameras.find((item) => item.id === camera.id)?.has_password);
  const passwordExtra = camera
    ? ` placeholder="${gemtPassword ? "Gemt – skriv kun for at ændre" : "Ingen gemt – påkrævet til alarm"}"`
    : "";
  const body = `${field("Navn", "name", camera?.name || "", "text", "required maxlength=120")}${field("IP-adresse eller hostnavn", "host", pieces.host, "text", "required maxlength=250 placeholder='192.168.1.219'")}<div class="form-row"><div>${protocol}</div><div><label for="field-port">Web-port</label><input id="field-port" name="port" type="number" value="${escapeHtml(pieces.port)}" min="1" max="65535" step="1" required></div></div><p class="muted small-copy">Web-porten bruges til kameraets API (snapshots + AI-tilstand). Reolink-standarder: HTTP 80, HTTPS 443 – nyere NVR'er accepterer ofte kun HTTPS. Prøv HTTP 80 først, derefter 443. Kanal 0 er den første stream.</p>${field("Brugernavn", "username", camera?.username || "", "text", "maxlength=320")}${field("Password", "password", "", "password", `maxlength=200${passwordExtra}`)}${field("Kanal (0–31)", "channel", camera?.channel ?? 0, "number", "min=0 max=31 step=1")}${field("Live-stream URL (RTSP)", "live_stream_url", camera?.live_stream_url || "", "text", "maxlength=2000 placeholder='rtsp://brugernavn:kode@192.168.1.174:554/h264Preview_01_main'")}<p class="muted small-copy">Live-streamen bruges til video i aktivitets-popuppen og i play-knappen på kameraet. Dashboardet konverterer RTSP automatisk via ffmpeg, så det kan vises i browseren. Brug kameraets RTSP-adresse, fx <code>rtsp://brugernavn:kode@IP:554/h264Preview_01_main</code> (mainstream) eller <code>…/h264Preview_01_sub</code> (let sub-stream). Lad feltet stå tomt, hvis du ikke vil streame.</p><div class="form-row"><label class="check-label"><input type="checkbox" name="person_enabled" ${camera?.person_enabled !== false ? "checked" : ""}> Person-alarm</label><label class="check-label"><input type="checkbox" name="vehicle_enabled" ${camera?.vehicle_enabled !== false ? "checked" : ""}> Køretøj-alarm</label><label class="check-label"><input type="checkbox" name="snapshots_enabled" ${camera?.snapshots_enabled !== false ? "checked" : ""}> Snapshots</label><label class="check-label"><input type="checkbox" name="popup_enabled" ${camera?.popup_enabled !== false ? "checked" : ""}> Vis popup ved aktivitet</label></div><p class="muted small-copy">Popup er kun til for de kameraer, der skal springe frem paa skaermen, typisk indkørslen. Slaar du den fra, logger kameraet stadig aktivitet, men der dukker ingen popup op.</p>`;
  openModal(title, body, async (values) => {
    const payload = {
      name: values.name,
      host: `${values.scheme}://${values.host.trim()}:${Number(values.port) || (values.scheme === "https" ? 443 : 80)}`,
      username: (values.username || "").trim(),
      password: values.password || "",
      channel: Number(values.channel || 0),
      live_stream_url: (values.live_stream_url || "").trim(),
      person_enabled: values.person_enabled === "on",
      vehicle_enabled: values.vehicle_enabled === "on",
      snapshots_enabled: values.snapshots_enabled === "on",
      popup_enabled: values.popup_enabled === "on",
    };
    await api(camera ? `/api/cameras/${camera.id}` : "/api/cameras", { method: camera ? "PATCH" : "POST", body: payload });
    showToast(camera ? "Kameraet er opdateret" : "Kameraet er tilføjet");
    await loadCameras();
  }, title);
}

async function testCamera(cameraId) {
  if (!state.summary) return;
  try {
    const result = await api(`/api/cameras/${cameraId}/test`, { method: "POST" });
    const lines = result.message ? String(result.message).split("|").filter(Boolean) : [];
    showToast(result.ok ? (lines[0] || "Kameraet svarer") : (result.message || "Test fejlede"), !result.ok);
  } catch (error) {
    showToast(error.message, true);
  }
}

/* ------------------------------------------------------------------ Sonos */

function sonosStateLabel(value) {
  const labels = {
    PLAYING: "Afspiller",
    PAUSED_PLAYBACK: "Pause",
    STOPPED: "Stoppet",
    TRANSITIONING: "Skifter",
  };
  return labels[value] || (value ? String(value) : "Ukendt");
}

function sonosNameForHost(host) {
  return (state.sonos?.speakers || []).find((speaker) => speaker.host === host)?.name || host || "";
}

function renderSonosStatus() {
  const target = $("#sonos-status");
  if (!target || !state.sonos) return;
  const sonos = state.sonos;
  const online = (sonos.speakers || []).filter((speaker) => speaker.online === true).length;
  const total = (sonos.speakers || []).length;
  const label = !sonos.enabled
    ? "Slået fra i indstillingerne"
    : total
      ? `${online}/${total} højtalere online`
      : "Ingen højtalere tilføjet";
  const detail = sonos.last_error
    || (!sonos.discovery_available ? "Automatisk opdagelse kræver host-netværk – tilføj IP-adresser manuelt." : "")
    || (sonos.last_sync ? `Sidst opdateret ${formatTime(sonos.last_sync)}` : "Endnu ikke opdateret");
  target.innerHTML = `<span class="status-badge ${sonos.enabled && online ? "ok" : "error"}">${escapeHtml(label)}</span><span class="muted small-copy">${escapeHtml(detail)}</span>`;
}

function renderSonosSpeakers() {
  const target = $("#sonos-grid");
  if (!target || !state.sonos) return;
  const speakers = state.sonos.speakers || [];
  if (!speakers.length) {
    target.innerHTML = `<div class="empty-state sonos-empty">Ingen højtalere endnu. Tilføj en IP-adresse, eller prøv “Find højtalere”.</div>`;
    return;
  }
  const quick = state.sonos.quick_favorites || [];
  target.innerHTML = speakers.map((speaker) => {
    const track = speaker.track || {};
    const memberNames = [...new Set((speaker.members || []).map(sonosNameForHost))].filter(Boolean);
    const groupText = speaker.coordinator_name
      ? `${speaker.coordinator_name}${memberNames.length > 1 ? ` · ${memberNames.length} rum` : ""}`
      : "Ingen gruppe";
    const joinOptions = speakers
      .filter((item) => item.id !== speaker.id)
      .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`)
      .join("");
    const favoriteOptions = quick
      .map((fav) => `<option value="${escapeHtml(fav.id)}">${escapeHtml(fav.title)}</option>`)
      .join("");
    const volume = Number(speaker.volume) || 0;
    return `<article class="panel sonos-card ${speaker.online ? "" : "is-offline"}" data-speaker-id="${escapeHtml(speaker.id)}">
      <header class="sonos-header">
        <div class="sonos-name"><strong>${escapeHtml(speaker.name)}</strong><span>${escapeHtml(speaker.host)} · ${escapeHtml(speaker.online ? sonosStateLabel(speaker.state) : (speaker.error || "Offline"))}</span></div>
        <div class="sonos-actions">
          <button class="icon-button" data-sonos-test type="button" title="Test forbindelse" aria-label="Test forbindelse">${icon("check")}</button>
          <button class="icon-button" data-sonos-edit type="button" title="Rediger" aria-label="Rediger">${icon("pencil")}</button>
          <button class="icon-button" data-sonos-delete type="button" title="Slet" aria-label="Slet">${icon("trash")}</button>
        </div>
      </header>
      <div class="sonos-now">
        ${track.art ? `<img class="sonos-art" src="${escapeHtml(track.art)}" alt="">` : `<span class="sonos-art sonos-art--empty">♪</span>`}
        <div class="sonos-track">
          <strong>${escapeHtml(track.title || (speaker.online ? "Intet afspilles" : "—"))}</strong>
          <span>${escapeHtml([track.artist, track.album].filter(Boolean).join(" · "))}</span>
          <span class="sonos-source">${escapeHtml(speaker.source || sonosStateLabel(speaker.state))}</span>
        </div>
      </div>
      <div class="sonos-transport">
        <button class="sonos-control" data-sonos-action="previous" type="button" aria-label="Forrige">${icon("previous")}</button>
        <button class="sonos-control primary-control" data-sonos-action="play" type="button" aria-label="Afspil">${icon("play")}</button>
        <button class="sonos-control" data-sonos-action="pause" type="button" aria-label="Pause">${icon("pause")}</button>
        <button class="sonos-control" data-sonos-action="stop" type="button" aria-label="Stop">${icon("stop")}</button>
        <button class="sonos-control" data-sonos-action="next" type="button" aria-label="Næste">${icon("next")}</button>
      </div>
      <div class="sonos-volume">
        <button class="sonos-control" data-sonos-action="mute" type="button" aria-label="Lyd fra eller ti">${speaker.mute ? icon("volumeOff") : icon("volumeOn")}</button>
        <input type="range" min="0" max="100" step="1" value="${volume}" data-sonos-volume aria-label="Lydstyrke">
        <span class="sonos-volume-value">${volume}%</span>
      </div>
      <div class="sonos-group-row">
        <span class="sonos-group-label">Gruppe: <b>${escapeHtml(groupText)}</b></span>
        <select data-sonos-join aria-label="Slut dig til højtaler"><option value="">Vælg højtaler…</option>${joinOptions}</select>
        <button class="button secondary" data-sonos-action="join" type="button">Join</button>
        <button class="button secondary" data-sonos-action="unjoin" type="button">Forlad</button>
        <button class="button secondary" data-sonos-action="party" type="button">Party</button>
      </div>
      <div class="sonos-extra">
        <button class="button secondary" data-sonos-action="line_in" type="button">Line-in</button>
        <select data-sonos-favorite aria-label="Vælg favorit"><option value="">Vælg favorit…</option>${favoriteOptions}</select>
        <button class="button secondary" data-sonos-action="play_favorite" type="button">Afspil favorit</button>
      </div>
    </article>`;
  }).join("");
}

function renderSonosFavorites() {
  const select = $("#sonos-target-select");
  if (select && state.sonos) {
    const speakers = state.sonos.speakers || [];
    const previous = select.value;
    select.innerHTML = speakers
      .map((speaker) => `<option value="${escapeHtml(speaker.id)}">${escapeHtml(speaker.name)}</option>`)
      .join("");
    if (previous && speakers.some((speaker) => speaker.id === previous)) select.value = previous;
  }
  const quickTarget = $("#sonos-quick-favorites");
  if (quickTarget) {
    const quick = state.sonos?.quick_favorites || [];
    quickTarget.innerHTML = quick.length
      ? quick.map((fav) => `<button class="sonos-chip" data-sonos-play-favorite="${escapeHtml(fav.id)}" type="button">${icon("play", 13)} ${escapeHtml(fav.title)}</button>`).join("")
      : `<span class="muted small-copy">Ingen hurtige favoritter endnu. Klik stjernen på en favorit nedenfor.</span>`;
  }
  const listTarget = $("#sonos-favorites");
  if (!listTarget) return;
  const favorites = state.sonos?.favorites || [];
  if (!favorites.length) {
    listTarget.innerHTML = `<div class="empty-state">Ingen favoritter fundet. Tjek at en højtaler er online, og at der findes favoritter i Sonos-appen.</div>`;
    return;
  }
  listTarget.innerHTML = favorites.map((fav) => `<div class="sonos-favorite ${fav.quick ? "is-quick" : ""}">
    <button class="sonos-favorite-play" data-sonos-play-favorite="${escapeHtml(fav.id)}" type="button" title="Afspil" aria-label="Afspil ${escapeHtml(fav.title)}">${icon("play", 14)}</button>
    <div class="sonos-favorite-copy"><strong>${escapeHtml(fav.title)}</strong><span>${escapeHtml(fav.uri)}</span></div>
    <button class="sonos-star ${fav.quick ? "active" : ""}" data-sonos-toggle-favorite="${escapeHtml(fav.id)}" type="button" title="${fav.quick ? "Fjern fra hurtige" : "Føj til hurtige"}">${icon("star", 17)}</button>
  </div>`).join("");
}

function renderSonosGroups() {
  const target = $("#sonos-groups");
  if (!target || !state.sonos) return;
  const speakers = state.sonos.speakers || [];
  const groups = new Map();
  speakers.forEach((speaker) => {
    const id = speaker.coordinator || speaker.host;
    if (!groups.has(id)) {
      // Grupplydstyrke skal sendes til en højtaler vi kender id'et på,
      // ikke til IP-adressen – ellers afvises kommandoen af backend.
      const coordinatorSpeaker = speakers.find((item) => item.host === id) || speaker;
      groups.set(id, { id, speakerId: coordinatorSpeaker.id, coordinator: speaker.coordinator_name || speaker.name, members: [], online: false, volume: 0 });
    }
    const group = groups.get(id);
    group.online = group.online || speaker.online === true;
    if (speaker.host === id) group.volume = Number(speaker.volume) || 0;
    [...new Set((speaker.members || []).map(sonosNameForHost))].filter(Boolean).forEach((name) => {
      if (!group.members.includes(name)) group.members.push(name);
    });
  });
  const list = [...groups.values()];
  target.innerHTML = list.length
    ? list.map((group) => `<div class="sonos-group ${group.online ? "" : "is-offline"}">
        <div class="sonos-group-copy"><strong>${escapeHtml(group.coordinator)}</strong><span>${escapeHtml(group.members.join(", ") || "Kun denne højtaler")}</span></div>
        <div class="sonos-group-volume"><input type="range" min="0" max="100" step="1" value="${group.volume}" data-sonos-group-volume="${escapeHtml(group.speakerId)}" aria-label="Grupplydstyrke"><span>${group.volume}%</span></div>
        <span class="status-badge ${group.online ? "ok" : "error"}">${group.online ? "Aktiv" : "Offline"}</span>
      </div>`).join("")
    : `<div class="empty-state">Ingen højtalere endnu.</div>`;
}

function renderSonosScenes() {
  const target = $("#sonos-scenes");
  if (!target || !state.sonos) return;
  const scenes = state.sonos.scenes || [];
  target.innerHTML = scenes.length
    ? scenes.map((scene) => `<div class="sonos-scene">
        <button class="sonos-scene-play" data-sonos-apply-scene="${escapeHtml(scene.id)}" type="button">${icon("play", 14)} ${escapeHtml(scene.name)}</button>
        <button class="icon-button" data-sonos-delete-scene="${escapeHtml(scene.id)}" type="button" aria-label="Slet scene">${icon("trash")}</button>
      </div>`).join("")
    : `<span class="muted small-copy">Ingen scener endnu. Tryk “Gem scene fra nu” for at gemme lydstyrker og grupper, som de ser ud lige nu.</span>`;
}

function renderSonos() {
  renderSonosStatus();
  renderSonosSpeakers();
  renderSonosFavorites();
  renderSonosGroups();
  renderSonosScenes();
}

async function loadSonos(silent = false) {
  if (state.sonosBusy) return;
  state.sonosBusy = true;
  try {
    state.sonos = await api("/api/sonos");
    renderSonos();
    // Undgå at hvert manuel kald eller hver kommando efterlader en ekstra
    // timer, så der med tiden kører mange polling-loops oveni hinanden.
    if (state.sonosTimer) {
      window.clearInterval(state.sonosTimer);
      state.sonosTimer = null;
    }
    if (state.activeView === "sonos") {
      const seconds = Math.max(5, Number(state.sonos.poll_seconds) || 5);
      state.sonosTimer = window.setInterval(() => loadSonos(true), seconds * 1000);
    }
  } catch (error) {
    if (!silent) showToast(error.message, true);
  } finally {
    state.sonosBusy = false;
  }
}

async function sonosCommand(speakerId, action, extra = {}) {
  try {
    const result = await api("/api/sonos/command", {
      method: "POST",
      body: { speaker_id: speakerId, action, ...extra },
    });
    if (result.message) showToast(result.message);
    await loadSonos(true);
  } catch (error) {
    showToast(error.message, true);
  }
}

async function testSonosSpeaker(speakerId) {
  try {
    const result = await api(`/api/sonos/speakers/${encodeURIComponent(speakerId)}/test`, { method: "POST" });
    showToast(result.message || (result.ok ? "Højtaleren svarer" : "Test fejlede"), !result.ok);
  } catch (error) {
    showToast(error.message, true);
  }
}

async function deleteSonosSpeaker(speakerId) {
  if (!window.confirm("Vil du fjerne denne Sonos-højtaler?")) return;
  try {
    await api(`/api/sonos/speakers/${encodeURIComponent(speakerId)}`, { method: "DELETE" });
    showToast("Højtaleren er fjernet");
    await loadSonos(true);
  } catch (error) {
    showToast(error.message, true);
  }
}

function openSonosSpeakerModal(speaker = null) {
  const body = `${field("Navn", "name", speaker?.name || "", "text", "maxlength=120 placeholder='Stue'")}${field("IP-adresse", "host", speaker?.host || "", "text", "required maxlength=300 placeholder='192.168.1.42'")}<p class="muted small-copy">Sonos bruger IP-adressen direkte via UPnP på port 1400. Hostnavne og Sonos-cloud kan ikke bruges.</p>`;
  openModal(speaker ? "Rediger højtaler" : "Tilføj højtaler", body, async (values) => {
    const payload = { name: values.name || "", host: (values.host || "").trim() };
    await api(
      speaker ? `/api/sonos/speakers/${encodeURIComponent(speaker.id)}` : "/api/sonos/speakers",
      { method: speaker ? "PATCH" : "POST", body: payload },
    );
    showToast(speaker ? "Højtaleren er opdateret" : "Højtaleren er tilføjet");
    await loadSonos(true);
  }, speaker ? "Gem ændringer" : "Tilføj");
}

function openSonosSceneModal() {
  const speakers = (state.sonos?.speakers || []).filter((speaker) => speaker.online);
  if (!speakers.length) {
    showToast("Ingen højtalere online – kan ikke gemme en scene", true);
    return;
  }
  const favoriteOptions = (state.sonos?.quick_favorites || [])
    .map((fav) => `<option value="${escapeHtml(fav.id)}">${escapeHtml(fav.title)}</option>`)
    .join("");
  const body = `${field("Navn på scenen", "name", "", "text", "required maxlength=120 placeholder='Morgen'")}
    <label for="field-favorite_id">Afspil favorit (valgfrit)</label>
    <select id="field-favorite_id" name="favorite_id"><option value="">Ingen – gem kun lyd og grupper</option>${favoriteOptions}</select>
    <label class="check-label"><input type="checkbox" name="capture" checked> Gem nuværende lydstyrke og grupper</label>
    <p class="muted small-copy">Scenen gemmer lydstyrke, mute og gruppe for hver online højtaler. Vælg en favorit, hvis scenen også skal starte musik.</p>`;
  openModal("Gem Sonos-scene", body, async (values) => {
    const capture = values.capture === "on";
    const targets = capture
      ? speakers.map((speaker) => ({ speaker_id: speaker.id, volume: Number(speaker.volume) || 0, mute: Boolean(speaker.mute) }))
      : [];
    const groups = new Map();
    if (capture) {
      speakers.forEach((speaker) => {
        const id = speaker.coordinator || speaker.host;
        if (!groups.has(id)) groups.set(id, { coordinator_id: id, member_ids: [] });
        speaker.members?.forEach((host) => {
          const member = speakers.find((item) => item.host === host);
          if (member && member.id !== id && !groups.get(id).member_ids.includes(member.id)) {
            groups.get(id).member_ids.push(member.id);
          }
        });
      });
    }
    await api("/api/sonos/scenes", {
      method: "POST",
      body: {
        name: values.name,
        targets,
        groups: [...groups.values()].filter((group) => group.member_ids.length),
        favorite_id: values.favorite_id || "",
      },
    });
    showToast("Scenen er gemt");
    await loadSonos(true);
  }, "Gem scene");
}

async function applySonosScene(sceneId) {
  try {
    const result = await api(`/api/sonos/scenes/${encodeURIComponent(sceneId)}/apply`, { method: "POST" });
    showToast(result.message || "Scenen er aktiveret");
    await loadSonos(true);
  } catch (error) {
    showToast(error.message, true);
  }
}

async function deleteSonosScene(sceneId) {
  if (!window.confirm("Vil du slette denne scene?")) return;
  try {
    await api(`/api/sonos/scenes/${encodeURIComponent(sceneId)}`, { method: "DELETE" });
    showToast("Scenen er slettet");
    await loadSonos(true);
  } catch (error) {
    showToast(error.message, true);
  }
}

async function playSonosFavorite(favoriteId) {
  const speakerId = $("#sonos-target-select")?.value || state.sonos?.speakers?.[0]?.id;
  if (!speakerId) {
    showToast("Tilføj en højtaler først", true);
    return;
  }
  await sonosCommand(speakerId, "play_favorite", { favorite_id: favoriteId });
}

async function toggleSonosFavorite(favoriteId) {
  const favorite = (state.sonos?.favorites || []).find((item) => item.id === favoriteId);
  const method = favorite?.quick ? "DELETE" : "POST";
  try {
    await api(method === "DELETE"
      ? `/api/sonos/favorites/${encodeURIComponent(favoriteId)}`
      : "/api/sonos/favorites", { method, ...(method === "POST" ? { body: { favorite_id: favoriteId } } : {}) });
    await loadSonos(true);
  } catch (error) {
    showToast(error.message, true);
  }
}

function handleSonosFavoriteClick(event) {
  const play = event.target.closest("[data-sonos-play-favorite]");
  if (play) return playSonosFavorite(play.dataset.sonosPlayFavorite);
  const toggle = event.target.closest("[data-sonos-toggle-favorite]");
  if (toggle) return toggleSonosFavorite(toggle.dataset.sonosToggleFavorite);
}

function bindSonosEvents() {
  $("#sonos-refresh")?.addEventListener("click", async () => {
    const button = $("#sonos-refresh");
    button.disabled = true;
    try {
      await api("/api/sonos/refresh", { method: "POST" });
      await loadSonos(true);
      showToast("Sonos er opdateret");
    } catch (error) {
      showToast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  $("#sonos-add")?.addEventListener("click", () => openSonosSpeakerModal());
  $("#sonos-save-scene")?.addEventListener("click", openSonosSceneModal);
  $("#sonos-unjoin-all")?.addEventListener("click", () => sonosCommand("", "unjoin_all"));
  $("#sonos-discover")?.addEventListener("click", async () => {
    const button = $("#sonos-discover");
    button.disabled = true;
    try {
      const result = await api("/api/sonos/discover", { method: "POST" });
      showToast(result.message || "Søgning afsluttet");
      await loadSonos(true);
    } catch (error) {
      showToast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  const grid = $("#sonos-grid");
  grid?.addEventListener("click", (event) => {
    const card = event.target.closest("[data-speaker-id]");
    if (!card) return;
    const id = card.dataset.speakerId;
    if (event.target.closest("[data-sonos-test]")) return testSonosSpeaker(id);
    if (event.target.closest("[data-sonos-edit]")) {
      const speaker = (state.sonos?.speakers || []).find((item) => item.id === id);
      return openSonosSpeakerModal(speaker);
    }
    if (event.target.closest("[data-sonos-delete]")) return deleteSonosSpeaker(id);
    const actionButton = event.target.closest("[data-sonos-action]");
    if (!actionButton) return;
    const action = actionButton.dataset.sonosAction;
    const extra = {};
    if (action === "join") extra.target_id = card.querySelector("[data-sonos-join]")?.value || "";
    if (action === "play_favorite") extra.favorite_id = card.querySelector("[data-sonos-favorite]")?.value || "";
    return sonosCommand(id, action, extra);
  });
  grid?.addEventListener("input", (event) => {
    if (!event.target.matches("[data-sonos-volume]")) return;
    const label = event.target.closest("[data-speaker-id]")?.querySelector(".sonos-volume-value");
    if (label) label.textContent = `${event.target.value}%`;
  });
  grid?.addEventListener("change", (event) => {
    if (!event.target.matches("[data-sonos-volume]")) return;
    const card = event.target.closest("[data-speaker-id]");
    if (card) sonosCommand(card.dataset.speakerId, "volume", { value: Number(event.target.value) });
  });

  $("#sonos-quick-favorites")?.addEventListener("click", handleSonosFavoriteClick);
  $("#sonos-favorites")?.addEventListener("click", handleSonosFavoriteClick);
  $("#sonos-scenes")?.addEventListener("click", (event) => {
    const apply = event.target.closest("[data-sonos-apply-scene]");
    if (apply) return applySonosScene(apply.dataset.sonosApplyScene);
    const remove = event.target.closest("[data-sonos-delete-scene]");
    if (remove) return deleteSonosScene(remove.dataset.sonosDeleteScene);
  });
  $("#sonos-groups")?.addEventListener("input", (event) => {
    if (!event.target.matches("[data-sonos-group-volume]")) return;
    const label = event.target.nextElementSibling;
    if (label) label.textContent = `${event.target.value}%`;
  });
  $("#sonos-groups")?.addEventListener("change", (event) => {
    if (!event.target.matches("[data-sonos-group-volume]")) return;
    sonosCommand(event.target.dataset.sonosGroupVolume, "group_volume", { value: Number(event.target.value) });
  });
}

function openIcloudNoteModal() {
  const note = state.icloudNote;
  const body = `<label for="field-note-content">Indhold</label><textarea id="field-note-content" name="content" maxlength="10000" placeholder="Skriv her…">${escapeHtml(note?.content || "")}</textarea>`;
  openModal("Rediger iCloud-note", body, async (values) => {
    await api("/api/notes/icloud/save", { method: "POST", body: { content: values.content || "" } });
    await loadIcloudNote();
    await loadSummary(true);
    showToast("Noten er gemt til iCloud");
  }, "Gem note");
}

async function loadIcloudNote(silent = true) {
  try {
    state.icloudNote = await api("/api/notes/icloud");
    renderIcloudNote();
  } catch (error) {
    if (!silent) showToast(error.message, true);
  }
}

function openChecklistItemModal(item) {
  const body = `${field("Opgave", "text", item?.text || "", "text", "required maxlength=500")}`;
  openModal("Rediger opgave", body, async (values) => {
    await api(`/api/checklist/${item.id}`, { method: "PATCH", body: { text: values.text } });
    await loadSummary(true);
    showToast("Opgaven er opdateret");
  }, "Gem");
}

async function deleteChecklistItem(itemId, icloud) {
  if (!window.confirm(icloud ? "Slet opgaven fra den delte iCloud-liste?" : "Vil du slette denne opgave?")) return;
  try {
    await api(`/api/checklist/${itemId}`, { method: "DELETE" });
    await loadSummary(true);
    showToast("Opgaven er slettet");
  } catch (error) {
    showToast(error.message, true);
  }
}

async function synchroniseSingle(id) {
  try {
    const result = await api(`/api/calendars/${id}/sync`, { method: "POST" });
    showToast(result.ok ? "Kalenderen er synkroniseret" : `Synkronisering fejlede: ${result.error || "ukendt fejl"}`, !result.ok);
    await loadSummary();
  } catch (error) {
    showToast(error.message, true);
  }
}

async function deleteResource(path, message) {
  if (!window.confirm(message)) return;
  try {
    await api(path, { method: "DELETE" });
    await loadSummary();
    showToast("Slettet");
  } catch (error) {
    showToast(error.message, true);
  }
}

function findResource(type, id) {
  const list = type === "source" ? state.summary.sources : type === "birthday" ? state.summary.birthdays : type === "frame" ? state.summary.frames : state.summary.members;
  return list?.find((item) => String(item.id) === String(id));
}

function closeNavMore() {
  const toggle = $("#nav-more-toggle");
  const menu = $("#nav-more-menu");
  if (menu) menu.hidden = true;
  if (toggle) toggle.setAttribute("aria-expanded", "false");
}

function toggleNavMore() {
  const toggle = $("#nav-more-toggle");
  const menu = $("#nav-more-menu");
  if (!toggle || !menu) return;
  const open = menu.hidden;
  menu.hidden = !open;
  toggle.setAttribute("aria-expanded", String(open));
}

function showView(view) {
  const available = $$("[data-view-panel]");
  const target = available.find((panel) => panel.dataset.viewPanel === view) ? view : "today";
  state.activeView = target;
  if (state.sonosTimer) {
    window.clearInterval(state.sonosTimer);
    state.sonosTimer = null;
  }
  localStorage.setItem("fd-view", target);
  const primaryViews = ["forside", "today", "chores", "calendar", "school", "aula"];
  $$(".nav-button").forEach((button) => button.classList.toggle("active", button.dataset.view === target));
  const moreToggle = $("#nav-more-toggle");
  if (moreToggle) {
    moreToggle.classList.toggle("active", !primaryViews.includes(target));
    closeNavMore();
  }
  document.body.classList.toggle("paa-forside", target === "forside");
  // Topbaren skrumper paa forsiden, saa hoejden af den skal maales igen,
  // ellers regner forsiden sin hojde efter den gamle topbar.
  measureChrome();
  available.forEach((panel) => panel.classList.toggle("active", panel.dataset.viewPanel === target));
  if (target === "calendar") loadCalendarEvents();
  if (target === "school") loadSchoolEvents();
  if (target === "aula") loadAula();
  if (target === "chores") loadChores();
  if (target === "cameras") loadCameras(true);
  if (target === "sonos") loadSonos();
  if (target === "forside" && forsideLayout() === "secondary") loadChores(true);
  if (target === "forside") fitForsideHoursIcons($("#forside-hours"));
  // Huskelinjerne laes ved hvert besog i indstillingerne, saa en regel
  // tilfojet i en anden fane eller et kaldt reload ikke viser en gammel
  // liste. Kalendertitlerne til datalisten kommer fra den seneste summary.
  if (target === "settings") loadEventReminders();
  if (target === "layout") {
    if (state.layout) renderLayoutEditor();
    loadSummary(true);
  }
  // En blød scroll får kasserne til at glide ved hvert fan skift. På en
  // vægskærm skal skiftet ske med det samme.
  window.scrollTo(0, 0);
}

/* En fuld genindlæsning. Det er ikke det samme som opdater-knappen:
   den henter kun nye tal ind i kasserne og lader det gamle UI ligge,
   mens denne henter hele siden, så et nyt UI kommer med. Det er den
   kiosken skal bruge efter en opdatering på serveren. */
async function genindlaesAlt() {
  // Ryd service workerens cache først. Ellers kan en genindlæsning
  // trods altig hente en gammel app.js, hvis serveren lige nu er
  // us tilgængelig. Vi afmelder ikke workeren, for så taber kiosken
  // sin offline-skal indtil næste indlæsning.
  try {
    if (window.caches) {
      const nøgler = await window.caches.keys();
      await Promise.all(nøgler.map((nøgle) => window.caches.delete(nøgle)));
    }
  } catch (error) {
    // Cache er en bekvemmelighed, ikke en forudsætning. Knappen skal
    // virke alligevel, hvis browseren nægter adgang.
  }
  // Knappen skal virke, også hvis klichen ikke kan tegnes. Den er
  // vej til en frisk side efter en dårlig opdatering, så en
  // exception i en besked må aldrig stoppe selve genindlæsningen.
  try { showToast("Genindlæser hele siden …"); } catch (error) { /* kosen */ }
  // Lidt ventetid, så beskeden bliver tegnet før skærmen tømmes.
  setTimeout(() => location.reload(), 350);
}

async function loadSummary(silent = false) {
  try {
    state.summary = await api("/api/dashboard/summary?days=14");
    renderSummary();
    if (state.settings?.homeassistant_configured || state.forsideTab !== "events") loadHaState();
    showApp();
    setConnection(true);
    if (state.activeView === "calendar") loadCalendarEvents();
    if (state.activeView === "school") loadSchoolEvents();
    if (!silent) showToast("Dashboard opdateret");
  } catch (error) {
    setConnection(false, "Kunne ikke opdatere");
    if (!silent) showToast(error.message, true);
  }
}

async function loadCalendarEvents() {
  if (!state.summary) return;
  const cursor = state.calendarCursor;
  const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  try {
    const result = await api(`/api/events?start=${localDateKey(start)}&end=${localDateKey(end)}&kind=calendar`);
    state.calendarEvents = result.events || [];
    renderCalendar();
  } catch (error) {
    showToast(error.message, true);
  }
}

async function loadSchoolEvents() {
  if (!state.summary) return;
  const start = state.schoolWeekStart;
  const end = new Date(start);
  end.setDate(end.getDate() + 4);
  try {
    const result = await api(`/api/events?start=${localDateKey(start)}&end=${localDateKey(end)}&kind=school`);
    state.schoolEvents = result.events || [];
    renderSchoolSchedule();
  } catch (error) {
    showToast(error.message, true);
  }
}

function schoolEventItem(event) {
  return `<article class="school-event" style="border-color:${escapeHtml(event.source_color || "#4fd1a1")}"><strong>${escapeHtml(event.title)}</strong><span>${escapeHtml(formatEventTime(event))}</span>${event.location ? `<small>${escapeHtml(event.location)}</small>` : ""}</article>`;
}

function renderSchoolSchedule() {
  const start = state.schoolWeekStart;
  const end = new Date(start);
  end.setDate(end.getDate() + 4);
  const sources = (state.summary?.sources || []).filter((source) => source.kind === "school");
  const target = $("#school-source-list");
  $("#school-range-title").textContent = `${formatShortDate(start)} – ${formatShortDate(end)}`;
  $("#school-event-count").textContent = `${state.schoolEvents.length} ${state.schoolEvents.length === 1 ? "time" : "timer"}`;
  if (!sources.length) {
    target.innerHTML = `<div class="panel empty-state">Ingen skoleskemaer endnu. Tilføj hvert barns Aula- eller skoleabonnement separat.</div>`;
    return;
  }
  const weekdays = Array.from({ length: 5 }, (_, index) => {
    const day = new Date(start);
    day.setDate(day.getDate() + index);
    return day;
  });
  target.innerHTML = sources.map((source) => {
    const sourceEvents = state.schoolEvents.filter((event) => String(event.source_id) === String(source.id));
    const days = weekdays.map((day) => {
      const key = localDateKey(day);
      const events = sourceEvents.filter((event) => eventDateKey(event) === key);
      return `<section class="school-day${key === (state.summary?.date || localDateKey(new Date())) ? " today" : ""}"><header><span>${escapeHtml(formatDate(day, { weekday: "short" }))}</span><strong>${escapeHtml(formatDate(day, { day: "numeric", month: "short" }))}</strong></header><div class="school-event-list">${events.length ? events.map(schoolEventItem).join("") : `<span class="school-empty">Ingen timer</span>`}</div></section>`;
    }).join("");
    return `<article class="panel school-source-card${source.enabled ? "" : " disabled"}" style="--source-color:${escapeHtml(source.color || "#4fd1a1")}"><div class="school-source-header"><div><p class="eyebrow">${source.enabled ? "Skoleskema" : "Pauseret skoleskema"}</p><h2>${escapeHtml(source.name)}</h2><span>${sourceEvents.length} ${sourceEvents.length === 1 ? "time denne uge" : "timer denne uge"}</span></div>${sourceActions(source)}</div><div class="school-week-scroll"><div class="school-week-grid">${days}</div></div></article>`;
  }).join("");
}

function renderCalendar() {
  const cursor = state.calendarCursor;
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const mondayOffset = (first.getDay() + 6) % 7;
  const start = new Date(first);
  start.setDate(first.getDate() - mondayOffset);
  const grid = $("#calendar-grid");
  const todayKey = state.summary?.date || localDateKey(new Date());
  const selectedKey = localDateKey(state.selectedDate);
  const showSourceNames = new Set(state.calendarEvents.map((event) => event.source_id)).size > 1;
  grid.innerHTML = "";
  for (let index = 0; index < 42; index += 1) {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    const key = localDateKey(day);
    const events = state.calendarEvents.filter((event) => eventDateKey(event) === key);
    const button = document.createElement("button");
    button.type = "button";
    button.className = `calendar-day${day.getMonth() !== cursor.getMonth() ? " outside" : ""}${key === todayKey ? " today" : ""}${key === selectedKey ? " selected" : ""}`;
    button.dataset.date = key;
    button.innerHTML = `<span class="day-number">${day.getDate()}</span>${events.slice(0, 2).map((event) => `<span class="day-event-label" title="${escapeHtml(`${event.source_name || "Kalender"}: ${event.title}`)}">${escapeHtml(`${showSourceNames ? `${event.source_name || "Kalender"}: ` : ""}${event.title}`)}</span>`).join("")}<span class="day-dots">${events.slice(0, 4).map((event) => `<i class="day-dot" style="background:${escapeHtml(event.source_color || "#5c7cfa")}"></i>`).join("")}</span>`;
    grid.append(button);
  }
  $("#calendar-range-title").textContent = formatDate(cursor, { month: "long", year: "numeric" });
  $("#calendar-count").textContent = `${state.calendarEvents.length} aftaler`;
  renderAgenda();
}

function renderAgenda() {
  const key = localDateKey(state.selectedDate);
  const events = state.calendarEvents.filter((event) => eventDateKey(event) === key);
  const groups = groupEventsBySource(events);
  $("#agenda-date").textContent = formatDate(state.selectedDate, { weekday: "long", day: "numeric", month: "long" });
  $("#agenda-list").innerHTML = groups.length ? groups.map((group) => `<section class="agenda-group"><h3><i style="background:${escapeHtml(group.color)}"></i><span class="agenda-source-name">${escapeHtml(group.name)}</span><span class="agenda-count">${group.events.length}</span></h3><div class="event-list">${group.events.map((event) => eventItem(event)).join("")}</div></section>`).join("") : `<div class="empty-state">Ingen aftaler denne dato.</div>`;
}

function selectCalendarWeek(offset) {
  const next = new Date(state.selectedDate);
  next.setDate(next.getDate() + offset * 7);
  state.selectedDate = next;
  state.calendarCursor = new Date(next.getFullYear(), next.getMonth(), 1);
  loadCalendarEvents();
}

function selectSchoolWeek(offset) {
  const next = new Date(state.schoolWeekStart);
  next.setDate(next.getDate() + offset * 7);
  state.schoolWeekStart = next;
  loadSchoolEvents();
}

/* ---------- Aula ----------
   Beskeder, opslag og kalender kommer fra Aula's eget API og er cachet på
   serveren. Skoleskema-siden ovenfor røres ikke ved: Aula-kalenderen her er
   et ekstra lag ovenpå, og hvis den fejler, falder vi tilbage på
   skoleabonnementerne i stedet for at vise en tom side. */

async function loadAula() {
  try {
    state.aula = await api("/api/aula");
  } catch (error) {
    showToast(error.message, true);
    return;
  }
  state.aulaMessages = {};
  state.aulaOpenThread = "";
  renderAulaSetup();
  renderAulaChildFilter();
  renderAula();
  if (state.aulaTab === "calendar" && !(state.aula.events || []).length) loadAulaSchoolFallback();
}

function renderAulaSetup() {
  const data = state.aula || {};
  const loggedIn = Boolean(data.configured);
  const pending = Boolean(state.settings?.aula_login_pending);
  $("#aula-setup").hidden = loggedIn;
  $("#aula-login-hint").textContent = pending ? "Et login er i gang. Afslut det med koden fra Aula." : "";
  if (!loggedIn) $("#aula-code-fields").hidden = !pending;
  $("#aula-status").textContent = aulaStatusText();
}

function aulaStatusText() {
  const data = state.aula || {};
  if (!data.configured) return "Ikke logt ind på Aula";
  if (data.last_error) return `Sidste fejl: ${data.last_error}`;
  const ulæst = (data.unread_threads || 0) + (data.unread_posts || 0);
  const synced = data.last_sync ? `Opdateret ${formatShortDate(data.last_sync)} ${formatTime(data.last_sync)}` : "Endnu ikke opdateret";
  return ulæst ? `${ulæst} ulæste · ${synced}` : synced;
}

function renderAulaChildFilter() {
  const select = $("#aula-child-filter");
  const current = select.value || "alle";
  const children = (state.aula?.children || []).map((child) => ({ id: child.profile_id, name: child.name }));
  select.innerHTML = `<option value="alle">Alle børn</option>${children.map((child) => `<option value="${escapeHtml(child.id)}">${escapeHtml(child.name)}</option>`).join("")}`;
  select.value = children.some((child) => String(child.id) === String(current)) ? current : "alle";
  select.hidden = !children.length;
}

function aulaChild() {
  const value = $("#aula-child-filter").value;
  if (value === "alle") return null;
  return (state.aula?.children || []).find((child) => String(child.profile_id) === String(value)) || null;
}

/* Aula's API giver ikke os en ren "hvem er dette til"-markering på
   beskeder. Vi bruger derfor de felter, der findes: deltagere på beskeder,
   målgruppe på opslag og profil-id på kalenderposter. Mangler feltet,
   viser vi emnet for alle børn, fordi det så typisk gælder hele klassen. */
function aulaMatchesChild(item, child) {
  if (!child) return true;
  const name = String(child.name || "").toLowerCase();
  const ids = (item.profile_ids || []).map(String);
  if (ids.length) return ids.includes(String(child.profile_id));
  const tags = [...(item.audience || []), ...(item.tags || []), ...(item.participants || [])].map((value) => String(value).toLowerCase());
  if (!tags.length) return true;
  return tags.some((value) => value.includes(name));
}

function aulaMatchesState(item, wanted) {
  if (wanted === "ulast") return item.is_unread;
  if (wanted === "stjernet") return item.starred;
  if (wanted === "lest") return !item.is_unread;
  return true;
}

function aulaMatchesSearch(item, term) {
  if (!term) return true;
  const haystack = [item.subject, item.title, item.sender, item.author, item.body, ...(item.participants || []), ...(item.audience || [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(term);
}

function aulaFilter(rows) {
  const term = String($("#aula-search").value || "").trim().toLowerCase();
  const wanted = $("#aula-state-filter").value;
  const child = aulaChild();
  return rows.filter((row) => aulaMatchesChild(row, child) && aulaMatchesState(row, wanted) && aulaMatchesSearch(row, term));
}

function aulaStarButton(kind, id, starred, label) {
  return `<button class="aula-star${starred ? " active" : ""}" type="button" data-aula-star="${escapeHtml(kind)}" data-aula-id="${escapeHtml(id)}" aria-pressed="${starred ? "true" : "false"}" title="${starred ? "Fjern stjerne" : "Sæt stjerne"}" aria-label="${escapeHtml(`${starred ? "Fjern stjerne fra" : "Sæt stjerne på"} ${label}`)}">${icon("star", 18)}</button>`;
}

function aulaUnreadBadge(item) {
  return item.is_unread ? `<span class="aula-badge">Ny</span>` : "";
}

function renderAula() {
  const data = state.aula;
  if (!data) return;
  $$(".aula-tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.aulaTab === state.aulaTab));
  $$("[data-aula-panel]").forEach((panel) => { panel.hidden = panel.dataset.aulaPanel !== state.aulaTab; });
  $("#aula-status").textContent = aulaStatusText();

  const child = aulaChild();
  if (state.aulaTab === "messages") {
    const rows = aulaFilter(data.threads || []);
    $("#aula-count").textContent = `${rows.length} beskedtråde`;
    $("#aula-thread-list").innerHTML = rows.length
      ? rows.map((thread) => aulaThreadItem(thread)).join("")
      : aulaEmptyState("Der er ingen beskeder, der matcher filteret.");
  } else if (state.aulaTab === "posts") {
    const rows = aulaFilter(data.posts || []);
    $("#aula-count").textContent = `${rows.length} opslag`;
    $("#aula-post-list").innerHTML = rows.length
      ? rows.map((post) => aulaPostItem(post)).join("")
      : aulaEmptyState("Der er ingen opslag, der matcher filteret.");
  } else {
    const rows = aulaFilter([...(data.events || []), ...state.aulaSchoolFallback.map(aulaFallbackEvent)]).filter((event) => (event.category || "").toLowerCase() !== "lesson");
    $("#aula-count").textContent = `${rows.length} kalenderposter`;
    $("#aula-calendar-list").innerHTML = rows.length
      ? rows.map((event) => aulaEventItem(event, child)).join("")
      : aulaEmptyState("Der er ingen kalenderposter, der matcher filteret.");
  }
}

function aulaEmptyState(text) {
  return `<div class="panel empty-state">${escapeHtml(text)}</div>`;
}

function aulaThreadItem(thread) {
  const open = state.aulaOpenThread === thread.thread_id;
  const messages = state.aulaMessages[thread.thread_id];
  const participants = (thread.participants || []).filter(Boolean);
  return `<article class="panel aula-item${thread.is_unread ? " unread" : ""}" data-aula-thread="${escapeHtml(thread.thread_id)}">
    <div class="aula-item-head">
      <div>
        <p class="eyebrow">${escapeHtml(thread.received_at ? formatShortDate(thread.received_at) : "Aula")}</p>
        <h3>${escapeHtml(thread.subject || "(uden emne)")} ${aulaUnreadBadge(thread)}</h3>
        <span class="muted small-copy">${escapeHtml([thread.sender, ...participants].filter(Boolean).join(" · ") || "Aula")}</span>
      </div>
      <div class="aula-item-actions">
        ${aulaStarButton("thread", thread.thread_id, thread.starred, thread.subject || "beskedtråd")}
        <button class="button secondary" type="button" data-aula-open="${escapeHtml(thread.thread_id)}">${open ? "Skjul" : "Åbn"}</button>
      </div>
    </div>
    ${open ? `<div class="aula-messages">${aulaMessagesHtml(thread, messages)}</div>` : ""}
  </article>`;
}

function aulaMessagesHtml(thread, messages) {
  if (!messages) return `<p class="muted small-copy">Indlæser beskeder …</p>`;
  if (!messages.length) return `<p class="muted small-copy">Aula har ingen beskeder i denne tråd.</p>`;
  return messages.map((message) => `<div class="aula-message${message.is_from_me ? " own" : ""}"><span class="muted small-copy">${escapeHtml(message.sender || "Aula")} · ${escapeHtml(message.sent_at ? `${formatShortDate(message.sent_at)} ${formatTime(message.sent_at)}` : "")}</span><p>${escapeHtml(message.body || "")}</p></div>`).join("");
}

function aulaPostItem(post) {
  return `<article class="panel aula-item${post.is_unread ? " unread" : ""}">
    <div class="aula-item-head">
      <div>
        <p class="eyebrow">${escapeHtml(post.published_at ? formatShortDate(post.published_at) : "Opslag")}</p>
        <h3>${escapeHtml(post.title || "(uden titel)")} ${aulaUnreadBadge(post)}</h3>
        <span class="muted small-copy">${escapeHtml([post.author, ...(post.audience || [])].filter(Boolean).join(" · ") || "Aula")}</span>
      </div>
      <div class="aula-item-actions">
        ${aulaStarButton("post", post.post_id, post.starred, post.title || "opslag")}
        <button class="button secondary" type="button" data-aula-read="post" data-aula-id="${escapeHtml(post.post_id)}" data-aula-value="${post.is_unread ? "false" : "true"}">${post.is_unread ? "Markér læst" : "Markér ulæst"}</button>
      </div>
    </div>
    ${post.body ? `<p class="aula-body">${escapeHtml(post.body)}</p>` : ""}
  </article>`;
}

function aulaEventItem(event, child) {
  const fromFallback = Boolean(event.from_school_fallback);
  let acceptText = "";
  if (event.accepted === true) acceptText = "Accepteret";
  else if (event.accepted === false) acceptText = "Afvist";
  else if (event.response_status) acceptText = event.response_status;
  else if (event.response) acceptText = event.response;
  const metaParts = [event.location, event.category, child?.name, fromFallback ? "fra skoleabonnement" : "", acceptText].filter(Boolean);
  return `<article class="panel aula-item${event.starred ? " starred" : ""}">
    <div class="aula-item-head">
      <div>
        <p class="eyebrow">${escapeHtml(event.start_at ? `${formatShortDate(event.start_at)} ${formatTime(event.start_at)}` : "Aula")}</p>
        <h3>${escapeHtml(event.title || "(uden titel)")}</h3>
        <span class="muted small-copy">${escapeHtml(metaParts.join(" · "))}</span>
      </div>
      <div class="aula-item-actions">
        ${fromFallback ? "" : aulaStarButton("event", event.event_id, event.starred, event.title || "kalenderpost")}
      </div>
    </div>
    ${event.description ? `<p class="aula-body">${escapeHtml(event.description)}</p>` : ""}
  </article>`;
}

/* Når Aula-kalenderen ikke kan hentes, låner vi de skoleabonnementer, der
   allerede ligger i Skoleskema. De røres ikke, de vises bare også her. */
function aulaFallbackEvent(event) {
  return {
    event_id: `school-${event.id}`,
    title: event.title,
    location: event.location || "",
    category: event.source_name || "Skoleskema",
    start_at: event.start_at,
    end_at: event.end_at,
    description: "",
    starred: false,
    profile_ids: [],
    from_school_fallback: true,
  };
}

async function loadAulaSchoolFallback() {
  const start = new Date();
  start.setDate(start.getDate() - 7);
  const end = new Date(start);
  end.setDate(end.getDate() + 120);
  try {
    const result = await api(`/api/events?start=${localDateKey(start)}&end=${localDateKey(end)}&kind=school`);
    state.aulaSchoolFallback = result.events || [];
  } catch (error) {
    state.aulaSchoolFallback = [];
  }
  $("#aula-calendar-fallback-note").hidden = !(state.aulaSchoolFallback || []).length;
  renderAula();
}

async function syncAula(silent = false) {
  $("#aula-sync").disabled = true;
  try {
    const result = await api("/api/aula/sync", { method: "POST", body: {} });
    if (!silent) showToast(result.needs_login ? "Aula-sessionen er udløbet. Log ind igen med MitID." : result.synced ? "Aula er opdateret" : `Aula svarede ikke: ${result.reason || result.error || "ukendt fejl"}`, !result.synced);
    state.settings = { ...state.settings, aula_login_pending: false };
    await loadAula();
    await loadSummary(true);
  } catch (error) {
    if (!silent) showToast(error.message, true);
  } finally {
    $("#aula-sync").disabled = false;
  }
}

async function setAulaFlag(kind, id, field, value) {
  try {
    await api(`/api/aula/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/${field}`, { method: "POST", body: field === "star" ? { starred: value } : { read: value } });
  } catch (error) {
    showToast(error.message, true);
    return;
  }
  // Vi opdaterer kun den ene række i stedet for at hente alt igen. En fuld
  // genindlæsning ville lukke en tråd, brugeren lige har åbnet.
  const rækker = kind === "thread" ? state.aula?.threads : kind === "post" ? state.aula?.posts : state.aula?.events;
  const række = (rækker || []).find((row) => String(row[`${kind}_id`]) === String(id));
  if (!række) {
    await loadAula();
    return;
  }
  if (field === "star") {
    række.starred = value;
  } else if (value) {
    række.is_unread = false;
  } else {
    række.is_unread = true;
  }
  renderAula();
}

async function openAulaThread(threadId) {
  if (state.aulaOpenThread === threadId) {
    state.aulaOpenThread = "";
    renderAula();
    return;
  }
  state.aulaOpenThread = threadId;
  renderAula();
  try {
    const result = await api(`/api/aula/threads/${encodeURIComponent(threadId)}/messages`);
    state.aulaMessages[threadId] = result.messages || [];
  } catch (error) {
    state.aulaMessages[threadId] = [];
    showToast(error.message, true);
  }
  // En tråd, man lige har læst, skal ikke blive stående som ulæst.
  await setAulaFlag("thread", threadId, "read", true);
  renderAula();
}

async function aulaLoginStart() {
  $("#aula-login-error").textContent = "";
  try {
    const result = await api("/api/aula/login/start?scope=aula", { method: "POST" });
    state.aulaLoginState = result.state || "";
    window.open(result.url, "_blank", "noopener");
    $("#aula-code-fields").hidden = false;
    $("#aula-login-hint").textContent = "Godkend på din telefon, og indsæt så hele adressen fra browserens adresselinje.";
    $("#aula-login-code").focus();
  } catch (error) {
    $("#aula-login-error").textContent = error.message;
  }
}

async function aulaLoginComplete() {
  const code = $("#aula-login-code").value.trim();
  const state_ = $("#aula-login-state").value.trim() || state.aulaLoginState || "";
  if (!code) {
    $("#aula-login-error").textContent = "Indsæt koden fra Aula først.";
    return;
  }
  $("#aula-login-complete").disabled = true;
  try {
    const result = await api("/api/aula/login/complete", { method: "POST", body: { code, state: state_ } });
    $("#aula-login-code").value = "";
    $("#aula-login-state").value = "";
    $("#aula-code-fields").hidden = true;
    await loadSummary(true);
    await loadAula();
    showToast(`Aula er logt ind – ${(result.children || []).length ? result.children.map((child) => child.name).join(", ") : "ingen børn fundet"}`);
  } catch (error) {
    $("#aula-login-error").textContent = error.message;
  } finally {
    $("#aula-login-complete").disabled = false;
  }
}

async function aulaLogout() {
  try {
    await api("/api/aula/logout", { method: "POST" });
    await loadSummary(true);
    await loadAula();
    showToast("Aula er logt ud");
  } catch (error) {
    showToast(error.message, true);
  }
}

function bindEvents() {
  const saveLogLevel = () => {
    const select = $("#setting-log-level");
    if (!select) return;
    api("/api/settings", { method: "PATCH", body: { log_level: select.value } })
      .then(() => showToast("Log-indstillinger gemt"))
      .catch((error) => showToast(error.message, true));
  };
  document.addEventListener("click", (event) => {
    if (event.target && event.target.id === "logging-save") saveLogLevel();
  });
  document.addEventListener("submit", (event) => {
    if (!event.target || event.target.id !== "logging-form") return;
    event.preventDefault();
    saveLogLevel();
  });
  $("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = $("#login-error");
    const button = $("button[type=submit]", event.currentTarget);
    error.textContent = "";
    button.disabled = true;
    try {
      await api("/api/auth/login", { method: "POST", body: { password: $("#login-password").value } });
      $("#login-password").value = "";
      await loadSummary();
    } catch (requestError) {
      error.textContent = requestError.message === "Wrong password" ? "Forkert adgangskode" : requestError.message;
    } finally {
      button.disabled = false;
    }
  });
  $$(".nav-button").forEach((button) => {
    if (button.id === "nav-more-toggle") return;
    button.addEventListener("click", () => showView(button.dataset.view));
  });
  $$("[data-view-link]").forEach((button) => button.addEventListener("click", () => showView(button.dataset.viewLink)));
  $("#nav-more-toggle").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleNavMore();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".nav-more")) closeNavMore();
  });
  $("#add-chore-button").addEventListener("click", () => openChoreModal());
  $("#chore-reset").addEventListener("click", resetChores);
  $("#chores-grid").addEventListener("change", (event) => {
    const id = event.target.dataset.choreCheck;
    if (id) toggleChoreCheck(id, event.target.checked);
  });
  $("#forside-chores").addEventListener("change", (event) => {
    const id = event.target.dataset.forsideChoreCheck;
    if (id) toggleChoreCheck(id, event.target.checked);
  });
  bindSonosEvents();
  $("#refresh-button").addEventListener("click", () => loadSummary());
  $("#restart-button").addEventListener("click", genindlaesAlt);
  $("#settings-shortcut").addEventListener("click", () => showView("settings"));
  // Knappen vender mellem lyst og mørkt og gemmer valget. Tilbage til
  // automatisk skift gøres i indstillingerne, hvor klokkeslættene ligger.
  $("#theme-toggle").addEventListener("click", async () => {
    const nu = themeForNow(state.settings) === "light" ? "dark" : "light";
    state.settings = { ...state.settings, theme: nu };
    applyTheme(state.settings);
    try {
      await api("/api/settings", { method: "PATCH", body: { theme: nu } });
      showToast(nu === "light" ? "Lyst tema" : "Mørkt tema");
    } catch (error) {
      showToast(error.message, true);
    }
  });
  $("#logout-button").addEventListener("click", async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); showLogin(); });
  bindLayoutEditor();
  $("#add-calendar-button").addEventListener("click", () => openCalendarModal(null, "calendar"));
  $("#add-school-button").addEventListener("click", () => openCalendarModal(null, "school"));
  $("#add-birthday-button").addEventListener("click", () => openBirthdayModal());
  $("#add-frame-button").addEventListener("click", () => openFrameModal());
  $("#add-member-button").addEventListener("click", () => openMemberModal());
  $("#settings-add-calendar").addEventListener("click", () => openCalendarModal(null, "calendar"));
  $("#settings-add-school").addEventListener("click", () => openCalendarModal(null, "school"));
  $("#settings-add-birthday").addEventListener("click", () => openBirthdayModal());
  $("#settings-add-frame").addEventListener("click", () => openFrameModal());
  $("#add-camera-button").addEventListener("click", () => openCameraModal());
  $("#settings-add-camera").addEventListener("click", () => openCameraModal());
  $("#cameras-refresh").addEventListener("click", async () => { await loadCameras(false); refreshCameraSnapshots(); showToast("Kameraer opdateret"); });
  $("#icloud-note-edit").addEventListener("click", () => openIcloudNoteModal());
  $("#aula-settings-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    values.aula_enabled = values.aula_enabled === "on";
    values.aula_sync_minutes = Number(values.aula_sync_minutes) || 15;
    if (values.aula_posts_hint_hours !== undefined && values.aula_posts_hint_hours !== "") {
      values.aula_posts_hint_hours = Number(values.aula_posts_hint_hours) || 24;
    }
    try { await api("/api/settings", { method: "PATCH", body: values }); await loadSummary(true); showToast("Aula gemt"); } catch (error) { showToast(error.message, true); }
  });
  $("#aula-test").addEventListener("click", async () => {
    const button = $("#aula-test");
    button.disabled = true;
    try {
      const result = await api("/api/aula/test", { method: "POST" });
      showToast(result.message, !result.ok);
    } catch (error) {
      showToast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  $("#aula-logout").addEventListener("click", aulaLogout);
  $("#icloud-reminders-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    delete values.reminders_list_href;
    delete values.reminders_list_name;
    const select = $("#setting-reminders-list");
    const selected = select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
    if (selected && selected.value) {
      values.reminders_list_href = selected.value;
      values.reminders_list_name = selected.dataset.name || "";
    }
    if (!values.reminders_app_password) delete values.reminders_app_password;
    if (!values.reminders_bridge_token) delete values.reminders_bridge_token;
    if (values.reminders_source === "caldav") {
      delete values.reminders_bridge_url;
      delete values.reminders_bridge_token;
    } else {
      delete values.reminders_username;
      delete values.reminders_app_password;
    }
    values.reminders_enabled = values.reminders_enabled === "on";
    values.reminders_sync_minutes = Number(values.reminders_sync_minutes) || undefined;
    try { await api("/api/settings", { method: "PATCH", body: values }); await loadSummary(true); showToast("Påmindelser gemt"); } catch (error) { showToast(error.message, true); }
  });
  $("#reminders-fetch-lists").addEventListener("click", async () => {
    const button = $("#reminders-fetch-lists");
    const help = $("#reminders-help");
    button.disabled = true;
    // Backendkaldet læser gemte indstillinger, så uændrede felter skal gemmes først.
    const form = $("#icloud-reminders-form");
    const typedSource = form.elements.reminders_source.value === "caldav" ? "caldav" : "bridge";
    const typedUrl = (form.elements.reminders_bridge_url.value || "").trim();
    const saved = state.settings || {};
    const hasToken = (form.elements.reminders_bridge_token.value || "").trim() || saved.reminders_bridge_configured;
    const dirty =
      typedSource !== (saved.reminders_source === "caldav" ? "caldav" : "bridge") ||
      (typedSource === "bridge" && typedUrl && typedUrl !== (saved.reminders_bridge_url || "")) ||
      (typedSource === "bridge" && !saved.reminders_bridge_configured && !hasToken) ||
      (typedSource === "caldav" && !saved.reminders_configured);
    if (dirty) {
      help.innerHTML = "Gem først de nye påmindelsesindstillinger, og hent så lister igen.";
      showToast("Gem indstillingerne først", true);
      button.disabled = false;
      return;
    }
    try {
      const result = await api("/api/reminders/lists");
      if (result.error) {
        const source = state.settings?.reminders_source === "caldav" ? "caldav" : "bridge";
        const hint = source === "caldav"
          ? "Tjek Apple-id og app-specifikt password (oprettet på appleid.apple.com med to-faktor-login slået til), og kopiér passwordet præcist uden mellemrum."
          : "Tjek at FamilyBridge kører på Mac mini'en, at IP-adresse og port (8787) er korrekte, og at tokenet er kopieret fra FamilyBridge --token. Godkend også Påmindelser under Systemindstillinger > Anonymitet og sikkerhed > Påmindelser.";
        help.innerHTML = `Fejl: <span class="error-text">${escapeHtml(result.error)}</span><br>${hint}`;
        showToast(`Kunne ikke hente lister: ${result.error}`, true);
        state.reminderLists = [];
      } else {
        state.reminderLists = result.lists || [];
        help.textContent = state.reminderLists.length ? `${state.reminderLists.length} påmindelseslister fundet – vælg en og gem.` : "Ingen påmindelseslister fundet på kontoen.";
        showToast(state.reminderLists.length ? `${state.reminderLists.length} lister fundet` : "Ingen lister fundet", !state.reminderLists.length);
      }
      populateReminderListSelect(state.settings.reminders_list_href, state.settings.reminders_list_name);
    } catch (error) {
      help.innerHTML = `Fejl: <span class="error-text">${escapeHtml(error.message)}</span>`;
      showToast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  $("#reminders-sync-now").addEventListener("click", async () => {
    const source = state.settings?.reminders_source === "caldav" ? "caldav" : "bridge";
    const hint = source === "caldav" ? "fyld Apple-id, password og vælg en liste" : "indtast Mac'ens adresse og token, og vælg en liste";
    try {
      const result = await api("/api/reminders/sync", { method: "POST" });
      showToast(result.synced ? `Checklisten er synkroniseret (${result.count || 0} opgaver)` : (result.reason === "disabled" ? `Synk deaktiveret – ${hint} under Indstillinger` : `Synk fejlede: ${result.error || "ukendt fejl"}`), !result.synced);
      await loadSummary(true);
    } catch (error) { showToast(error.message, true); }
  });
  $("#reminders-test").addEventListener("click", async () => {
    const button = $("#reminders-test");
    button.disabled = true;
    try {
      const result = await api("/api/reminders/test", { method: "POST" });
      $("#reminders-help").innerHTML = result.ok
        ? `<span class="ok-text">${escapeHtml(result.message)}</span>`
        : `Forbindelse fejlede: <span class="error-text">${escapeHtml(result.message)}</span>`;
      showToast(result.ok ? "Forbindelsen virker" : result.message, !result.ok);
    } catch (error) {
      showToast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  $("#setting-reminders-source").addEventListener("change", (event) => {
    toggleRemindersSourceFields(event.target.value);
    state.reminderLists = [];
    populateReminderListSelect();
  });
  $("#setting-notes-source").addEventListener("change", (event) => {
    const fields = $("#notes-imap-fields");
    if (fields) fields.hidden = event.target.value !== "imap";
  });
  $("#icloud-notes-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (!values.notes_imap_app_password) delete values.notes_imap_app_password;
    if (values.notes_source === "bridge") {
      delete values.notes_imap_username;
      delete values.notes_imap_app_password;
      delete values.notes_imap_host;
    }
    values.notes_imap_enabled = values.notes_imap_enabled === "on";
    try {
      await api("/api/settings", { method: "PATCH", body: values });
      await loadSummary(true);
      await loadIcloudNote();
      const note = state.icloudNote;
      if (note?.error && note.error !== "disabled") $("#notes-help").innerHTML = `Sidste fejl: <span class="error-text">${escapeHtml(note.error)}</span>`;
      showToast(note?.error && note.error !== "disabled" ? "Indstillinger gemt – men noten kunne ikke hentes" : "Note-indstillinger gemt");
    } catch (error) { showToast(error.message, true); }
  });
  $("#notes-fetch-now").addEventListener("click", async () => {
    try {
      await loadIcloudNote(false);
      const note = state.icloudNote;
      if (note?.error && note.error !== "disabled") {
        $("#notes-help").innerHTML = `Sidste fejl: <span class="error-text">${escapeHtml(note.error)}</span>`;
        showToast(note.error, true);
      } else if (note?.content) {
        showToast("Noten er hentet");
      } else if (note?.found === false) {
        $("#notes-help").innerHTML = `Noten “${escapeHtml(note.title || "")}” blev ikke fundet. <span class="debug-copy">${escapeHtml(note.debug || "")}</span>`;
        showToast("Noten blev ikke fundet – se detaljer under noten", true);
      } else {
        showToast("Noten er tom eller ikke fundet", true);
      }
    } catch (error) { showToast(error.message, true); }
  });
  $("#reolink-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    values.reolink_poll_seconds = Number(values.reolink_poll_seconds) || undefined;
    values.reolink_close_delay = Number(values.reolink_close_delay) || 0;
    values.reolink_live_delay = Number(values.reolink_live_delay) || 0;
    try { await api("/api/settings", { method: "PATCH", body: values }); await loadSummary(true); await loadCameras(); showToast("Kamera-indstillinger gemt"); } catch (error) { showToast(error.message, true); }
  });
  $("#sonos-settings-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    values.sonos_enabled = values.sonos_enabled === "on";
    values.sonos_poll_seconds = Number(values.sonos_poll_seconds) || 5;
    try {
      await api("/api/settings", { method: "PATCH", body: values });
      await loadSummary(true);
      await loadSonos(true);
      showToast("Sonos-indstillinger gemt");
    } catch (error) {
      showToast(error.message, true);
    }
  });
  $$("[data-forside-tab]").forEach((button) => {
    button.addEventListener("click", () => setForsideTab(button.dataset.forsideTab));
  });
  $("#forside-ha-switches")?.addEventListener("click", (event) => {
    const tile = event.target.closest?.("[data-ha-entity]");
    if (tile) haToggle(tile.dataset.haEntity, tile.dataset.haService || "toggle", tile);
  });
  $("#ha-settings-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (!values.homeassistant_token) delete values.homeassistant_token;
    try {
      await api("/api/settings", { method: "PATCH", body: values });
      state.haDiscovery = null;
      await loadSummary(true);
      await loadHaState();
      showToast("Home Assistant-forbindelse gemt");
    } catch (error) {
      showToast(error.message, true);
    }
  });
  $("#ha-discover-button")?.addEventListener("click", discoverHaEntities);
  $("#ha-pickers")?.addEventListener("change", (event) => {
    const input = event.target;
    const kind = input.dataset?.haKind;
    if (!kind) return;
    if (input.matches?.('input[data-ha-name]') || input.type === "checkbox") {
      saveHaSelection(kind).catch((error) => showToast(error.message, true));
    }
  });
  $$("[data-ha-manual]").forEach((button) => {
    button.addEventListener("click", () => addManualHaEntity(button.dataset.haManual));
  });
  $("#copy-url-button").addEventListener("click", async () => { await navigator.clipboard?.writeText(window.location.origin); showToast("Adresse kopieret"); });
  $("#quick-checklist-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $("#quick-checklist-input");
    if (!input.value.trim()) return;
    try { await api("/api/checklist", { method: "POST", body: { text: input.value.trim() } }); input.value = ""; await loadSummary(true); } catch (error) { showToast(error.message, true); }
  });
  $("#today-checklist").addEventListener("change", async (event) => {
    const id = event.target.dataset.checkId;
    if (!id) return;
    try { await api(`/api/checklist/${id}`, { method: "PATCH", body: { done: event.target.checked } }); await loadSummary(true); } catch (error) { showToast(error.message, true); }
  });
  $("#season-theme-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const season = $("#setting-season-theme").value;
    try {
      await api("/api/settings", { method: "PATCH", body: { season_theme: season } });
      state.settings = { ...(state.settings || {}), season_theme: season };
      applySeasonTheme(state.settings);
      showToast("Sæson-tema gemt");
    } catch (error) {
      applySeasonTheme(state.settings);
      showToast(error.message, true);
    }
  });
  // Det valgte tema vises med det samme i forhåndsvisning. Gemmes der
  // ikke, er det gemte tema tilbage ved næste indlæsning af summary.
  $("#setting-season-theme").addEventListener("change", (event) => {
    applySeasonTheme({ season_theme: event.target.value });
  });
  $("#settings-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    try { await api("/api/settings", { method: "PATCH", body: values }); await loadSummary(true); showToast("Indstillinger gemt"); } catch (error) { showToast(error.message, true); }
  });
  $("#event-reminder-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const sourceId = form.elements.source_id.value;
    try {
      await api("/api/event-reminders", {
        method: "POST",
        body: {
          source_kind: form.elements.source_kind.value,
          // Tom streng ville blive sendt som "", som er en anden
          // kalender end "alle". Den skal være null.
          source_id: sourceId ? Number(sourceId) : null,
          match_mode: form.elements.match_mode.value,
          match_value: form.elements.match_value.value.trim(),
          text: form.elements.text.value.trim(),
          lead_hours: Number(form.elements.lead_hours.value) || 0,
        },
      });
      form.elements.match_value.value = "";
      form.elements.text.value = "";
      await loadEventReminders();
      await loadSummary(true);
      showToast("Huskelinje gemt");
    } catch (error) { showToast(error.message, true); }
  });
  $("#reminder-source-kind").addEventListener("change", async () => {
    renderReminderSourceOptions(state.calendars || []);
    renderReminderTitleOptions(state.summary);
  });
  $("#calendar-prev-month").addEventListener("click", () => { state.calendarCursor = new Date(state.calendarCursor.getFullYear(), state.calendarCursor.getMonth() - 1, 1); loadCalendarEvents(); });
  $("#calendar-next-month").addEventListener("click", () => { state.calendarCursor = new Date(state.calendarCursor.getFullYear(), state.calendarCursor.getMonth() + 1, 1); loadCalendarEvents(); });
  $("#calendar-prev").addEventListener("click", () => selectCalendarWeek(-1));
  $("#calendar-next").addEventListener("click", () => selectCalendarWeek(1));
  $("#calendar-today").addEventListener("click", () => { state.selectedDate = new Date(); state.calendarCursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1); loadCalendarEvents(); });
  $("#school-prev").addEventListener("click", () => selectSchoolWeek(-1));
  $("#school-next").addEventListener("click", () => selectSchoolWeek(1));
  $("#school-today").addEventListener("click", () => { state.schoolWeekStart = startOfWeek(new Date()); loadSchoolEvents(); });
  $("#aula-sync").addEventListener("click", () => syncAula());
  $("#aula-login-start").addEventListener("click", aulaLoginStart);
  $("#aula-login-complete").addEventListener("click", aulaLoginComplete);
  $("#aula-search").addEventListener("input", renderAula);
  $("#aula-child-filter").addEventListener("change", renderAula);
  $("#aula-state-filter").addEventListener("change", renderAula);
  $$(".aula-tab").forEach((tab) => tab.addEventListener("click", () => {
    state.aulaTab = tab.dataset.aulaTab;
    renderAula();
    if (state.aulaTab === "calendar" && state.aula && !(state.aula.events || []).length && !state.aulaSchoolFallback.length) loadAulaSchoolFallback();
  }));
  $("#calendar-grid").addEventListener("click", (event) => { const day = event.target.closest("[data-date]"); if (day) { state.selectedDate = parseDateKey(day.dataset.date); renderCalendar(); } });
  document.addEventListener("click", async (event) => {
    const target = event.target.closest("button, [data-view-link]");
    if (!target) return;
    if (target.dataset.viewLink) { showView(target.dataset.viewLink); return; }
    if (target.dataset.aulaTab !== undefined) { state.aulaTab = target.dataset.aulaTab; renderAula(); return; }
    if (target.dataset.aulaOpen) openAulaThread(target.dataset.aulaOpen);
    if (target.dataset.aulaStar) setAulaFlag(target.dataset.aulaStar, target.dataset.aulaId, "star", target.classList.contains("active") ? false : true);
    if (target.dataset.aulaRead) setAulaFlag(target.dataset.aulaRead, target.dataset.aulaId, "read", target.dataset.aulaValue === "true");
    if (target.dataset.editSource) openCalendarModal(findResource("source", target.dataset.editSource));
    if (target.dataset.deleteSource) deleteResource(`/api/calendars/${target.dataset.deleteSource}`, " Vil du fjerne denne kalender?");
    if (target.dataset.syncSource) synchroniseSingle(target.dataset.syncSource);
    if (target.dataset.editBirthday) openBirthdayModal(findResource("birthday", target.dataset.editBirthday));
    if (target.dataset.deleteBirthday) deleteResource(`/api/birthdays/${target.dataset.deleteBirthday}`, "Vil du slette denne fødselsdag?");
    if (target.dataset.editFrame) openFrameModal(findResource("frame", target.dataset.editFrame));
    if (target.dataset.deleteFrame) deleteResource(`/api/frames/${target.dataset.deleteFrame}`, "Vil du slette denne widget?");
    if (target.dataset.editMember) openMemberModal(findResource("member", target.dataset.editMember));
    if (target.dataset.deleteMember) deleteResource(`/api/members/${target.dataset.deleteMember}`, "Vil du slette dette familiemedlem?");
    if (target.dataset.editCamera) openCameraModal(state.cameras.find((camera) => String(camera.id) === String(target.dataset.editCamera)));
    if (target.dataset.deleteCamera) deleteCamera(target.dataset.deleteCamera);
    if (target.dataset.testCamera) testCamera(target.dataset.testCamera);
    if (target.dataset.liveCamera) toggleCameraLive(target.dataset.liveCamera);
    if (target.dataset.editCheck) openChecklistItemModal(state.summary.checklist.find((item) => String(item.id) === String(target.dataset.editCheck)));
    if (target.dataset.deleteCheck) deleteChecklistItem(target.dataset.deleteCheck, state.summary.checklist.find((item) => String(item.id) === String(target.dataset.deleteCheck))?.source === "icloud");
    if (target.dataset.deleteReminder) deleteEventReminder(target.dataset.deleteReminder);
    if (target.dataset.toggleReminder) toggleEventReminder(target.dataset.toggleReminder);
    if (target.dataset.editChore) openChoreModal(findChore(target.dataset.editChore)?.chore || null);
    if (target.dataset.addChore !== undefined) openChoreModal();
    if (target.dataset.addChoreMember !== undefined) openChoreModal(null, target.dataset.addChoreMember);
    if (target.dataset.choreTemplate !== undefined) createChoreTemplate();
    if (target.dataset.reloadChores !== undefined) loadChores();
  });
  modalRoot.addEventListener("click", (event) => { if (event.target === modalRoot || event.target.closest("[data-close-modal]")) closeModal(); });
  const detectPopup = $("#detect-popup");
  detectPopup.addEventListener("click", (event) => {
    if (event.target.closest(".detect-card")) return;
    dismissDetectPopup();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!$("#detect-popup").hidden) { dismissDetectPopup(); return; }
    if (!modalRoot.hidden) closeModal();
    closeNavMore();
  });
  window.addEventListener("online", () => loadSummary(true));
  window.addEventListener("offline", () => setConnection(false, "Offline"));
}

/// En forældet index.html kan pege på en gammel app.js, som så skriver ind i
/// elementer, der ikke længere findes, og appen dør ved login. Derfor tjekker
/// vi at den kørende build passer med serverens, og genindlæser hvis ikke.
async function verifyBuild() {
  if (!window.__FD_BUILD__) return;
  let serverBuild = "";
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (!response.ok) return;
    serverBuild = ((await response.json()) || {}).build || "";
  } catch {
    return;
  }
  if (!serverBuild || serverBuild === window.__FD_BUILD__) {
    sessionStorage.removeItem("fd-stale-build");
    return;
  }
  const key = `fd-stale-build:${serverBuild}:${window.__FD_BUILD__}`;
  if (sessionStorage.getItem("fd-stale-build") === key) return;
  sessionStorage.setItem("fd-stale-build", key);
  location.reload();
}

async function init() {
  await verifyBuild();
  bindEvents();
  showView(state.activeView);
  try {
    const status = await api("/api/auth/status");
    if (!status.authenticated) { showLogin(); return; }
    await loadSummary();
  } catch (error) {
    // Kun en bekræftet ugyldig session må vise loginskærmen.
    if (!(await sessionStillValid())) showLogin();
    else setConnection(false, "Kunne ikke opdatere");
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

init();
