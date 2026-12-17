import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TikTokService, toMessage, roomDetails, SkippedMessages, ChatMerge } = require('../main/tiktok.js');

class UserOfflineError extends Error {}
class SignAPIError extends Error {}
class SignatureRateLimitError extends SignAPIError {
  constructor() { super('rate limited'); this.retryAfter = 30_000; }
}

class FakeConnection extends EventEmitter {
  constructor(name, options) {
    super();
    this.name = name;
    this.options = options;
    this.isConnected = false;
    FakeConnection.last = this;
  }
  async connect() {
    if (FakeConnection.fail) throw FakeConnection.fail;
    this.isConnected = true;
  }
  async disconnect() {
    if (!this.isConnected) return;
    this.isConnected = false;
    this.emit('disconnected', { code: 1000 });
  }
  async fetchRoomId() {
    return '7001';
  }
  async fetchRoomInfo() {
    return { data: { status: FakeConnection.status || 2, title: 'Late night games', cover: { url_list: ['https://p16.example/cover.jpg'] },
      owner: { follow_info: { follower_count: 1200 } }, stats: { like_count: 50 } } };
  }
}

const lib = { TikTokLiveConnection: FakeConnection, UserOfflineError, SignAPIError, SignatureRateLimitError };

async function open(service, body, token = service.token) {
  const response = await fetch(`http://127.0.0.1:${service.port}/tiktok/chat`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const lines = [];
  const waiters = [];
  const decoder = new TextDecoder();
  let buffer = '';
  const done = (async () => {
    if (!response.body) return;
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let at;
      while ((at = buffer.indexOf('\n')) !== -1) {
        lines.push(JSON.parse(buffer.slice(0, at)));
        buffer = buffer.slice(at + 1);
        for (const w of waiters.splice(0)) w();
      }
    }
  })();
  const next = async (t) => {
    for (;;) {
      const found = lines.find((m) => m.t === t);
      if (found) return found;
      await new Promise((resolve) => waiters.push(resolve));
    }
  };
  return { response, lines, next, done };
}

test('a chat streams its room, its events and its end, one JSON line each', async () => {
  FakeConnection.fail = null;
  const service = new TikTokService({ load: async () => lib });
  await service.listen();
  try {
    const chat = await open(service, { user: '@ember', signApiKey: 'key' });
    assert.equal(chat.response.status, 200);
    const connected = await chat.next('connected');
    assert.deepEqual(connected.room, { title: 'Late night games', cover: 'https://p16.example/cover.jpg', followers: 1200, likes: 50 });
    assert.equal(FakeConnection.last.name, 'ember');
    assert.equal(FakeConnection.last.options.signApiKey, 'key');
    assert.equal(FakeConnection.last.options.processInitialData, false);
    FakeConnection.last.emit('chat', { content: 'hi', user: { uniqueId: 'fan', nickname: 'Fan' }, userIdentity: { isModeratorOfAnchor: true }, common: { createTime: '1700000000000' } });
    const comment = await chat.next('comment');
    assert.deepEqual(comment, { t: 'comment', user: { id: 'fan', name: 'Fan', mod: true, follower: false, host: false, avatar: '', uid: '' }, text: 'hi', at: 1700000000000 });
    FakeConnection.last.emit('streamEnd', { action: 3 });
    assert.equal((await chat.next('end')).reason, 'ended');
    await chat.done;
  } finally {
    service.close();
  }
});

test('a failed connection says why, so the core knows when to try again', async () => {
  const service = new TikTokService({ load: async () => lib });
  await service.listen();
  try {
    FakeConnection.fail = new UserOfflineError('offline');
    let chat = await open(service, { user: 'ember' });
    assert.equal((await chat.next('error')).kind, 'offline');
    FakeConnection.fail = null;
    FakeConnection.status = 4; // An ended LIVE: known from the room's details, before any signed connection.
    chat = await open(service, { user: 'ember' });
    assert.equal((await chat.next('error')).kind, 'offline');
    FakeConnection.status = 0;
    FakeConnection.fail = new SignatureRateLimitError();
    chat = await open(service, { user: 'ember' });
    const limited = await chat.next('error');
    assert.equal(limited.kind, 'rate_limit');
    assert.equal(limited.retryAfterMs, 30_000);
  } finally {
    FakeConnection.fail = null;
    service.close();
  }
});

test('only the core, with the token, may use the service', async () => {
  const service = new TikTokService({ load: async () => lib });
  await service.listen();
  try {
    const wrong = await fetch(`http://127.0.0.1:${service.port}/tiktok/chat`, { method: 'POST', headers: { Authorization: 'Bearer nope' }, body: '{"user":"x"}' });
    assert.equal(wrong.status, 403);
    assert.deepEqual(Object.keys(service.env()).sort(), ['IGNITE_TIKTOK_TOKEN', 'IGNITE_TIKTOK_URL']);
  } finally {
    service.close();
  }
});

