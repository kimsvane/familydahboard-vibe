'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { DEFAULTS } = require('../src/power/policy');
const displayctl = require('../src/displayctl');

function tempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fd-displayctl-'));
  return {
    home: path.join(root, 'home'),
    env: {
      XDG_CONFIG_HOME: path.join(root, 'config'),
      XDG_STATE_HOME: path.join(root, 'state'),
    },
  };
}

function settings(overrides = {}) {
  return { ...DEFAULTS, ...overrides };
}

test('Python-ugedage oversættes fra JavaScript-dage', () => {
  assert.equal(displayctl.pythonDay(0), 6); // søndag
  assert.equal(displayctl.pythonDay(1), 0); // mandag
  assert.equal(displayctl.pythonDay(6), 5); // lørdag
  assert.equal(displayctl.pythonDay(7), null);
  assert.equal(displayctl.pythonDay('x'), null);
});

test('altid-tændt slår tidsplan, dvale og præsens fra', () => {
  const overrides = displayctl.overridesFor(settings({ mode: 'always' }));
  assert.equal(overrides.schedule.enabled, false);
  assert.equal(overrides.presence.provider, 'none');
  assert.equal(overrides.brightness.enabled, true);
  // "Altid tændt" må ikke blive slukket af en gammel dvaleindstilling.
  assert.ok(overrides.presence.absent_blank_after_s > 365 * 24 * 3600);
  assert.ok(overrides.presence.absent_dim_after_s > 365 * 24 * 3600);
});

test('tidsplan oversættes med rigtige ugedage og tider', () => {
  const overrides = displayctl.overridesFor(settings({
    mode: 'schedule',
    schedule: { enabled: true, from: '07:15', to: '21:45', days: [1, 2, 3, 4, 5] },
  }));
  assert.equal(overrides.schedule.enabled, true);
  assert.equal(overrides.schedule.on_at, '07:15');
  assert.equal(overrides.schedule.off_at, '21:45');
  assert.deepEqual(overrides.schedule.days, [0, 1, 2, 3, 4]);
});

test('præsenstilstand sender MQTT-valget videre', () => {
  const overrides = displayctl.overridesFor(settings({
    mode: 'presence',
    presence: { ...DEFAULTS.presence, provider: 'mqtt', mqtt: { host: 'ha.local', topic: 'hjem/køkken', username: 'kiosk', password: 'hemmelig' } },
  }));
  assert.equal(overrides.presence.provider, 'mqtt');
  assert.equal(overrides['presence.mqtt'].host, 'ha.local');
  assert.equal(overrides['presence.mqtt'].topic, 'hjem/køkken');
  assert.equal(overrides['presence.mqtt'].password, 'hemmelig');
});

test('nul minutters dvale betyder aldrig i displayctl', () => {
  const overrides = displayctl.overridesFor(settings({
    presence: { ...DEFAULTS.presence, sleepAfterIdleMinutes: 0 },
  }));
  assert.ok(overrides.presence.absent_blank_after_s > 365 * 24 * 3600);
  assert.ok(overrides.presence.absent_dim_after_s > 365 * 24 * 3600);
});

test('dvale-minutter bliver til sekunder med dæmpning først', () => {
  const overrides = displayctl.overridesFor(settings({
    mode: 'schedule',
    presence: { ...DEFAULTS.presence, sleepAfterIdleMinutes: 40 },
  }));
  assert.equal(overrides.presence.absent_blank_after_s, 2400);
  assert.equal(overrides.presence.absent_dim_after_s, 600);
});

test('sikker tilstand og manuel mindstelysstyrke følger med', () => {
  const overrides = displayctl.overridesFor(settings({
    general: { safeMode: true },
    brightness: { ...DEFAULTS.brightness, auto: false, minPercent: 30 },
  }));
  assert.equal(overrides.general.safe_mode, true);
  assert.equal(overrides.brightness.enabled, false);
  assert.equal(overrides.brightness.min_pct, 30);
});

test('gemte overrides kan læses og overskrives', () => {
  const { env, home } = tempEnv();
  assert.equal(displayctl.applySettings(settings({ mode: 'schedule' }), { env, home }), true);
  const file = displayctl.overridesPath(env, home);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.schedule.enabled, true);
  assert.equal(displayctl.applySettings(settings({ mode: 'always' }), { env, home }), true);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).schedule.enabled, false);
});

test('wake og blank skriver tidsstempler uden at overskrive hinanden', () => {
  const { env, home } = tempEnv();
  assert.equal(displayctl.request('wake', { env, home }), true);
  assert.equal(displayctl.request('blank', { env, home }), true);
  const data = JSON.parse(fs.readFileSync(displayctl.requestsPath(env, home), 'utf8'));
  assert.ok(data.wake > 0);
  assert.ok(data.blank > 0);
  assert.equal(displayctl.request('explode', { env, home }), false);
});

test('statusfilen læses med alder', () => {
  const { env, home } = tempEnv();
  const file = displayctl.statusPath(env, home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const now = Math.floor(Date.now() / 1000);
  fs.writeFileSync(file, JSON.stringify({ ts: now - 3, state: 'active', blanked: false }));
  const status = displayctl.readStatus({ env, home });
  assert.equal(status.state, 'active');
  assert.ok(status.ageSeconds >= 3);
  assert.equal(displayctl.readStatus({ env: { XDG_STATE_HOME: '/nonexistent' }, home }), null);
});

test('isInstalled kræver en displayctl-konfiguration', () => {
  const { env, home } = tempEnv();
  assert.equal(displayctl.isInstalled(env, home), false);
  const file = path.join(displayctl.configDirectory(env, home), 'config.toml');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  assert.equal(displayctl.isInstalled(env, home), true);
});
