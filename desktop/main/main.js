'use strict';

const path = require('node:path');
const fs = require('node:fs');
const {
  app, BrowserWindow, Menu, dialog, Notification, Tray, clipboard, ipcMain, nativeImage, net, protocol, screen, session, shell,
} = require('electron');
const { Backend } = require('./backend');
const { BridgeClient } = require('./bridge-client');
const { Prefs } = require('./prefs');
const security = require('./security');
const validate = require('./validate');
const { createUpdater } = require('./updater');
const { TikTokService } = require('./tiktok');
const { TikTokBrowser } = require('./tiktok-browser');
const hyprland = require('./hyprland');

const RENDERER = path.join(__dirname, '..', 'renderer');
// The settings, profiles and logs are the PyQt app's folder, so both builds share them. Named by the old product name.
if (!process.env.IGNITE_CONFIG_DIR) app.setPath('userData', path.join(app.getPath('appData'), 'Ignite'));
const REPO_ROOT = path.join(__dirname, '..', '..');
const BATCH_MS = 60; // Chat can arrive many times a second: the window gets it a few times a second instead.
const CHAT_KEPT = 500; // As many chat lines as the window keeps (renderer/js/store.js).

protocol.registerSchemesAsPrivileged([{ scheme: 'ignite-image', privileges: { secure: true, standard: true } }]);

let win = null;
let popout = null;
let tray = null;
let quitting = false;
let client = null;
let following = false;
let latest = null; // The most recent full state: what the menu and tray decide from.
let chatHistory = []; // The recent chat lines. The core sends them once, so a pop-out opened later starts from these.
let pending = [];
let flushTimer = null;
let windowLoaded = false; // Until the window has loaded, what the core reports waits for it (the core starts first).
let prefs = null;
let updater = null; // Only in the installed app: electron-updater has nothing to check from source.
const tiktokBrowser = new TikTokBrowser({ electron: { app, BrowserWindow, session }, log: (message) => log(message) });
const tiktok = new TikTokService({ log: (message) => log(message), browser: tiktokBrowser });
const backend = new Backend({
  packaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  repoRoot: REPO_ROOT,
  env: () => tiktok.env(),
});

function log(message) {
  try {
    const dir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'desktop.log');
    if (fs.existsSync(file) && fs.statSync(file).size > 1_000_000) fs.renameSync(file, file + '.1');
    fs.appendFileSync(file, `${new Date().toISOString()} ${message}\n`);
  } catch {
    /* logging must never break the app */
  }
}

// Messages for the window.

function send(message) {
  pending.push(message);
  if (!flushTimer) flushTimer = setTimeout(flush, BATCH_MS);
}

function flush() {
  flushTimer = null;
  if (!windowLoaded && !quitting) return; // Sent once the window has loaded (see createWindow).
  const batch = pending;
  pending = [];
  for (const target of [win, popout]) {
    if (target && !target.isDestroyed()) target.webContents.send('ignite:events', batch);
  }
}

/** electron-updater, loaded only when it is needed: it is slow to load and most starts never use it. */
function autoUpdater() {
  return require('electron-updater').autoUpdater;
}

function onEvent(message) {
  if (message.t === 'state') latest = message.d;
  else if (message.t === 'patch' && latest) latest[message.k] = message.d;
  else if (message.t === 'chat_history') chatHistory = message.d.slice(-CHAT_KEPT);
  else if (message.t === 'chat') chatHistory = [...chatHistory.slice(-(CHAT_KEPT - 1)), message.d];
  else if (message.t === 'notice' && message.d.level === 'error' && !(win && win.isFocused())) {
    if (Notification.isSupported()) new Notification({ title: 'Ignite', body: message.d.text }).show();
  }
  if (message.t === 'state' || (message.t === 'patch' && TRAY_KEYS.has(message.k))) refreshTray();
  send(message);
}

const TRAY_KEYS = new Set(['live', 'panic', 'tts_muted', 'settings']); // What the tray menu's labels show.

function popoutLocked() {
  return !!(latest && latest.settings && latest.settings.chat_popout_locked);
}