test('gifts know a combo still in progress from its last tick', () => {
  const base = { user: { uniqueId: 'fan', nickname: 'Fan' }, repeatCount: 3, gift: { name: 'Rose', type: 1, diamondCount: 1, image: { urlList: ['https://g/rose.png'] } } };
  assert.equal(toMessage('gift', { ...base, repeatEnd: 0 }).streaking, true);
  const last = toMessage('gift', { ...base, repeatEnd: 1 });
  assert.deepEqual([last.streaking, last.count, last.diamonds, last.image], [false, 3, 1, 'https://g/rose.png']);
  assert.equal(toMessage('gift', { ...base, gift: { ...base.gift, type: 2 }, repeatEnd: 0 }).streaking, false);
  assert.equal(toMessage('roomUser', { total: '42' }).count, 42);
  assert.equal(toMessage('like', { count: 5, total: '900', user: {} }).total, 900);
  assert.equal(toMessage('linkMicBattle', {}), null);
  assert.deepEqual(roomDetails(null), { title: '', cover: '', followers: null, likes: null });
});

test('emotes and questions reach the core as comments', () => {
  const emote = toMessage('emote', { user: { uniqueId: 'fan', nickname: 'Fan' }, emoteList: [{ emoteId: '1' }], common: { createTime: '1700000000000' } });
  assert.deepEqual([emote.t, emote.user.id, emote.text, emote.at], ['comment', 'fan', '[emote]', 1700000000000]);
  const question = toMessage('questionNew', { common: { createTime: '1700000000500' }, data: { content: 'What game is next?', user: { uniqueId: 'asker' }, createTime: '1700000000' } });
  assert.deepEqual([question.t, question.user.id, question.text, question.at], ['comment', 'asker', 'What game is next?', 1700000000500]);
  assert.equal(toMessage('questionNew', { data: { content: '' } }), null);
});

test('messages Ignite does not use are counted and logged by type', () => {
  const skipped = new SkippedMessages();
  assert.equal(skipped.take(), '');
  skipped.add({ messages: [
    { method: 'WebcastChatMessage', decodedData: {} },
    { method: 'WebcastRankUpdateMessage', decodedData: {} },
    { method: 'WebcastRankUpdateMessage', decodedData: {} },
    { method: 'WebcastPollMessage', decodedData: {} },
    { method: 'WebcastNewThing' },
  ] });
  assert.equal(skipped.take(), 'TikTok messages skipped in the last minute. could not read: WebcastNewThing 1. not used: WebcastRankUpdateMessage 2, WebcastPollMessage 1');
  assert.equal(skipped.take(), '');
});

test('chat both readers had is sent once, and what only the browser had is counted', () => {
  const merge = new ChatMerge(3);
  assert.equal(merge.first('1', false, 0), true);
  assert.equal(merge.first('1', true, 10), false);
  assert.equal(merge.first('2', true, 0), true);
  assert.equal(merge.first('3', true, 0), true);
  assert.equal(merge.first('3', false, 5), false); // The direct connection had it after all.
  assert.equal(merge.takeMissed(10_000), 0); // Too soon to say.
  assert.equal(merge.takeMissed(40_000), 1);
  assert.equal(merge.takeMissed(80_000), 0); // Counted once.
  merge.first('4', false, 0);
  merge.first('5', false, 0);
  assert.equal(merge.seen.size, 3); // The oldest ids are forgotten.
});

test('the browser reader adds the chat the direct connection missed', async () => {
  FakeConnection.fail = null;
  const logged = [];
  let onChat = null;
  let stopped = false;
  const browser = {
    async read(name, decode, callback) {
      assert.equal(name, 'ember');
      assert.equal(typeof decode, 'function');
      onChat = callback;
      return { stop() { stopped = true; }, get stopped() { return stopped; } };
    },
  };
  const service = new TikTokService({ load: async () => ({ ...lib, deserializeWebSocketMessage: async () => null }), log: (line) => logged.push(line), browser });
  await service.listen();
  try {
    const chat = await open(service, { user: 'ember' });
    await chat.next('connected');
    while (!onChat) await new Promise((resolve) => setTimeout(resolve, 5));
    const now = Date.now();
    const line = (id, content, at = now) => ({ content, user: { uniqueId: 'fan' }, common: { msgId: id, createTime: String(at) } });
    FakeConnection.last.emit('chat', line('1', 'both'));
    onChat('chat', line('1', 'both'));
    onChat('chat', line('2', 'only the page'));
    onChat('chat', line('3', 'from before', now - 60_000));
    FakeConnection.last.emit('streamEnd', { action: 3 });
    await chat.done;
    assert.deepEqual(chat.lines.filter((m) => m.t === 'comment').map((m) => m.text), ['both', 'only the page']);
    assert.equal(stopped, true);
    assert.ok(logged.some((l) => l.includes('found 1 message the direct connection missed')), logged.join('\n'));
  } finally {
    service.close();
  }
});

test('a closed chat logs what it skipped', async () => {
  FakeConnection.fail = null;
  const logged = [];
  const service = new TikTokService({ load: async () => lib, log: (line) => logged.push(line) });
  await service.listen();
  try {
    const chat = await open(service, { user: 'ember' });
    await chat.next('connected');
    const ws = new EventEmitter();
    FakeConnection.last.emit('websocketConnected', ws);
    ws.emit('protoMessageFetchResult', { messages: [{ method: 'WebcastBarrageMessage', decodedData: {} }] });
    FakeConnection.last.emit('streamEnd', { action: 3 });
    await chat.done;
    assert.ok(logged.some((line) => line.includes('not used: WebcastBarrageMessage 1')), logged.join('\n'));
  } finally {
    service.close();
  }
});
