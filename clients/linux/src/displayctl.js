'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { DEFAULTS } = require('./power/policy');

/// Bro til displayctl. Kiosken er eneste ejer af skærmens lysstyrke og
/// slukning: den skriver sine ønsker til displayctls overrides-fil og lader
/// daemonen føre dem ud i livet. På den måde er der kun ét sted, der rører
/// panelet, og indstillingerne overlever både genstart og geninstallation.
///
/// Filformaterne er bevidst små og deles med displayctl:
///   ~/.config/displayctl/overrides.json   (ønsker, oven på config.toml)
///   ~/.local/state/displayctl/requests.json   (wake/blank fra kiosken)
///   ~/.local/state/displayctl/status.json     (daemonens øjebliksbillede)

function configDirectory(env = process.env, home = os.homedir()) {
  const base = env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, 'displayctl');
}

function stateDirectory(env = process.env, home = os.homedir()) {
  const base = env.XDG_STATE_HOME || path.join(home, '.local', 'state');
  return path.join(base, 'displayctl');
}

function overridesPath(env, home) {
  return path.join(configDirectory(env, home), 'overrides.json');
}

function requestsPath(env, home) {
  return path.join(stateDirectory(env, home), 'requests.json');
}

function statusPath(env, home) {
  return path.join(stateDirectory(env, home), 'status.json');
}

/// displayctl bruger Python-ugedage (0 = mandag), dashboardet bruger
/// JavaScript-ugedage (0 = søndag).
function pythonDay(jsDay) {
  const value = Number(jsDay);
  if (!Number.isInteger(value) || value < 0 || value > 6) return null;
  return (value + 6) % 7;
}

function numberOr(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/// Oversæt kioskens vægindstillinger til displayctl-konfiguration.
function overridesFor(settings, defaults = DEFAULTS) {
  const base = defaults || DEFAULTS;
  const mode = settings?.mode ?? base.mode;
  const schedule = { ...base.schedule, ...(settings?.schedule || {}) };
  const presence = { ...base.presence, ...(settings?.presence || {}) };
  const brightness = { ...base.brightness, ...(settings?.brightness || {}) };
  const general = { ...base.general, ...(settings?.general || {}) };
  const mqtt = { ...(base.presence?.mqtt || {}), ...(presence.mqtt || {}) };

  const idleMinutes = numberOr(presence.sleepAfterIdleMinutes, 0);
  const hasIdle = idleMinutes > 0 && mode !== 'always';
  // 0 betyder "sluk aldrig" i kiosken, men displayctl regner sekunder og
  // ville slukke med det samme. Brug derfor et meget stort tal i stedet.
  const never = 10 * 365 * 24 * 3600;
  const blankAfter = hasIdle ? Math.round(idleMinutes * 60) : never;
  const dimAfter = hasIdle ? Math.max(30, Math.round(blankAfter / 4)) : never;

  const provider = mode === 'always' ? 'none' : (presence.provider || 'none');
  const days = Array.isArray(schedule.days) ? schedule.days : base.schedule.days;

  return {
    general: {
      safe_mode: general.safeMode === true,
    },
    brightness: {
      enabled: brightness.auto !== false,
      min_pct: numberOr(brightness.minPercent, 5),
    },
    presence: {
      provider,
      absent_dim_after_s: dimAfter,
      absent_blank_after_s: blankAfter,
      dim_factor: 0.25,
      present_confirm_s: 1,
    },
    'presence.mqtt': {
      host: String(mqtt.host || ''),
      port: numberOr(mqtt.port, 1883),
      topic: String(mqtt.topic || ''),
      payload_on: String(mqtt.payloadOn || 'ON'),
      payload_off: String(mqtt.payloadOff || 'OFF'),
      heartbeat_timeout_s: numberOr(mqtt.heartbeatTimeoutS, 60),
      username: String(mqtt.username || ''),
      password: String(mqtt.password || ''),
    },
    schedule: {
      enabled: mode === 'schedule' && schedule.enabled !== false,
      on_at: String(schedule.from || '07:00'),
      off_at: String(schedule.to || '23:00'),
      days: days.map(pythonDay).filter((day) => day !== null),
      allow_presence_wake: presence.wakeOutsideSchedule === true,
    },
  };
}

function writeJson(file, value, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.kiosk.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value)}\n`, { mode });
  fs.renameSync(temporary, file);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function isInstalled(env = process.env, home = os.homedir()) {
  return fs.existsSync(path.join(configDirectory(env, home), 'config.toml'))
    || fs.existsSync(statusPath(env, home));
}

/// Gem kioskens skærmønsker. Daemonen opdager filen inden for et sekund.
function applySettings(settings, options = {}) {
  const env = options.env || process.env;
  const home = options.home || os.homedir();
  try {
    writeJson(overridesPath(env, home), overridesFor(settings, options.defaults || DEFAULTS));
    return true;
  } catch {
    return false;
  }
}

/// Bed daemonen om at tænde eller slukke skærmen nu.
function request(kind, options = {}) {
  if (kind !== 'wake' && kind !== 'blank') return false;
  const env = options.env || process.env;
  const home = options.home || os.homedir();
  const file = requestsPath(env, home);
  const current = readJson(file) || {};
  // Strictly increasing, så to tryk i samme sekund også tæller to gange.
  const stamp = Math.max(Date.now() / 1000, numberOr(current[kind], 0) + 0.001);
  const next = { wake: numberOr(current.wake, 0), blank: numberOr(current.blank, 0), [kind]: stamp };
  try {
    writeJson(file, next);
    return true;
  } catch {
    return false;
  }
}

function readStatus(options = {}) {
  const env = options.env || process.env;
  const home = options.home || os.homedir();
  const status = readJson(statusPath(env, home));
  if (!status || typeof status !== 'object') return null;
  const ts = numberOr(status.ts, 0);
  return {
    ...status,
    ageSeconds: ts > 0 ? Math.max(0, Math.round(Date.now() / 1000 - ts)) : null,
  };
}

module.exports = {
  applySettings,
  configDirectory,
  isInstalled,
  overridesFor,
  overridesPath,
  pythonDay,
  readStatus,
  request,
  requestsPath,
  stateDirectory,
  statusPath,
};