/** Locked, the pop-out lets every click through, so it can also be unlocked from here (and the Chat page). */
function setPopoutLocked(locked) {
  try {
    core().post('/settings', { values: { chat_popout_locked: locked } }).catch((error) => log(`Pop-out lock not saved: ${error.message}`));
  } catch (error) {
    log(`Pop-out lock not saved: ${error.message}`);
  }
}

/** The core's command, or nothing when the core is not running: a tray click must never break the app. */
function command(name, args = {}) {
  try {
    core().post('/command', { name, args }).catch((error) => log(`Command ${name} failed: ${error.message}`));
  } catch (error) {
    log(`Command ${name} not sent: ${error.message}`);
  }
}

// The tray menu: the go-live essentials, as the PyQt tray had them. Its labels follow the state.

function refreshTray() {
  if (!tray || !latest) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: win && win.isVisible() ? 'Hide Ignite' : 'Show Ignite', click: toggleWindow },
    { type: 'separator' },
    { label: latest.live ? 'Stop streaming' : 'Start streaming', click: () => command('toggle_stream') },
    { label: 'Start or stop recording', click: () => command('toggle_record') },
    { label: 'Save replay', click: () => command('save_replay') },
    { type: 'separator' },
    { label: 'Pop-out chat', click: () => openPopout() },
    { label: popoutLocked() ? 'Unlock pop-out chat' : 'Lock pop-out chat', click: () => setPopoutLocked(!popoutLocked()) },
    { label: latest.tts_muted ? 'Unmute text to speech' : 'Mute text to speech', click: () => command('mute_tts', { muted: !latest.tts_muted }) },
    { label: latest.panic ? 'End panic mode' : 'Panic', click: () => command(latest.panic ? 'resume' : 'panic') },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function toggleWindow() {
  if (win && win.isVisible()) win.hide();
  else showWindow();
}

// The core and the stream of what it reports.

async function follow(current) {
  if (following) return;
  following = true;
  try {
    while (client === current && !current.closed) {
      let opened = false;
      await current.follow(onEvent, () => {
        opened = true;
        send({ t: 'backend', d: { state: 'ready' } });
      });
      if (client !== current || current.closed) break;
      if (opened) send({ t: 'backend', d: { state: 'reconnecting' } });
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  } finally {
    following = false;
  }
}

backend.on('ready', ({ port, token }) => {
  if (client) client.close();
  client = new BridgeClient({ port, token });
  follow(client);
});
backend.on('state', (state) => {
  if (state.state !== 'stopped') send({ t: 'backend', d: state });
  if (state.state === 'restarting' || state.state === 'failed') {
    if (client) client.close();
    client = null;
  }
});
backend.on('log', log);
backend.on('show', () => app.whenReady().then(showWindow)); // The core starts before the app is ready.
backend.on('already-running', () => {
  dialog.showErrorBox('Ignite is already open', 'Ignite is already running on this computer, so it has been brought to the front.');
  quitting = true;
  app.exit(0);
});

function core() {
  if (!client) throw new Error('Ignite is still starting. Try again in a moment.');
  return client;
}

// Window, tray, menu.

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window.json');
}

function loadWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    if ([s.width, s.height].every((n) => Number.isInteger(n) && n >= 600 && n <= 10000)) return s;
  } catch {
    /* first run */
  }
  return { width: 1440, height: 900 };
}

function saveWindowState() {
  if (!win || win.isDestroyed() || win.isMinimized()) return;
  const bounds = win.getNormalBounds();
  try {
    fs.writeFileSync(windowStatePath(), JSON.stringify({ ...bounds, maximized: win.isMaximized() }));
  } catch {
    /* not worth interrupting anything */
  }
}

