'use strict';
// A second reader for TikTok LIVE chat: TikTok's own LIVE page, signed in as you, in a hidden window.
// Its chat comes over the page's WebSocket. The debugger reads those frames and tiktok-live-connector decodes them.
// It runs only once you sign in to TikTok here (Integrations); tiktok.js merges it with the direct connection.

const PARTITION = 'persist:tiktok-chat'; // Its own cookies, apart from the app's window.
const SITE = 'https://www.tiktok.com';
const LOGIN_URL = `${SITE}/login`;
const QUIET_MS = 60_000; // A LIVE page gets viewer counts every few seconds: this long with nothing means it is stuck.
const CRASH_RELOAD_MS = 10_000;
// The chat messages it reads, as tiktok-live-connector names their events.
const CHAT_TYPES = Object.freeze({ WebcastChatMessage: 'chat', WebcastEmoteChatMessage: 'emote', WebcastQuestionNewMessage: 'questionNew' });

/** The LIVE's video: the hidden page never shows it, so it is never downloaded. */
function isVideo(url) {
  try {
    const u = new URL(url);
    return u.hostname.startsWith('pull-') && /\.(flv|m3u8|ts|m4s)$/.test(u.pathname);
  } catch {
    return false;
  }
}

/** The chat messages in one WebSocket frame, as [event type, message] pairs. */
async function chatFrom(payloadBase64, decode) {
  const out = [];
  const frame = await decode(Buffer.from(payloadBase64, 'base64'));
  for (const message of (frame && frame.protoMessageFetchResult && frame.protoMessageFetchResult.messages) || []) {
    const type = CHAT_TYPES[message.method];
    if (type && message.decodedData && message.decodedData.data) out.push([type, message.decodedData.data]);
  }
  return out;
}

class TikTokBrowser {
  /** `electron` is { app, BrowserWindow, session }. */
  constructor({ electron, log = () => {} }) {
    this.electron = electron;
    this.log = log;
    this.ses = null;
    this.login = null;
    this.readers = new Set();
  }

  session() {
    if (this.ses) return this.ses;
    const ses = this.electron.session.fromPartition(PARTITION);
    // TikTok's sign-in refuses browsers it doesn't know: this one says it is Chrome, as it is.
    ses.setUserAgent(ses.getUserAgent().replace(/ (Electron|ignite[\w-]*)\/\S+/gi, ''));
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: isVideo(details.url) }));
    this.ses = ses;
    return ses;
  }

  async signedIn() {
    await this.electron.app.whenReady(); // The core can ask for chat before Electron is ready.
    const cookies = await this.session().cookies.get({ url: SITE, name: 'sessionid' });
    return cookies.some((cookie) => !!cookie.value);
  }

  /** Opens TikTok's sign-in page. Resolves to whether you are signed in, once you are or the window is closed. */
  signIn() {
    if (this.login) {
      this.login.window.focus();
      return this.login.done;
    }
    const ses = this.session();
    const window = new this.electron.BrowserWindow({
      width: 480, height: 760, title: 'Sign in to TikTok', autoHideMenuBar: true,
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    lockDown(window);
    const done = new Promise((resolve) => {
      const changed = (_event, cookie, _cause, removed) => {
        if (!removed && cookie.name === 'sessionid' && cookie.value && !window.isDestroyed()) window.close();
      };
      ses.cookies.on('changed', changed);
      window.on('closed', () => {
        ses.cookies.removeListener('changed', changed);
        this.login = null;
        this.signedIn().then(resolve, () => resolve(false));
      });
    });
    this.login = { window, done };
    window.loadURL(LOGIN_URL).catch((error) => this.log(`TikTok sign-in page did not load: ${error.message}`));
    return done;
  }

  /** Forgets the TikTok sign-in and stops reading. */
  async signOut() {
    this.stopReading();
    await this.session().clearStorageData();
  }

  stopReading() {
    for (const reader of [...this.readers]) reader.stop();
  }

  /**
   * Reads `name`'s LIVE chat while you are signed in: `onChat(type, message)` for each one.
   * Resolves to the reader, { stop(), stopped }, or null when you are not signed in.
   */
  async read(name, decode, onChat) {
    if (!(await this.signedIn())) return null;
    const window = new this.electron.BrowserWindow({
      show: false, width: 1280, height: 800,
      webPreferences: { session: this.session(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    lockDown(window);
    window.webContents.setAudioMuted(true);
    const url = `${SITE}/@${encodeURIComponent(name)}/live`;
    let stopped = false;
    let heard = Date.now();
    let crashTimer = null;
    let queue = Promise.resolve();
    const load = () => { heard = Date.now(); window.loadURL(url).catch(() => {}); };
    const readers = this.readers;
    const reader = {
      get stopped() { return stopped; },
      stop() {
        if (stopped) return;
        stopped = true;
        clearInterval(watchdog);
        clearTimeout(crashTimer);
        readers.delete(reader);
        if (!window.isDestroyed()) window.destroy();
      },
    };
    this.readers.add(reader);
    window.webContents.on('render-process-gone', (_event, details) => {
      this.log(`TikTok browser chat: the page stopped (${details.reason}). Reloading.`);
      crashTimer = setTimeout(() => { if (!stopped && !window.isDestroyed()) load(); }, CRASH_RELOAD_MS);
    });
    const watchdog = setInterval(() => {
      if (stopped || window.isDestroyed() || Date.now() - heard < QUIET_MS) return;
      this.log('TikTok browser chat: nothing for a minute. Reloading the page.');
      load();
    }, QUIET_MS / 4);
    try {
      await window.loadURL('about:blank'); // The debugger needs a page before it answers.
      if (stopped) return reader;
      const debug = window.webContents.debugger;
      debug.attach('1.3');
      await debug.sendCommand('Network.enable');
      debug.on('message', (_event, method, params) => {
        if (method !== 'Network.webSocketFrameReceived' || !params.response || params.response.opcode !== 2) return;
        heard = Date.now();
        const payload = params.response.payloadData;
        queue = queue.then(() => chatFrom(payload, decode)).then((list) => { // One frame at a time: chat stays in order.
          if (!stopped) for (const [type, message] of list) onChat(type, message);
        }, (error) => this.log(`TikTok browser chat: a message could not be read: ${String(error && error.message).slice(0, 200)}`));
      });
      if (stopped) return reader;
      load();
      this.log(`TikTok browser chat: reading @${name}`);
    } catch (error) {
      this.log(`TikTok browser chat did not start: ${error.message}`);
      reader.stop();
      return null;
    }
    return reader;
  }

  close() {
    this.stopReading();
    if (this.login && !this.login.window.isDestroyed()) this.login.window.close();
  }
}

/** TikTok's pages stay on https, open nothing but https sign-in pop-ups, and get no permissions (set on the session). */
function lockDown(window) {
  const https = (url) => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };
  window.webContents.on('will-navigate', (event, url) => { if (!https(url)) event.preventDefault(); });
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.webContents.on('did-create-window', (child) => lockDown(child));
  window.webContents.setWindowOpenHandler(({ url }) => (https(url) && window.isVisible()
    ? { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } }
    : { action: 'deny' }));
}

module.exports = { TikTokBrowser, chatFrom, isVideo, CHAT_TYPES };
