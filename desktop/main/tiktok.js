'use strict';
// TikTok LIVE events for Ignite's core (src/ignite_live/integrations/tiktok_chat.py), read from TikTok's own LIVE
// page in a hidden window (tiktok-browser.js). The core asks for one creator's LIVE with a POST on this loopback
// service and reads the answer as it streams: one JSON message per line. Each request is one connection attempt;
// the core decides when to try again. Closing the request closes the page. POST /tiktok/send says a comment in the
// LIVE's chat, as you, from that page. POST /tiktok/account says which TikTok account the page is signed in as.
// POST /tiktok/moderate mutes a viewer for the LIVE, through the page's menus.

const http = require('node:http');
const crypto = require('node:crypto');

const PING_MS = 15_000; // Something on the line at least this often, so the core can tell a stuck stream.
const ROOM_INFO_MS = 300_000; // Followers from the LIVE page, this often.
const MAX_BODY = 4096;
const SKIPPED_LOG_MS = 60_000; // How often the TikTok messages Ignite didn't use are logged.
const EMOTE_TEXT = '[emote]'; // An emote-only message has no text of its own.
const SEEN_KEPT = 5000; // Message ids remembered, so a message a reloaded page shows again is sent once.
const EARLIER_MS = 5000; // The page first shows recent messages: from longer than this before the request, none is sent.

function imageUrl(image) {
  const list = image && image.urlList;
  return Array.isArray(list) && list.length ? String(list[0]) : '';
}

function count(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
}

/** A chat timestamp in milliseconds. Seconds are accepted too: a unit mix-up must not drop every comment. */
function millis(stamp) {
  const number = Number(stamp) || 0;
  return number > 0 && number < 1e11 ? number * 1000 : number;
}

function user(raw, identity) {
  const r = raw || {};
  const i = identity || {};
  const id = String(r.uniqueId || r.displayId || '');
  return {
    id,
    name: String(r.nickname || id),
    mod: !!i.isModeratorOfAnchor,
    follower: !!i.isFollowerOfAnchor,
    host: !!i.isAnchor,
    avatar: imageUrl(r.avatarThumb),
    uid: String(r.id || ''), // TikTok's numeric id: what moderator, mute and kick need.
  };
}

/** One library event as the core reads it, or null for one it doesn't use. */
function toMessage(type, data) {
  const d = data || {};
  switch (type) {
    case 'chat':
      return d.content ? { t: 'comment', user: user(d.user, d.userIdentity), text: String(d.content), at: millis(d.common && d.common.createTime) } : null;
    case 'emote':
      return { t: 'comment', user: user(d.user, d.userIdentity), text: EMOTE_TEXT, at: millis(d.common && d.common.createTime) };
    case 'questionNew': {
      const question = d.data || {};
      return question.content
        ? { t: 'comment', user: user(question.user), text: String(question.content), at: millis((d.common && d.common.createTime) || question.createTime) }
        : null;
    }
    case 'gift': {
      const gift = d.gift || {};
      const extended = d.extendedGiftInfo || {};
      const streakable = gift.type === 1 || !!gift.combo;
      return {
        t: 'gift',
        user: user(d.user, d.userIdentity),
        gift: String(gift.name || extended.name || 'a gift'),
        count: count(d.repeatCount) || 1,
        image: imageUrl(gift.image) || imageUrl(extended.image),
        diamonds: count(gift.diamondCount) || count(extended.diamond_count) || 0,
        streaking: streakable && !d.repeatEnd,
      };
    }
    case 'follow':
      return { t: 'follow', user: user(d.user, d.userIdentity) };
    case 'share':
      return { t: 'share', user: user(d.user, d.userIdentity) };
    case 'like':
      return { t: 'like', user: user(d.user, d.userIdentity), count: count(d.count) || 0, total: count(d.total) };
    case 'member':
      return d.user ? { t: 'join', user: user(d.user, d.userIdentity) } : null;
    case 'roomUser':
      return { t: 'viewers', count: count(d.total) || 0 };
    default:
      return null;
  }
}

// TikTok's message types the page reader reads (tiktok-browser.js). Any other type is counted as skipped.
const USED_TYPES = new Set(['WebcastChatMessage', 'WebcastEmoteChatMessage', 'WebcastQuestionNewMessage', 'WebcastGiftMessage',
  'WebcastSocialMessage', 'WebcastLikeMessage', 'WebcastMemberMessage', 'WebcastRoomUserSeqMessage', 'WebcastControlMessage']);