function createWindow() {
  const state = loadWindowState();
  win = new BrowserWindow({
    ...state,
    minWidth: 960,
    minHeight: 600,
    // Glass: the system blurs what is behind the window (Windows acrylic, macOS vibrancy). Classic paints its own background.
    backgroundColor: process.platform === 'linux' ? '#0B0D12' : '#00000000',
    ...(process.platform === 'win32' ? { backgroundMaterial: 'acrylic' } : {}),
    ...(process.platform === 'darwin' ? { vibrancy: 'under-window', visualEffectState: 'active' } : {}),
    title: 'Ignite',
    icon: iconPath(),
    show: false,
    // Our own title bar; the system's window buttons stay (on Windows and Linux they sit over the right of it).
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'darwin' ? {} : { titleBarOverlay: { color: '#00000000', symbolColor: '#F1F3F9', height: 44 } }),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required', // Songs start by themselves, as they do in OBS.
    },
  });
  if (state.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.webContents.once('did-finish-load', () => {
    windowLoaded = true;
    if (pending.length && !flushTimer) flush();
  });
  win.loadFile(path.join(RENDERER, 'index.html'));
  win.on('close', (event) => {
    saveWindowState();
    const toTray = latest && latest.settings && latest.settings.close_to_tray && tray;
    if (!quitting && toTray) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => {
    win = null;
    closePopout(); // Without it the pop-out could be the only window left, with no way back to the main one.
    if (!quitting && !tray) app.quit(); // The hidden TikTok chat window must not keep Ignite running.
  });
  // The window shows the app and nothing else: no navigation away, no new windows.
  win.webContents.on('will-navigate', (event, url) => {
    if (!security.isAppUrl(url, RENDERER)) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function iconPath() {
  const file = path.join(__dirname, '..', 'build', 'icon.png');
  return fs.existsSync(file) ? file : undefined;
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// The chat pop-out: a small, frameless, see-through window that can sit on top of a game, dragged by its own
// header and resized from its corner. Locked, it is click-through, so every click reaches what is behind it.

function popoutStatePath() {
  return path.join(app.getPath('userData'), 'popout.json');
}

function loadPopoutState() {
  try {
    const s = JSON.parse(fs.readFileSync(popoutStatePath(), 'utf8'));
    if ([s.width, s.height].every((n) => Number.isInteger(n) && n >= 200 && n <= 4000)) return s;
  } catch {
    /* never opened before */
  }
  return { width: 380, height: 600 };
}

function savePopoutState() {
  if (!popout || popout.isDestroyed()) return;
  try {
    fs.writeFileSync(popoutStatePath(), JSON.stringify(popout.getBounds()));
  } catch {
    /* not worth interrupting anything */
  }
}

// Locked, clicks go through the window, except over its header, so the lock and close buttons stay usable. The
// main process follows the cursor for this, not the page: the page answers too late for a quick click, so the
// header has to be ready before the pointer gets there.
const HEADER = { left: 8, right: 8, top: 4, bottom: 48 }; // The header's box inside the window, in pixels, with slack.

function followCursor(win) {
  clearInterval(win.igniteTimer);
  win.igniteTimer = null;
  if (!win.igniteLocked) {
    if (!win.isDestroyed()) win.setIgnoreMouseEvents(false);
    return;
  }
  let over = false;
  const tick = () => {
    if (win.isDestroyed()) { clearInterval(win.igniteTimer); return; }
    const point = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const inside = point.x >= b.x + HEADER.left && point.x < b.x + b.width - HEADER.right
      && point.y >= b.y + HEADER.top && point.y < b.y + HEADER.bottom;
    if (inside !== over) {
      over = inside;
      win.setIgnoreMouseEvents(!inside, { forward: true });
    }
  };
  win.setIgnoreMouseEvents(true, { forward: true });
  tick();
  win.igniteTimer = setInterval(tick, 16);
}

function openPopout() {
  if (popout && !popout.isDestroyed()) {
    popout.show();
    popout.focus();
    return;
  }
  const state = loadPopoutState();
  const placed = hyprland.preparePopout(state);
  popout = new BrowserWindow({
    ...state,
    minWidth: 260,
    minHeight: 240,
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    resizable: true,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    title: 'Ignite Chat',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });
  // Topmost at the highest level, so it stays above windowed (borderless) fullscreen games and other apps.
  // Exclusive fullscreen takes over the screen from every window, so nothing can be drawn over it.
  popout.setAlwaysOnTop(true, 'screen-saver');
  popout.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const shown = popout;
  popout.once('ready-to-show', () => placed.then((finish) => {
    if (shown.isDestroyed()) return;
    shown.show();
    finish();
  }));
  // The chat so far. Lines still waiting in the batch go first: the history already holds them and replaces them.
  popout.webContents.on('did-finish-load', () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flush();
    }
    shown.webContents.send('ignite:events', [{ t: 'chat_history', d: chatHistory }]);
  });
  popout.loadFile(path.join(RENDERER, 'popout.html'));
  popout.webContents.on('will-navigate', (event, url) => {
    if (!security.isAppUrl(url, RENDERER)) event.preventDefault();
  });
  popout.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  popout.on('close', savePopoutState);
  popout.on('closed', () => {
    clearInterval(popout.igniteTimer);
    popout = null;
    send({ t: 'popout', d: { open: false } });
  });
  send({ t: 'popout', d: { open: true } });
}

function closePopout() {
  if (popout && !popout.isDestroyed()) popout.close();
}

function createTray() {
  const icon = iconPath();
  if (!icon) return;
  try {
    tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }));
  } catch {
    tray = null; // No system tray here (some Linux desktops): closing the window then quits.
    return;
  }
  tray.setToolTip('Ignite');
  refreshTray();
  tray.on('click', toggleWindow);
}

