'use strict';
// Ignite's TikTok reader: TikTok's own LIVE page, in a hidden window, signed in as you or signed out.
// Every LIVE event comes over the page's WebSocket. The debugger reads those frames and tiktok-live-connector
// decodes them (decoding only: nothing here talks to a signing service). tiktok.js serves them to the core.

const PARTITION = 'persist:tiktok-chat'; // Its own cookies, apart from the app's window.
const SITE = 'https://www.tiktok.com';
const LOGIN_URL = `${SITE}/login`;
const QUIET_MS = 60_000; // A LIVE page gets viewer counts every few seconds: this long with nothing means it is stuck.
const PAGE_TIMEOUT_MS = 15_000;
const MAX_PAGE = 5_000_000;
// The messages Ignite reads, named as tiktok-live-connector names their events. Social and control are sorted below.
const TYPES = Object.freeze({
  WebcastChatMessage: 'chat', WebcastEmoteChatMessage: 'emote', WebcastQuestionNewMessage: 'questionNew',
  WebcastGiftMessage: 'gift', WebcastSocialMessage: 'social', WebcastLikeMessage: 'like', WebcastMemberMessage: 'member',
  WebcastRoomUserSeqMessage: 'roomUser', WebcastControlMessage: 'control',
});
const ENDED = new Set([3, 4]); // TikTok's control actions for a LIVE that ended or was suspended.
const NO_USER = 10221; // The profile page's status code for a name TikTok doesn't have.
const CHAT_BOX = '[data-e2e="room-chat-input-field"]'; // The LIVE page's comment box, there when signed in.
const MAX_CHAT = 150; // TikTok's own limit on the comment box.
const SEND_GAP_MS = 3000; // Between Ignite's own comments, so the account doesn't look like a spammer.
const SENT_WAIT_MS = 3000; // TikTok empties the box once a comment is sent: this long, or it was not.
// Moderation through the menu on a viewer's comment: the menu item's words, by Ignite's action name.
const MENU_ITEMS = Object.freeze({ mute: 'Mute - Entire LIVE' });
const TOAST_WAIT_MS = 4000; // TikTok says what it did in a toast: this long, or it did nothing.