/** Counts the TikTok messages Ignite didn't use, by type, and the ones that could not be read at all. */
class SkippedMessages {
  constructor() {
    this.unused = new Map();
    this.unreadable = new Map();
  }

  /** One batch from TikTok's WebSocket, as the library decoded it. */
  add(result) {
    for (const message of (result && result.messages) || []) {
      const type = String((message && message.method) || 'unknown');
      if (!message.decodedData) bump(this.unreadable, type);
      else if (!USED_TYPES.has(type)) bump(this.unused, type);
    }
  }

  /** A log line for what was counted since the last one, or '' when nothing was skipped. */
  take() {
    const list = (map) => [...map].sort((a, b) => b[1] - a[1]).map(([type, n]) => `${type} ${n}`).join(', ');
    const parts = [];
    if (this.unreadable.size) parts.push(`could not read: ${list(this.unreadable)}`);
    if (this.unused.size) parts.push(`not used: ${list(this.unused)}`);
    this.unused.clear();
    this.unreadable.clear();
    return parts.length ? `TikTok messages skipped in the last minute. ${parts.join('. ')}` : '';
  }
}

function bump(map, key) {
  map.set(key, (map.get(key) || 0) + 1);
}

/** TikTok message ids already sent: a reloaded page shows recent messages again. */
class SeenIds {
  constructor(kept = SEEN_KEPT) {
    this.kept = kept;
    this.ids = new Set();
  }

  /** True the first time an id comes. */
  first(id) {
    if (this.ids.has(id)) return false;
    this.ids.add(id);
    if (this.ids.size > this.kept) this.ids.delete(this.ids.values().next().value);
    return true;
  }
}

class TikTokService {
  /**
   * `browser` (tiktok-browser.js) reads the LIVE page. `load` returns tiktok-live-connector (a stand-in in tests),
   * used only to decode the page's WebSocket frames. It is loaded on the first request.
   */
  constructor({ load = () => import('tiktok-live-connector'), log = () => {}, browser = null } = {}) {
    this.load = load;
    this.log = log;
    this.browser = browser;
    this.token = crypto.randomBytes(32).toString('base64url');
    this.server = null;
    this.port = 0;
    this.open = new Set(); // Live requests, closed with the service.
  }

