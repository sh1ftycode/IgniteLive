'use strict';
// TikTok LIVE chat, read with tiktok-live-connector, for Ignite's core (src/ignite_live/integrations/tiktok_chat.py).
// The core asks for one creator's chat with a POST on this loopback service and reads the answer as it streams:
// one JSON message per line. Each request is one connection attempt; the core decides when to try again.
// Closing the request disconnects from TikTok.

const http = require('node:http');
const crypto = require('node:crypto');

const PING_MS = 15_000; // Something on the line at least this often, so the core can tell a stuck stream.
const ROOM_INFO_MS = 300_000; // Followers and likes from the room's details, this often.
const ROOM_INFO_TIMEOUT_MS = 5000;
const MAX_BODY = 4096;
const ROOM_ENDED = 4; // TikTok's room status for a LIVE that has ended.
const SKIPPED_LOG_MS = 60_000; // How often the TikTok messages Ignite didn't use are logged.
const EMOTE_TEXT = '[emote]'; // An emote-only message has no text of its own.
const MERGE_KEPT = 5000; // Chat message ids remembered, so a message both readers get is sent once.
const MISSED_AFTER_MS = 30_000; // A browser-only message this old was missed by the direct connection.
const CHAT_EVENTS = new Set(['chat', 'emote', 'questionNew']); // What the browser reader also reads.
const EARLIER_MS = 5000; // The page first shows recent chat: from longer than this before the connection, it is not sent.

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

/** The stream's title, cover picture and counts from TikTok's room details (undocumented: every field is optional). */
function roomDetails(info) {
  const data = (info && typeof info === 'object' && info.data && typeof info.data === 'object') ? info.data : {};
  const owner = data.owner && typeof data.owner === 'object' ? data.owner : {};
  const follow = owner.follow_info && typeof owner.follow_info === 'object' ? owner.follow_info : {};
  const stats = data.stats && typeof data.stats === 'object' ? data.stats : {};
  const cover = data.cover && Array.isArray(data.cover.url_list) ? String(data.cover.url_list[0] || '') : '';
  return {
    title: typeof data.title === 'string' ? data.title.slice(0, 200) : '',
    cover: /^https:\/\//.test(cover) ? cover : '',
    followers: count(follow.follower_count),
    likes: count(stats.like_count ?? data.like_count),
  };
}

/** Why a connection attempt failed, in the words the core acts on. */
function failure(error, lib) {
  const message = String((error && error.message) || error || 'unknown error').slice(0, 300);
  const is = (name) => lib && typeof lib[name] === 'function' && error instanceof lib[name];
  if (is('UserOfflineError')) return { t: 'error', kind: 'offline', message };
  if (is('InvalidUniqueIdError')) return { t: 'error', kind: 'name', message };
  if (is('SignatureRateLimitError')) return { t: 'error', kind: 'rate_limit', retryAfterMs: count(error.retryAfter) || 0, message };
  if (is('SignAPIError')) return { t: 'error', kind: 'sign', message };
  return { t: 'error', kind: 'other', message };
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('timed out')), ms); })])
    .finally(() => clearTimeout(timer));
}

const EVENTS = ['chat', 'emote', 'questionNew', 'gift', 'follow', 'share', 'like', 'member', 'roomUser'];
// TikTok's message types behind EVENTS, plus the end of the LIVE. Any other type is counted as skipped.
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

/** Chat from two readers, sent once each: TikTok's message id says when both had it. */
class ChatMerge {
  constructor(kept = MERGE_KEPT) {
    this.kept = kept;
    this.seen = new Map(); // id -> { at, browserOnly, counted }
  }

  /** True the first time a message id comes, from either reader. */
  first(id, fromBrowser, now = Date.now()) {
    const entry = this.seen.get(id);
    if (entry) {
      if (!fromBrowser) entry.browserOnly = false;
      return false;
    }
    this.seen.set(id, { at: now, browserOnly: fromBrowser, counted: false });
    if (this.seen.size > this.kept) this.seen.delete(this.seen.keys().next().value);
    return true;
  }

  /** How many messages only the browser had, counted once each, once the direct connection has had time to send them. */
  takeMissed(now = Date.now()) {
    let missed = 0;
    for (const entry of this.seen.values()) {
      if (entry.browserOnly && !entry.counted && now - entry.at >= MISSED_AFTER_MS) {
        entry.counted = true;
        missed += 1;
      }
    }
    return missed;
  }
}

