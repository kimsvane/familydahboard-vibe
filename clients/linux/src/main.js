'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, powerSaveBlocker, screen, session } = require('electron');
const { checkServer } = require('./connection');
const { readSettings, readWallSettings, writeSettings, writeWallSettings } = require('./settings');
const { normalizeServerUrl, originOf } = require('./url');
const { CameraPresence } = require('./cameras/presence');
const { DEFAULTS } = require('./power/policy');
const { WallSupervisor } = require('./power/supervisor');
const screenControl = require('./power/screen');
const iio = require('./sensors/iio');
const displayctl = require('./displayctl');
const ticker = require('./ticker');

const uiDirectory = path.join(__dirname, '..', 'ui');
let mainWindow = null;
let controlWindow = null;
let handleWindow = null;
let settings = null;
let wallSettings = DEFAULTS;
let configurationError = '';
let mode = 'starting';
let retryTimer = null;
let isQuitting = false;
let supervisor = null;
let powerSaveBlockerId = null;
let displayBlockerId = null;
let cameraPresence = null;
let lastWakeRequestAt = 0;

app.setName('family-dashboard-kiosk');

// The dashboard ticker is an infinite CSS animation. On the Surface Pro 4 it
// kept the compositor redrawing every frame: kwin_wayland and the Electron GPU
// process each burned a quarter of a core, 24/7. web/styles.css already turns
// the ticker off under prefers-reduced-motion, so ask Chromium to report that
// preference. The dashboard stays fully functional and the GPU goes idle.
app.commandLine.appendSwitch('force-prefers-reduced-motion');

const userDataDirectoryPath = path.join(app.getPath('appData'), 'family-dashboard-kiosk');
fs.mkdirSync(userDataDirectoryPath, { recursive: true, mode: 0o700 });
app.setPath('userData', userDataDirectoryPath);

function userDataDirectory() {
  return app.getPath('userData');
}

function screenControlBrightness() {
  return screenControl.readBrightness();
}

function loadConfiguration() {
  try {
    settings = readSettings(userDataDirectory());
    configurationError = '';
  } catch (error) {
    settings = null;
    configurationError = error.message;
  }
  wallSettings = readWallSettings(userDataDirectory(), DEFAULTS);
}

function stateForRenderer() {
  return {
    configured: Boolean(settings),
    serverUrl: settings?.serverUrl || '',
    configurationError,
    version: app.getVersion(),
    displayctl: displayctl.isInstalled(),
  };
}

/// Læg den valgte ticker-adfærd ind i dashboard-siden. Funktionen kaldes
/// både efter navigation og når brugeren gemmer nye skærmindstillinger.
function applyTicker() {
  if (!mainWindow || mainWindow.isDestroyed() || mode !== 'remote') return;
  ticker.apply(mainWindow.webContents, ticker.modeOf(wallSettings)).catch(() => {});
}