  listen() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => { this.handle(req, res).catch((error) => this.log(`TikTok service: ${error.message}`)); });
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve(this.port);
      });
    });
  }

  /** What the core needs to find this service. Empty until it is listening. */
  env() {
    return this.port ? { IGNITE_TIKTOK_URL: `http://127.0.0.1:${this.port}`, IGNITE_TIKTOK_TOKEN: this.token } : {};
  }

  close() {
    for (const stop of this.open) stop();
    if (this.server) this.server.close();
    this.server = null;
  }

  allowed(req) {
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (host !== '127.0.0.1' || req.headers.origin) return false; // Loopback only, and never a web page.
    const sent = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /, ''));
    const want = Buffer.from(this.token);
    return sent.length === want.length && crypto.timingSafeEqual(sent, want);
  }

  async handle(req, res) {
    if (req.method !== 'POST' || !['/tiktok/chat', '/tiktok/send', '/tiktok/account', '/tiktok/moderate'].includes(req.url)) { res.writeHead(404).end(); return; }
    if (!this.allowed(req)) { res.writeHead(403).end(); return; }
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (req.url === '/tiktok/send') { await this.sendChat(body, res); return; }
    if (req.url === '/tiktok/account') { await this.account(res); return; }
    if (req.url === '/tiktok/moderate') { await this.moderate(body, res); return; }
    const name = body && typeof body.user === 'string' ? body.user.trim().replace(/^@/, '') : '';
    if (!name) { res.writeHead(400).end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
    res.flushHeaders();
    await this.stream(name, res);
  }

  /** Says body.text in the LIVE's chat. Answers { ok: true }, or 409 with { error } saying why it was not sent. */
  async sendChat(body, res) {
    const text = body && typeof body.text === 'string' ? body.text : '';
    if (!text.trim()) { res.writeHead(400).end(); return; }
    const answer = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (!this.browser) { answer(409, { error: 'There is no TikTok page to send from.' }); return; }
    try {
      await this.browser.sendChat(text);
      answer(200, { ok: true });
    } catch (error) {
      this.log(`TikTok comment not sent: ${error.message}`);
      answer(409, { error: String(error.message).slice(0, 300) });
    }
  }

  /** body: { user_id, action: 'mute' }. Answers { ok, message } (TikTok's words), or 409 { error }. */
  async moderate(body, res) {
    const userId = body && typeof body.user_id === 'string' ? body.user_id : '';
    const action = body && typeof body.action === 'string' ? body.action : '';
    if (!userId || !action) { res.writeHead(400).end(); return; }
    const answer = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (!this.browser) { answer(409, { error: 'There is no TikTok page to do that from.' }); return; }
    try {
      const message = await this.browser.moderate(userId, action);
      this.log(`TikTok ${action}: ${message}`);
      answer(200, { ok: true, message });
    } catch (error) {
      this.log(`TikTok ${action} not done: ${error.message}`);
      answer(409, { error: String(error.message).slice(0, 300) });
    }
  }

  /** { signed_in, username }: the TikTok account the page reads as. 502 when TikTok could not be asked. */
  async account(res) {
    const answer = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (!this.browser) { answer(200, { signed_in: false, username: '' }); return; }
    try {
      const { signedIn, username } = await this.browser.account();
      answer(200, { signed_in: signedIn, username });
    } catch (error) {
      this.log(`TikTok account not read: ${error.message}`);
      answer(502, { error: 'TikTok could not be asked.' });
    }
  }

  async stream(name, res) {
    let done = false;
    let reader = null;
    let connected = false;
    const startedAt = Date.now();
    const timers = [];
    const skipped = new SkippedMessages();
    const seen = new SeenIds();
    const send = (message) => {
      if (done) return;
      try {
        res.write(`${JSON.stringify(message)}\n`);
      } catch (error) {
        this.log(`TikTok service could not send ${message.t}: ${error.message}`);
      }
    };
    const logSkipped = () => {
      const line = skipped.take();
      if (line) this.log(line);
    };
    const stop = () => {
      if (done) return;
      done = true;
      for (const timer of timers) clearInterval(timer);
      if (reader) reader.stop();
      logSkipped();
      this.open.delete(stop);
      res.end();
    };
    const finish = (message) => { send(message); stop(); };
    this.open.add(stop);
    res.on('close', stop); // The core hung up: close the page.
    timers.push(setInterval(() => send({ t: 'ping' }), PING_MS));
    if (!this.browser) { finish({ t: 'error', kind: 'other', message: 'no TikTok page reader' }); return; }

    let lib;
    let room;
    try {
      lib = await this.load();
      if (done) return;
      room = await this.browser.room(name);
    } catch (error) {
      finish({ t: 'error', kind: 'other', message: String((error && error.message) || error).slice(0, 300) });
      return;
    }
    if (done) return;
    if (room.state === 'none') { finish({ t: 'error', kind: 'name', message: 'no such user' }); return; }
    if (room.state === 'offline') { finish({ t: 'error', kind: 'offline', message: 'not live' }); return; }

    /** One event from the page. */
    const deliver = (type, data) => {
      if (type === 'streamEnd') { finish({ t: 'end', reason: 'ended' }); return; }
      const common = (data && data.common) || {};
      const at = millis(common.createTime);
      if (at && at < startedAt - EARLIER_MS) return; // Old commands must not run again.
      if (common.msgId && !seen.first(`${type}:${common.msgId}`)) return;
      const message = toMessage(type, data);
      if (message) send(message);
    };
    const started = await this.browser.read(name, lib.deserializeWebSocketMessage, {
      onFrame: ({ events, messages }) => {
        if (done) return;
        skipped.add({ messages });
        if (!connected) { // The page's WebSocket is open: the LIVE is being read.
          connected = true;
          send({ t: 'connected', room: { title: room.title, cover: room.cover, followers: room.followers, likes: null } });
        }
        for (const [type, data] of events) if (!done) deliver(type, data);
      },
      onEnd: () => finish({ t: 'end', reason: 'dropped' }),
    }).catch((error) => {
      this.log(`TikTok page did not start: ${error.message}`);
      return null;
    });
    if (done) { if (started) started.stop(); return; }
    if (!started) { finish({ t: 'error', kind: 'other', message: 'TikTok\'s LIVE page did not open' }); return; }
    reader = started;
    timers.push(setInterval(logSkipped, SKIPPED_LOG_MS));
    timers.push(setInterval(async () => {
      const now = await this.browser.room(name).catch(() => null);
      if (now && now.followers != null) send({ t: 'stats', followers: now.followers, likes: null });
    }, ROOM_INFO_MS));
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

module.exports = { TikTokService, toMessage, SkippedMessages, SeenIds };