function createMenu() {
  const go = (page) => () => { showWindow(); send({ t: 'navigate', d: page }); };
  const template = [
    { label: 'Ignite', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    {
      label: 'View',
      submenu: [
        // Ctrl+1 to Ctrl+5 follow the sidebar, which you can rearrange: the window handles them, not this menu.
        { label: 'Home', click: go('home') },
        { label: 'Chat', click: go('chat') },
        { label: 'Music', click: go('music') },
        { label: 'Overlays', click: go('overlays') },
        { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: go('preferences') },
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools' }, { role: 'reload' }]),
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Setup guide', accelerator: 'F1', click: go('setup') },
        { label: 'Check for Updates', click: () => checkForUpdates() },
        { label: 'Open Log Folder', click: openLogFolder },
        { type: 'separator' },
        { role: 'about' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Messages from the window: each is checked before it does anything.

function guarded(event, fn) {
  if (!event.senderFrame || !security.isAppUrl(event.senderFrame.url, RENDERER)) throw new Error('Not allowed.');
  return fn();
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return await guarded(event, () => fn(...args));
    } catch (error) {
      if (error instanceof validate.InvalidMessage) throw new Error('That request was not valid.');
      throw new Error(error.message || 'That did not work. Try again.');
    }
  });
}

/** Like `handle`, but `fn` also gets the window that called it (the few things that act on one window, not core). */
function handleOnWindow(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try {
      return await guarded(event, () => fn(BrowserWindow.fromWebContents(event.sender), ...args));
    } catch (error) {
      throw new Error(error.message || 'That did not work. Try again.');
    }
  });
}

function registerIpc() {
  handle('ignite:state', async () => {
    latest = await core().get('/state');
    return updater ? { ...latest, update: updater.state } : latest; // The window may reload: it needs the update too.
  });
  handle('ignite:update', async (action) => {
    if (!updater) throw new Error('Updates are only available in the installed Ignite.');
    if (action === 'check') updater.check(true);
    else if (action === 'download') updater.download();
    else if (action === 'restart') {
      if (!updater.installNow()) throw new Error('No update is ready yet.');
      quitting = true;
      await stopEverything();
      handOverToInstaller(true);
    } else throw new validate.InvalidMessage('bad update action');
    return true;
  });
  handle('ignite:save-text', async (request) => {
    const name = validate.text(request && request.name, 120).replace(/[\/:*?"<>|]/g, '_');
    const text = validate.text(request && request.text, 2_000_000);
    const ext = (path.extname(name).replace('.', '') || 'txt').toLowerCase();
    const result = await dialog.showSaveDialog(win || undefined, {
      defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (result.canceled || !result.filePath) return null;
    await fs.promises.writeFile(result.filePath, text, 'utf8');
    return path.basename(result.filePath);
  });
  handle('ignite:open-text', async () => {
    const result = await dialog.showOpenDialog(win || undefined, {
      properties: ['openFile'], filters: [{ name: 'Ignite file', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const file = result.filePaths[0];
    if ((await fs.promises.stat(file)).size > 2_000_000) throw new Error("That file is too big to be an Ignite file.");
    return fs.promises.readFile(file, 'utf8');
  });
  handle('ignite:feedback', async () => {
    const result = await core().post('/query', { name: 'feedback_link', args: {} });
    const url = result && result.data && result.data.url;
    if (!url || !security.isOpenableUrl(url)) throw new Error('Feedback is not available in this version.');
    await shell.openExternal(url);
    return true;
  });
  handle('ignite:open-logs', () => {
    openLogFolder();
    return true;
  });
  handle('ignite:command', (message) => core().post('/command', validate.request(message)));
  handle('ignite:call', (message) => core().post('/call', validate.request(message)));
  handle('ignite:query', (message) => core().post('/query', validate.request(message)));
  handle('ignite:settings', (message) => core().post('/settings', validate.settingsChange(message)));
  handle('ignite:copy', (value) => {
    clipboard.writeText(validate.text(value, 4000));
    return true;
  });
  handle('ignite:external', async (target) => {
    let url = null;
    if (typeof target === 'string') url = security.externalUrl(target);
    else if (target && typeof target.overlay === 'string' && latest && latest.links && latest.links[target.overlay]) {
      url = latest.links[target.overlay].url;
    }
    if (!url || !security.isOpenableUrl(url)) throw new Error('That link cannot be opened.');
    await shell.openExternal(url);
    return true;
  });
  handle('ignite:prefs-get', (key) => prefs.get(validate.prefKey(key)));
  handle('ignite:prefs-set', ({ key, value } = {}) => {
    prefs.set(key, validate.pref(key, value));
    return true;
  });
  handle('ignite:info', () => ({
    version: app.getVersion(), platform: process.platform, electron: process.versions.electron,
  }));
  handle('ignite:look', (look) => {
    if (look !== 'glass' && look !== 'classic') throw new validate.InvalidMessage('bad look');
    if (!win) return false;
    if (process.platform === 'win32') win.setBackgroundMaterial(look === 'glass' ? 'acrylic' : 'none');
    if (process.platform === 'darwin') win.setVibrancy(look === 'glass' ? 'under-window' : null);
    return true;
  });
  handle('ignite:pick-background', async () => {
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose a background picture',
      filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    return core().post('/call', { name: 'set_background_file', args: { path: result.filePaths[0] } });
  });
  // TikTok is read from TikTok's own LIVE page (main/tiktok-browser.js). Signed in, the page reads as you.
  // The core asks the page which account it is (tiktok_account): it asks again after a sign-in or sign-out.
  const refreshAccount = () => { try { core().post('/call', { name: 'refresh_tiktok_account', args: {} }).catch(() => {}); } catch { /* Still starting: it asks once started. */ } };
  handle('ignite:tiktok-browser', async (action) => {
    if (action === 'status') return tiktokBrowser.signedIn();
    if (action === 'sign-in') {
      const signedIn = await tiktokBrowser.signIn();
      if (signedIn) tiktokBrowser.reloadReaders();
      refreshAccount();
      return signedIn;
    }
    if (action === 'sign-out') {
      await tiktokBrowser.signOut();
      refreshAccount();
      return false;
    }
    if (action === 'show') return tiktokBrowser.showPage();
    throw new validate.InvalidMessage('bad TikTok browser action');
  });
  handle('ignite:retry-core', () => {
    backend.retry();
    return true;
  });
  handle('ignite:popout-open', () => {
    openPopout();
    return true;
  });
  handleOnWindow('ignite:popout-close', (target) => {
    if (target) target.close();
    return true;
  });
  handleOnWindow('ignite:popout-lock', (target, locked) => {
    if (!target) return false;
    target.igniteLocked = locked === true;
    followCursor(target);
    return true;
  });
}

// Updates: only the installed app updates itself (see main/updater.js). From source, they say so.

function startUpdates() {
  if (!app.isPackaged) return;
  updater = createUpdater({
    autoUpdater: autoUpdater(),
    currentVersion: app.getVersion(),
    autoEnabled: () => !!(latest && latest.settings && latest.settings.auto_update),
    onState: (state) => send({ t: 'patch', k: 'update', d: state }),
    notify: (level, text) => send({ t: 'notice', d: { level, text } }),
    log,
  });
  updater.start();
}

function checkForUpdates() {
  if (updater) updater.check(true);
  else dialog.showMessageBox({ type: 'info', title: 'Ignite', message: 'Updates are only available in the installed Ignite.' });
}

/** Stops the chat pop-out and the core. Resolves once the core has stopped. */
function stopEverything() {
  closePopout();
  if (client) client.close();
  return backend.stop().finally(() => { tiktok.close(); tiktokBrowser.close(); });
}

/** Hands over to the downloaded update. The caller has stopped the core already, so nothing stays locked. */
function handOverToInstaller(relaunch) {
  autoUpdater().quitAndInstall(true, relaunch);
  setTimeout(() => app.exit(0), 10_000); // If the installer did not start, Ignite must still close.
}

function openLogFolder() {
  const dir = path.join(app.getPath('userData'), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  shell.openPath(dir);
}

// Start up and shut down.

function pictures() {
  protocol.handle('ignite-image', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname === 'bg') return await core().request('GET', `/bg-file${url.search}`); // A dashboard background picture (?name= picks one of yours).
      const remote = url.searchParams.get('url') || '';
      const kind = url.searchParams.get('kind') || '';
      return await core().request('GET', `/image?url=${encodeURIComponent(remote)}${kind ? `&kind=${kind}` : ''}`);
    } catch {
      return new Response('', { status: 404 });
    }
  });
}

function hardenSession() {
  const ses = session.defaultSession;
  const policy = security.contentSecurityPolicy();
  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    if (details.url.startsWith('file:')) headers['Content-Security-Policy'] = [policy];
    callback({ responseHeaders: headers });
  });
  // Every permission is refused but one: the main window capturing its own sound (the request is just below).
  ses.setPermissionRequestHandler((wc, permission, callback, details) => callback(permission === 'display-capture'
    && !!win && !win.isDestroyed() && wc === win.webContents && !!details && details.isMainFrame === true
    && security.isAppUrl(details.requestingUrl, RENDERER)));
  ses.setPermissionCheckHandler(() => false);
  // The overlays' visualizer moves to Ignite's own sound (the song in its player): the main window may capture its own
  // audio, which keeps playing as it is heard (local echo). Nothing else on the computer is captured; anything else asking is refused.
  ses.setDisplayMediaRequestHandler((request, callback) => {
    const own = win && !win.isDestroyed() ? win.webContents.mainFrame : null;
    const frame = request.frame;
    if (!own || !frame || frame.processId !== own.processId || frame.routingId !== own.routingId
      || !security.isAppUrl(frame.url, RENDERER) || !request.audioRequested) {
      callback(null);
      return;
    }
    callback({ video: own, audio: own, enableLocalEcho: true });
  });
}

// Hyprland gives a window the pointer even when it asks to let clicks through, so a locked pop-out chat would still
// catch the game's clicks. Under XWayland they go through, so on Hyprland Ignite runs there. The platform is chosen
// before this script runs, so Ignite starts again with it (an AppImage from its file: its mount goes when this exits).
if (hyprland.preferX11(process.env, process.argv)) {
  const args = [...process.argv.slice(1), '--ozone-platform=x11'];
  if (process.env.APPIMAGE) {
    // Not app.relaunch: Chromium starts that with no_new_privs, and then the AppImage can't mount (fusermount is setuid).
    require('node:child_process').spawn(process.env.APPIMAGE, args, { detached: true, stdio: 'ignore' }).unref();
  } else {
    app.relaunch({ args });
  }
  app.exit(0);
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  // The core is the slowest part to start: it starts while Electron gets ready and the window loads, as soon as the
  // TikTok chat service it reads from is listening (a moment).
  tiktok.listen().catch((error) => log(`TikTok chat service did not start: ${error.message}`)).finally(() => backend.start());
  app.whenReady().then(() => {
    prefs = new Prefs(path.join(app.getPath('userData'), 'prefs.json'));
    hardenSession();
    pictures();
    registerIpc();
    createMenu();
    createTray();
    createWindow();
    startUpdates();
  });
  app.on('window-all-closed', () => {
    if (quitting || !tray) app.quit();
  });
  app.on('activate', showWindow);
  app.on('before-quit', (event) => {
    if (quitting) return;
    quitting = true;
    event.preventDefault();
    stopEverything().finally(() => {
      if (updater && updater.installOnQuit()) handOverToInstaller(false);
      else app.exit(0);
    });
  });
}