function clearRetry() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function positionHandle() {
  if (!handleWindow || handleWindow.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  const display = screen.getDisplayMatching(mainWindow.getBounds());
  const area = display.workArea;
  const size = handleWindow.getBounds();
  const margin = 6;
  handleWindow.setBounds({
    x: Math.max(area.x, area.x + area.width - size.width - margin),
    y: Math.max(area.y, area.y + area.height - size.height - margin),
    width: size.width,
    height: size.height,
  });
  handleWindow.setAlwaysOnTop(true, 'screen-saver');
}

function showHandle() {
  if (!handleWindow || handleWindow.isDestroyed() || !settings || mode !== 'remote') {
    return;
  }
  positionHandle();
  if (!handleWindow.isVisible()) {
    handleWindow.showInactive();
  }
}

function hideHandle() {
  if (handleWindow && !handleWindow.isDestroyed() && handleWindow.isVisible()) {
    handleWindow.hide();
  }
}

/// Skærmen kan ikke vækkes ved et tryk på selve overlay'et længere:
/// væk-vinduet viste en sort flade med en cirkel, der ikke reagerede på
/// Surface Pro 4'eren. Skærmen holdes nu simpelthen tændt, og man tænder
/// den igen via indstillingernes "Tænd nu", hvis man har slukket den.

function startSupervisor() {
  if (supervisor) {
    supervisor.stop();
  }
  // displayctl ejer lysstyrken og slukningen. Supervisoren bruges stadig til
  // at dreje skærmen og holde styr på tilstedeværelse, men dens skrivekald
  // til panelet sendes til en tom kontrol, så der ikke er to herrer om
  // lysstyrken. Uden dette skrev Electron til sysfs samtidig med, at
  // displayctl skrev til KDE's D-Bus, og de overskrev hinanden.
  const rotationOnly = {
    turnOn: () => {},
    turnOff: () => {},
    setBrightnessPercent: () => {},
    setRotation: screenControl.setRotation,
    readBrightness: screenControl.readBrightness,
    canWriteBrightness: screenControl.canWriteBrightness,
  };
  supervisor = new WallSupervisor({
    settings: wallSettings,
    screenControl: rotationOnly,
  });
  supervisor.start();
  return supervisor;
}

/// Vækker skærmen når nogen rører den. displayctl slukker panelet med DPMS,
/// men ser ikke selv input; kiosken er den eneste, der kan mærke et tryk.
function wakeFromUserInput() {
  const now = Date.now();
  if (now - lastWakeRequestAt < 3000) return;
  lastWakeRequestAt = now;
  supervisor?.registerTouch();
  if (displayctl.isInstalled()) {
    displayctl.request('wake');
  }
}

/// Vækker skærmen når Reolink registrerer en person eller et køretøj.
/// Dashboardets egen popup kan ikke ses på en slukket skærm, så denne
/// bro sikrer at skærmen er tændt inden popup'en vises.
function startCameraBridge() {
  stopCameraBridge();
  if (!settings) {
    return;
  }
  let origin;
  try {
    origin = originOf(settings.serverUrl);
  } catch {
    return;
  }
  cameraPresence = new CameraPresence({
    origin,
    leaseSeconds: Number(wallSettings?.presence?.motionLeaseSeconds ?? 60),
    // session.defaultSession.fetch deler cookies med dashboard-vinduet, så
    // broen er logget ind uden at håndtere adgangskode selv.
    fetchImpl: (url) => session.defaultSession.fetch(url, { credentials: 'include' }),
    onMotion: ({ leaseSeconds, types }) => {
      supervisor?.registerExternalPresence(leaseSeconds);
      // Kamerabroen er reel tilstedeværelse, så skærmen skal tænde med det
      // samme – også når displayctl har slukket panelet.
      if (displayctl.isInstalled()) {
        displayctl.request('wake');
      }
      log(`Kamera: ${types.join(', ')} – skærmen vækket`);
    },
    onError: (error) => log(`Kamerabro: ${error.message}`),
  });
  cameraPresence.start();
}

function stopCameraBridge() {
  if (cameraPresence) {
    cameraPresence.stop();
    cameraPresence = null;
  }
}

function createHandleWindow() {
  handleWindow = new BrowserWindow({
    width: 68,
    height: 68,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'Family Dashboard indstillinger',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  handleWindow.setAlwaysOnTop(true, 'screen-saver');
  handleWindow.loadFile(path.join(uiDirectory, 'handle.html'));
  handleWindow.once('ready-to-show', () => {
    if (mode === 'remote' && settings) {
      showHandle();
    }
  });
  handleWindow.on('closed', () => {
    handleWindow = null;
  });
}

function openControlWindow() {
  if (controlWindow && !controlWindow.isDestroyed()) {
    controlWindow.show();
    controlWindow.focus();
    return;
  }
  controlWindow = new BrowserWindow({
    width: 560,
    height: 860,
    show: false,
    parent: mainWindow || undefined,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: '#0b1020',
    title: 'Family Dashboard indstillinger',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  hideHandle();
  controlWindow.loadFile(path.join(uiDirectory, 'control.html'));
  controlWindow.once('ready-to-show', () => {
    controlWindow?.show();
    controlWindow?.focus();
  });
  controlWindow.on('closed', () => {
    controlWindow = null;
    if (mode === 'remote' && settings) {
      showHandle();
    }
  });
}

function hardenWebContents(webContents) {
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-attach-webview', (event) => event.preventDefault());
  webContents.on('will-navigate', (event, target) => {
    if (target.startsWith('file:')) {
      return;
    }
    if (settings) {
      try {
        if (originOf(target) === originOf(settings.serverUrl)) {
          return;
        }
      } catch {
        event.preventDefault();
        return;
      }
    }
    event.preventDefault();
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    frame: false,
    fullscreen: true,
    kiosk: true,
    autoHideMenuBar: true,
    backgroundColor: '#0b1020',
    title: 'Family Dashboard',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  hardenWebContents(mainWindow.webContents);
  mainWindow.setFullScreen(true);
  mainWindow.setKiosk(true);
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.setFullScreen(true);
    mainWindow?.setKiosk(true);
  });
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.on('enter-full-screen', positionHandle);
  mainWindow.webContents.on('did-finish-load', () => {
    if (mode === 'remote') {
      applyTicker();
      showHandle();
    }
  });
  // Et tryk på skærmen må vække panelet, også når det er slukket med DPMS.
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' || input.type === 'mouseDown' || input.type === 'mouseUp') {
      wakeFromUserInput();
    }
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, _description, validatedUrl, isMainFrame) => {
    if (!isMainFrame || code === -3 || validatedUrl.startsWith('file:')) {
      return;
    }
    showOffline();
  });
  mainWindow.webContents.on('render-process-gone', () => {
    if (!isQuitting) {
      clearRetry();
      retryTimer = setTimeout(() => {
        if (settings) {
          loadDashboard();
        } else {
          loadSetup();
        }
      }, 2000);
    }
  });
}

async function loadSetup() {
  clearRetry();
  mode = 'setup';
  hideHandle();
  stopCameraBridge();
  if (mainWindow && !mainWindow.isDestroyed()) {
    await mainWindow.loadFile(path.join(uiDirectory, 'setup.html'));
    mainWindow.show();
    mainWindow.setKiosk(true);
  }
}

async function loadDashboard() {
  if (!settings) {
    await loadSetup();
    return;
  }
  clearRetry();
  mode = 'remote';
  hideHandle();
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  startCameraBridge();
  try {
    await mainWindow.loadURL(settings.serverUrl);
  } catch {
    showOffline();
  }
}

function showOffline() {
  if (isQuitting || !settings || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  clearRetry();
  mode = 'offline';
  hideHandle();
  stopCameraBridge();
  mainWindow.loadFile(path.join(uiDirectory, 'offline.html')).catch(() => {});
  retryTimer = setTimeout(() => loadDashboard(), 15000);
}

function registerIpcHandlers() {
  ipcMain.handle('client:get-state', () => stateForRenderer());
  ipcMain.handle('client:test-connection', async (_event, value) => {
    try {
      return await checkServer(normalizeServerUrl(value?.serverUrl));
    } catch (error) {
      return { ok: false, message: error.message };
    }
  });
  ipcMain.handle('client:save-config', async (_event, value) => {
    settings = writeSettings(userDataDirectory(), value);
    configurationError = '';
    await loadDashboard();
    return stateForRenderer();
  });
  ipcMain.handle('client:reconnect', () => loadDashboard());
  ipcMain.handle('client:open-control', () => openControlWindow());
  ipcMain.handle('client:close-control', () => {
    if (controlWindow && !controlWindow.isDestroyed()) {
      controlWindow.close();
    }
  });
  ipcMain.handle('client:quit', () => {
    isQuitting = true;
    app.quit();
  });
  ipcMain.handle('wall:get', () => ({
    settings: wallSettings,
    status: displayctl.readStatus(),
    available: displayctl.isInstalled(),
    sensors: iio.describeSensors(),
    display: {
      brightness: screenControlBrightness(),
      writable: supervisor?.snapshot()?.sensors?.brightnessWritable ?? false,
    },
  }));
  ipcMain.handle('wall:save', (_event, value) => {
    wallSettings = writeWallSettings(userDataDirectory(), DEFAULTS, value);
    supervisor?.updateSettings(wallSettings);
    displayctl.applySettings(wallSettings);
    applyTicker();
    return wallSettings;
  });
  // Knapperne i indstillingerne skal kunne tvinge skærmen af og til,
  // uden at det ændrer den gemte tidsplan.
  ipcMain.handle('wall:screen', (_event, value) => {
    const on = value?.on === true;
    if (displayctl.isInstalled()) {
      if (on) supervisor?.registerTouch();
      return displayctl.request(on ? 'wake' : 'blank');
    }
    if (!supervisor) return false;
    if (on) {
      supervisor.setForcedOff(false);
      supervisor.registerTouch();
      return true;
    }
    supervisor.setForcedOff(true);
    return true;
  });
}

async function start() {
  await app.whenReady();
  loadConfiguration();
  // Kioskens indstillinger er den styrende sandhed: læg dem ind som
  // displayctl-overrides, så en geninstallation eller et manuelt
  // config.toml-eksperiment ikke efterlader skærmen i en anden tilstand.
  if (displayctl.isInstalled()) {
    displayctl.applySettings(wallSettings);
  }
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  registerIpcHandlers();
  createMainWindow();
  createHandleWindow();
  // Skærmen må ALDRIG slukke eller dæmpes af operativsystemets inaktivitet.
  // Kun appen selv slukker/tænder på skærmen: "Sluk nu"-knappen, bevægelse
  // eller indstillingerne (f.eks. dvale og tidsplan). Derfor reserveres både
  // system-suspension og display-idle, så PowerDevil/KDE aldrig blanker.
  powerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension');
  displayBlockerId = powerSaveBlocker.start('prevent-display-sleep');
  startSupervisor();
  screen.on('display-metrics-changed', positionHandle);
  if (settings) {
    await loadDashboard();
  } else {
    await loadSetup();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
      positionHandle();
    }
  });
  app.on('before-quit', () => {
    isQuitting = true;
    clearRetry();
    stopCameraBridge();
    supervisor?.stop();
    supervisor = null;
    if (powerSaveBlockerId !== null) {
      powerSaveBlocker.stop(powerSaveBlockerId);
      powerSaveBlockerId = null;
    }
    if (displayBlockerId !== null) {
      powerSaveBlocker.stop(displayBlockerId);
      displayBlockerId = null;
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });
  start().catch((error) => {
    configurationError = error.message;
    loadSetup();
  });
}
