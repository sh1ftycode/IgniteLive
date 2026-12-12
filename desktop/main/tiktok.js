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

const EVENTS = ['chat', 'gift', 'follow', 'share', 'like', 'member', 'roomUser'];

class TikTokService {
  /** `load` returns the tiktok-live-connector module (a stand-in in tests). It is loaded on the first connection. */
  constructor({ load = () => import('tiktok-live-connector'), log = () => {} } = {}) {
    this.load = load;
    this.log = log;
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
    const stop = () => {
      if (done) return;
      done = true;
      for (const timer of timers) clearInterval(timer);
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
    for (const type of EVENTS) {
      connection.on(type, (data) => {
        const message = toMessage(type, data);
        if (message) send(message);
      });
    }
    connection.on('error', (error) => this.log(`TikTok chat: ${(error && error.info) || ''} ${(error && error.exception && error.exception.message) || ''}`));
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

module.exports = { TikTokService, toMessage, roomDetails, failure };