/** The LIVE's video: the hidden page never shows it, so it is never downloaded. */
function isVideo(url) {
  try {
    const u = new URL(url);
    return u.hostname.startsWith('pull-') && /\.(flv|m3u8|ts|m4s)$/.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * One WebSocket frame: its events as [event type, data] pairs, and every message in it (for the skipped count).
 * Social messages become follow or share, as the library sorts them. A control message that ends the LIVE becomes
 * streamEnd.
 */
async function eventsFrom(payloadBase64, decode) {
  const frame = await decode(Buffer.from(payloadBase64, 'base64'));
  const messages = (frame && frame.protoMessageFetchResult && frame.protoMessageFetchResult.messages) || [];
  const events = [];
  for (const message of messages) {
    let type = TYPES[message.method];
    const data = message.decodedData && message.decodedData.data;
    if (!type || !data) continue;
    if (type === 'social') {
      const key = String((data.common && data.common.displayText && data.common.displayText.key) || '');
      type = key.includes('follow') ? 'follow' : key.includes('share') ? 'share' : '';
    } else if (type === 'control') {
      type = ENDED.has(data.action) ? 'streamEnd' : '';
    }
    if (type) events.push([type, data]);
  }
  return { events, messages };
}

/** The JSON in a page's <script id="..."> tag, or null. */
function scriptJson(html, id) {
  const start = html.indexOf(`<script id="${id}" type="application/json">`);
  if (start < 0) return null;
  const from = html.indexOf('>', start) + 1;
  const end = html.indexOf('</script>', from);
  try {
    return end > from ? JSON.parse(html.slice(from, end)) : null;
  } catch {
    return null;
  }
}

function count(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
}

/**
 * What a LIVE page (tiktok.com/@name/live) says, from its SIGI_STATE: { state: 'live' | 'offline', title, cover,
 * followers }, { state: 'unknown' } when the page has no LIVE room for the name (never live, or no such user),
 * or null when it is not a LIVE page at all (blocked, or TikTok changed it).
 */
function livePage(html) {
  const sigi = scriptJson(html, 'SIGI_STATE');
  if (!sigi || typeof sigi !== 'object') return null;
  const info = sigi.LiveRoom && sigi.LiveRoom.liveRoomUserInfo;
  if (!info || !info.user || !info.liveRoom) return { state: 'unknown' };
  const room = info.liveRoom;
  const cover = typeof room.coverUrl === 'string' && /^https:\/\//.test(room.coverUrl) ? room.coverUrl : '';
  return {
    state: room.status === 4 ? 'offline' : 'live', // 4 is TikTok's room status for a LIVE that has ended.
    title: typeof room.title === 'string' ? room.title.slice(0, 200) : '',
    cover,
    followers: count(info.stats && info.stats.followerCount),
  };
}

/** Whether a profile page (tiktok.com/@name) has the user: true, false, or null when it can't tell. */
function profileHasUser(html) {
  const data = scriptJson(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__');
  const detail = data && data.__DEFAULT_SCOPE__ && data.__DEFAULT_SCOPE__['webapp.user-detail'];
  if (!detail || typeof detail !== 'object') return null;
  if (detail.statusCode === NO_USER) return false;
  return detail.statusCode === 0 && !!(detail.userInfo && detail.userInfo.user) ? true : null;
}

/** The signed-in account's name on any tiktok.com page, from its app context, or '' when signed out or unknown. */
function signedInName(html) {
  const data = scriptJson(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__');
  const context = data && data.__DEFAULT_SCOPE__ && data.__DEFAULT_SCOPE__['webapp.app-context'];
  const name = context && context.user && context.user.uniqueId;
  return typeof name === 'string' && /^[\w.]{1,64}$/.test(name) ? name : '';
}

class TikTokBrowser {
  /** `electron` is { app, BrowserWindow, session }. */
  constructor({ electron, log = () => {} }) {
    this.electron = electron;
    this.log = log;
    this.ses = null;
    this.login = null;
    this.readers = new Set();
    this.sending = Promise.resolve(); // One comment at a time.
    this.lastSent = 0;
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

  /** The TikTok account the page is signed in as: { signedIn, username }. The name is '' when TikTok's page hides it. */
  async account() {
    if (!(await this.signedIn())) return { signedIn: false, username: '' };
    const username = signedInName(await this.page('').catch(() => ''));
    return { signedIn: true, username };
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

  /** Forgets the TikTok sign-in. Open readers end, so the core reads again, signed out. */
  async signOut() {
    this.stopReading();
    await this.session().clearStorageData();
  }

  /** Ends every reader: each tells its owner it ended. */
  stopReading() {
    for (const reader of [...this.readers]) reader.end('stopped');
  }

  /** Shows the page Ignite reads. False when nothing is being read. */
  showPage() {
    const reader = [...this.readers].pop();
    if (!reader) return false;
    reader.show();
    return true;
  }

  /**
   * Says `text` in the LIVE's chat, as you: typed into the page's comment box, sent by TikTok's own code. One at a
   * time, spaced out. Throws an Error whose message says why it was not sent.
   */
  sendChat(text) {
    const clean = String(text || '').split(/\s+/).filter(Boolean).join(' ').slice(0, MAX_CHAT);
    const send = async () => {
      if (!clean) throw new Error('There is nothing to send.');
      const reader = [...this.readers].pop();
      if (!reader) throw new Error('Ignite is not reading your TikTok LIVE right now.');
      if (!(await this.signedIn())) throw new Error('Sign in to TikTok in Settings › Connections first.');
      const wait = this.lastSent + SEND_GAP_MS - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      try {
        await reader.type(clean);
      } finally {
        this.lastSent = Date.now();
      }
    };
    const sent = this.sending.then(send, send);
    this.sending = sent.catch(() => {});
    return sent;
  }

  /**
   * Moderates a viewer through the menu on their latest comment on the page: 'mute' (for this LIVE).
   * `userId` is TikTok's numeric id. Resolves to TikTok's own words for what it did. Throws an Error
   * whose message says why it was not done. Shares the comment queue: one page action at a time.
   */
  moderate(userId, action) {
    const run = async () => {
      if (!/^\d{1,25}$/.test(String(userId))) throw new Error('Ignite does not know this viewer\'s TikTok id.');
      if (!MENU_ITEMS[action]) throw new Error('TikTok\'s page can\'t do that.');
      const reader = [...this.readers].pop();
      if (!reader) throw new Error('Ignite is not reading your TikTok LIVE right now.');
      if (!(await this.signedIn())) throw new Error('Sign in to TikTok in Settings › Connections first.');
      return reader.menu(String(userId), MENU_ITEMS[action]);
    };
    const done = this.sending.then(run, run);
    this.sending = done.catch(() => {});
    return done;
  }

  /** Reloads every reader's page: after a sign-in, each reads as you. */
  reloadReaders() {
    for (const reader of [...this.readers]) reader.reload();
  }

  /** One of TikTok's pages, as this session gets it. */
  async page(path) {
    await this.electron.app.whenReady();
    const ses = this.session();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
    try {
      const response = await ses.fetch(`${SITE}/${path}`, {
        signal: controller.signal, headers: { 'User-Agent': ses.getUserAgent(), Accept: 'text/html' },
      });
      if (!response.ok) throw new Error(`TikTok answered ${response.status}`);
      const html = await response.text();
      return html.length > MAX_PAGE ? '' : html;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * `name`'s LIVE, from TikTok's LIVE page: { state: 'live' | 'offline', title, cover, followers }, or
   * { state: 'none' } when TikTok has no such user. Throws when the pages can't be read.
   */
  async room(name) {
    const path = `@${encodeURIComponent(name)}`;
    const live = livePage(await this.page(`${path}/live`));
    if (!live) throw new Error('TikTok\'s LIVE page could not be read');
    if (live.state !== 'unknown') return live;
    const exists = profileHasUser(await this.page(path)); // No LIVE room: never live, or no such user.
    if (exists === null) throw new Error('TikTok\'s profile page could not be read');
    return exists ? { state: 'offline', title: '', cover: '', followers: null } : { state: 'none' };
  }

  /**
   * Reads `name`'s LIVE page. `onFrame({ events, messages })` for each WebSocket frame (see eventsFrom).
   * `onEnd(reason)` once, when the page stops on its own: 'quiet' (nothing for a minute), 'crashed' or 'stopped'.
   * Resolves to the reader, { stop(), end(reason), reload(), show(), type(text), menu(userId, item), stopped }, or
   * null when it could not start.
   */
  async read(name, decode, { onFrame, onEnd }) {
    await this.electron.app.whenReady();
    const window = new this.electron.BrowserWindow({
      show: false, width: 1280, height: 800, autoHideMenuBar: true,
      webPreferences: { session: this.session(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    lockDown(window);
    window.webContents.setAudioMuted(true);
    const url = `${SITE}/@${encodeURIComponent(name)}/live`;
    let stopped = false;
    let heard = Date.now();
    let queue = Promise.resolve();
    let debug = null;
    const load = () => { heard = Date.now(); window.loadURL(url).catch(() => {}); };
    const readers = this.readers;
    const log = this.log;
    const reader = {
      get stopped() { return stopped; },
      /** Stops reading, without telling the owner (the owner asked). */
      stop() {
        if (stopped) return;
        stopped = true;
        clearInterval(watchdog);
        readers.delete(reader);
        if (!window.isDestroyed()) window.destroy();
      },
      /** Stops reading and tells the owner why. */
      end(reason) {
        if (stopped) return;
        reader.stop();
        onEnd(reason);
      },
      reload() {
        if (!stopped && !window.isDestroyed()) load();
      },
      /** Types `text` into the comment box and presses Enter. Throws when it was not sent. */
      async type(text) {
        if (stopped || window.isDestroyed() || !debug) throw new Error('Ignite is not reading your TikTok LIVE right now.');
        const page = window.webContents;
        const box = (script) => page.executeJavaScript(`(() => { const box = document.querySelector('${CHAT_BOX}'); ${script} })()`);
        const ready = await box("if (!box) return 'none'; if (box.innerText.trim()) return 'busy'; box.focus(); return document.activeElement === box ? 'ok' : 'none';");
        if (ready === 'busy') throw new Error('TikTok\'s comment box already has text in it. Send or clear it on the TikTok page.');
        if (ready !== 'ok') throw new Error('TikTok\'s page has no comment box. Check that you are signed in to TikTok and live.');
        await debug.sendCommand('Input.insertText', { text });
        for (const type of ['rawKeyDown', 'char', 'keyUp']) {
          await debug.sendCommand('Input.dispatchKeyEvent', {
            type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, ...(type === 'char' ? { text: '\r' } : {}),
          });
        }
        for (let waited = 0; waited < SENT_WAIT_MS; waited += 250) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (await box("return !!box && !box.innerText.trim();")) return;
        }
        await box("if (box) { box.focus(); document.execCommand('selectAll'); document.execCommand('delete'); }").catch(() => {});
        throw new Error('TikTok did not send the comment.');
      },
      /**
       * Opens the menu on `userId`'s latest comment and clicks `item`. Resolves to TikTok's toast. Throws when the
       * viewer has no comment on the page, the menu has no such item, or TikTok said nothing.
       */
      async menu(userId, item) {
        if (stopped || window.isDestroyed() || !debug) throw new Error('Ignite is not reading your TikTok LIVE right now.');
        const page = window.webContents;
        const { state: opened, seen } = await page.executeJavaScript(`(${openMenu})(${JSON.stringify(userId)})`);
        if (opened !== 'ok') {
          log(`TikTok page: no comment from ${userId}. Comments on the page: ${seen.length}, from ${[...new Set(seen)].slice(-8).join(' ') || 'no one known'}.`);
          throw new Error(opened === 'none' ? 'Ignite can only do this for viewers who commented since your TikTok page opened.'
            : 'TikTok\'s page did not open its menu for this viewer.');
        }
        await new Promise((resolve) => setTimeout(resolve, 700));
        const earlier = await page.executeJavaScript(`(${toastText})()`); // A toast from before is not this one's answer.
        const clicked = await page.executeJavaScript(`(${clickItem})(${JSON.stringify(item)})`);
        if (!clicked) {
          await escape();
          throw new Error(`TikTok's menu has no "${item}" for this viewer.`);
        }
        for (let waited = 0; waited < TOAST_WAIT_MS; waited += 250) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          const toast = await page.executeJavaScript(`(${toastText})()`);
          if (toast && toast !== earlier) return toast.slice(0, 200);
        }
        await escape();
        throw new Error('TikTok did not say it was done. Check on the TikTok page.');
      },
      /** Shows the page. Closing it hides it again: reading goes on. */
      show() {
        if (stopped || window.isDestroyed()) return;
        window.show();
        window.focus();
      },
    };
    const escape = async () => {
      for (const type of ['rawKeyDown', 'keyUp']) {
        await debug.sendCommand('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }).catch(() => {});
      }
    };
    this.readers.add(reader);
    window.on('close', (event) => { // Stopping destroys the window, which skips this.
      event.preventDefault();
      window.hide();
    });
    window.webContents.on('render-process-gone', (_event, details) => {
      this.log(`TikTok page: it stopped (${details.reason}).`);
      reader.end('crashed');
    });
    const watchdog = setInterval(() => {
      if (stopped || Date.now() - heard < QUIET_MS) return;
      this.log('TikTok page: nothing for a minute.');
      reader.end('quiet');
    }, QUIET_MS / 4);
    try {
      await window.loadURL('about:blank'); // The debugger needs a page before it answers.
      if (stopped) return reader;
      debug = window.webContents.debugger;
      debug.attach('1.3');
      await debug.sendCommand('Network.enable');
      debug.on('message', (_event, method, params) => {
        if (method !== 'Network.webSocketFrameReceived' || !params.response || params.response.opcode !== 2) return;
        heard = Date.now();
        const payload = params.response.payloadData;
        queue = queue.then(() => eventsFrom(payload, decode)).then((frame) => { // One frame at a time: events stay in order.
          if (!stopped) onFrame(frame);
        }, (error) => this.log(`TikTok page: a message could not be read: ${String(error && error.message).slice(0, 200)}`));
      });
      if (stopped) return reader;
      load();
      this.log(`TikTok page: reading @${name}`);
    } catch (error) {
      this.log(`TikTok page did not start: ${error.message}`);
      reader.stop();
      return null;
    }
    return reader;
  }

  close() {
    for (const reader of [...this.readers]) reader.stop();
    if (this.login && !this.login.window.isDestroyed()) this.login.window.close();
  }
}

// These run in the LIVE page (page.executeJavaScript), so they are written out and sent as text.

/**
 * Opens the menu on `userId`'s latest comment. { state: 'ok' | 'none' (no comment from them) | 'nomenu', seen }:
 * `seen` is the sender id of every comment on the page, for the log when it fails.
 */
function openMenu(userId) {
  const idOf = (row) => { // TikTok's own data for the row: its message, with the sender's numeric id.
    const key = Object.keys(row).find((k) => k.startsWith('__reactFiber$'));
    const seen = new Set();
    const find = (value, depth) => {
      if (!value || typeof value !== 'object' || depth > 5 || seen.has(value)) return '';
      seen.add(value);
      if (value.payload && value.payload.user && value.payload.user.id != null) return String(value.payload.user.id);
      for (const k of Object.keys(value)) {
        if (k === '_owner' || k === 'ref') continue;
        const found = find(value[k], depth + 1);
        if (found) return found;
      }
      return '';
    };
    for (let fiber = key && row[key], i = 0; fiber && i < 3; fiber = fiber.return, i++) {
      const found = find(fiber.memoizedProps, 0);
      if (found) return found;
    }
    return '';
  };
  const rows = [...document.querySelectorAll('[data-e2e="chat-message"]')];
  const seen = rows.map(idOf);
  const at = seen.lastIndexOf(userId);
  if (at < 0) return { state: 'none', seen };
  const more = rows[at].querySelector('[data-e2e="more-action-button"]');
  if (!more) return { state: 'nomenu', seen };
  more.click();
  return { state: 'ok', seen };
}

/** Clicks the open menu's item with these words. TikTok's handler is on the item's inner part, on pointer events. */
function clickItem(words) {
  const items = [...document.querySelectorAll('[role="dialog"] .tux-menu-item')];
  const item = items.find((i) => i.innerText.trim() === words);
  if (!item) return false;
  const target = item.querySelector('[data-testid="tux-web-interaction-container"]') || item;
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    const Kind = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    target.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, view: window, button: 0, isPrimary: true }));
  }
  target.click();
  return true;
}

/** The words of TikTok's toast at the top of the page, or ''. */
function toastText() {
  const toast = document.querySelector('[class*="tux-top-toast-view"]');
  return toast ? toast.innerText.trim() : '';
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

module.exports = { TikTokBrowser, eventsFrom, livePage, profileHasUser, signedInName, isVideo, TYPES };