class TikTokService {
  /**
   * `load` returns the tiktok-live-connector module (a stand-in in tests). It is loaded on the first connection.
   * `browser` (tiktok-browser.js) also reads the chat from TikTok's page, when you are signed in there.
   */
  constructor({ load = () => import('tiktok-live-connector'), log = () => {}, browser = null } = {}) {
    this.load = load;
    this.log = log;
    this.browser = browser;
    this.browserStarts = new Set(); // For each open chat: starts its browser reader, if it isn't reading.
    this.token = crypto.randomBytes(32).toString('base64url');
    this.server = null;
    this.port = 0;
    this.open = new Set(); // Live connections, closed with the service.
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

  /** You just signed in to TikTok here: the open chats start reading the page too. */
  readWithBrowser() {
    for (const start of this.browserStarts) start();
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
    if (req.method !== 'POST' || req.url !== '/tiktok/chat') { res.writeHead(404).end(); return; }
    if (!this.allowed(req)) { res.writeHead(403).end(); return; }
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      res.writeHead(400).end();
      return;
    }
    const name = typeof body.user === 'string' ? body.user.trim().replace(/^@/, '') : '';
    if (!name) { res.writeHead(400).end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
    res.flushHeaders();
    await this.stream(name, typeof body.signApiKey === 'string' ? body.signApiKey : '', res);
  }

  async stream(name, signApiKey, res) {
    let done = false;
    let connection = null;
    const timers = [];
    const send = (message) => {
      if (done) return;
      try {
        res.write(`${JSON.stringify(message)}\n`);
      } catch (error) {
        this.log(`TikTok service could not send ${message.t}: ${error.message}`);
      }
    };
    const skipped = new SkippedMessages();
    const merge = new ChatMerge();
    let reader = null; // The browser reader, while there is one.
    let startBrowser = () => {};
    let connectedAt = 0;
    const logSkipped = (now = Date.now()) => {
      const line = skipped.take();
      if (line) this.log(line);
      const missed = merge.takeMissed(now);
      if (missed) this.log(`TikTok browser chat found ${missed} message${missed === 1 ? '' : 's'} the direct connection missed.`);
    };
    /** One event from either reader. Chat both readers had goes out once. */
    const deliver = (type, data, fromBrowser) => {
      const common = (data && data.common) || {};
      if (fromBrowser && millis(common.createTime) < connectedAt - EARLIER_MS) return; // The direct connection skips these too.
      const id = CHAT_EVENTS.has(type) && common.msgId ? String(common.msgId) : '';
      if (id && !merge.first(id, fromBrowser)) return;
      const message = toMessage(type, data);
      if (message) send(message);
    };
    const stop = () => {
      if (done) return;
      done = true;
      for (const timer of timers) clearInterval(timer);
      this.browserStarts.delete(startBrowser);
      if (reader) reader.stop();
      logSkipped(Infinity); // Whatever only the browser had by now, the direct connection won't send.
      this.open.delete(stop);
      if (connection) connection.disconnect().catch(() => {});
      res.end();
    };
    const finish = (message) => { send(message); stop(); };
    this.open.add(stop);
    res.on('close', stop); // The core hung up: disconnect from TikTok.
    timers.push(setInterval(() => send({ t: 'ping' }), PING_MS));

    let lib;
    try {
      lib = await this.load();
    } catch (error) {
      finish({ t: 'error', kind: 'other', message: `tiktok-live-connector could not load: ${error.message}` });
      return;
    }
    if (done) return;
    connection = new lib.TikTokLiveConnection(name, {
      processInitialData: false, // Earlier messages would run old commands again.
      fetchRoomInfoOnConnect: false, // Read below instead, where a failure doesn't stop chat.
      enableExtendedGiftInfo: true,
      ...(signApiKey ? { signApiKey } : {}),
    });
    for (const type of EVENTS) connection.on(type, (data) => deliver(type, data, false));
    connection.on('error', (error) => this.log(`TikTok chat: ${(error && error.info) || ''} ${(error && error.exception && error.exception.message) || ''}`));
    // Every batch from the WebSocket, before the library drops the types it can't read.
    connection.on('websocketConnected', (ws) => {
      if (ws && typeof ws.on === 'function') ws.on('protoMessageFetchResult', (result) => skipped.add(result));
    });
    timers.push(setInterval(logSkipped, SKIPPED_LOG_MS));
    let room = roomDetails(null);
    try {
      const roomId = await connection.fetchRoomId();
      if (done) return;
      // The room's details first: an ended LIVE is known without a signed connection (those are rate limited).
      // They are optional: TikTok refuses them for some rooms, and that must not stop chat.
      const info = await withTimeout(connection.fetchRoomInfo(roomId), ROOM_INFO_TIMEOUT_MS).catch(() => null);
      if (info && info.data && info.data.status === ROOM_ENDED) { finish({ t: 'error', kind: 'offline', message: 'not live' }); return; }
      room = roomDetails(info);
      if (done) return;
      await connection.connect(roomId);
    } catch (error) {
      finish(failure(error, lib));
      return;
    }
    if (done) return;
    // Only now: while connecting, a failure also disconnects, and the failure says more than "dropped".
    connection.on('streamEnd', () => finish({ t: 'end', reason: 'ended' }));
    connection.on('disconnected', () => finish({ t: 'end', reason: 'dropped' }));
    if (!connection.isConnected) { finish({ t: 'end', reason: 'dropped' }); return; }
    const details = () => withTimeout(connection.fetchRoomInfo(), ROOM_INFO_TIMEOUT_MS).then(roomDetails, () => roomDetails(null));
    send({ t: 'connected', room });
    connectedAt = Date.now();
    if (this.browser) {
      let starting = false;
      startBrowser = () => {
        if (done || starting || (reader && !reader.stopped)) return;
        starting = true;
        this.browser.read(name, lib.deserializeWebSocketMessage, (type, data) => deliver(type, data, true)).then((started) => {
          if (done && started) started.stop();
          else reader = started;
        }, (error) => this.log(`TikTok browser chat did not start: ${error.message}`)).finally(() => { starting = false; });
      };
      this.browserStarts.add(startBrowser);
      startBrowser();
    }
    timers.push(setInterval(async () => {
      const room = await details();
      if (room.followers !== null || room.likes !== null) send({ t: 'stats', followers: room.followers, likes: room.likes });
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

module.exports = { TikTokService, toMessage, roomDetails, failure, SkippedMessages, ChatMerge };
