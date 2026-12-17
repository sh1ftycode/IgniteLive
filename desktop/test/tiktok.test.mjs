import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TikTokService, toMessage, SkippedMessages, SeenIds } = require('../main/tiktok.js');

const lib = { deserializeWebSocketMessage: async () => null };

/** A stand-in for tiktok-browser.js: `room` is what TikTok's pages say; `page` gets the reader's callbacks. */
class FakeBrowser {
  constructor(room = { state: 'live', title: 'Late night games', cover: 'https://p16.example/cover.jpg', followers: 1200 }) {
    this.room = async () => { if (room instanceof Error) throw room; return room; };
    this.page = null;
    this.stopped = false;
  }
  async read(name, decode, handlers) {
    assert.equal(typeof decode, 'function');
    this.name = name;
    this.page = handlers;
    const browser = this;
    return { stop() { browser.stopped = true; }, get stopped() { return browser.stopped; } };
  }
  async opened() {
    while (!this.page) await new Promise((resolve) => setTimeout(resolve, 5));
    return this.page;
  }
}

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

test('a LIVE streams its room, its events and its end, one JSON line each', async () => {
  const browser = new FakeBrowser();
  const service = new TikTokService({ load: async () => lib, browser });
  await service.listen();
  try {
    const chat = await open(service, { user: '@ember' });
    assert.equal(chat.response.status, 200);
    const page = await browser.opened();
    assert.equal(browser.name, 'ember');
    const now = Date.now();
    const line = (id, content, at = now) => ({ content, user: { uniqueId: 'fan', nickname: 'Fan' }, userIdentity: { isModeratorOfAnchor: true }, common: { msgId: id, createTime: String(at) } });
    page.onFrame({ events: [['chat', line('1', 'hi')], ['chat', line('1', 'hi')], ['chat', line('2', 'from before', now - 60_000)]], messages: [] });
    const connected = await chat.next('connected');
    assert.deepEqual(connected.room, { title: 'Late night games', cover: 'https://p16.example/cover.jpg', followers: 1200, likes: null });
    const comment = await chat.next('comment');
    assert.deepEqual(comment, { t: 'comment', user: { id: 'fan', name: 'Fan', mod: true, follower: false, host: false, avatar: '', uid: '' }, text: 'hi', at: now });
    page.onFrame({ events: [['gift', { user: { uniqueId: 'fan' }, gift: { name: 'Rose' }, common: { msgId: '3', createTime: String(now) } }], ['streamEnd', { action: 3 }]], messages: [] });
    assert.equal((await chat.next('end')).reason, 'ended');
    await chat.done;
    assert.deepEqual(chat.lines.filter((m) => m.t === 'comment').map((m) => m.text), ['hi']); // Once, and nothing from before.
    assert.equal(chat.lines.filter((m) => m.t === 'gift').length, 1);
    assert.equal(browser.stopped, true);
  } finally {
    service.close();
  }
});

test('nothing is connected until the page hears from TikTok, and a page that stops is a dropped connection', async () => {
  const browser = new FakeBrowser();
  const service = new TikTokService({ load: async () => lib, browser });
  await service.listen();
  try {
    const chat = await open(service, { user: 'ember' });
    const page = await browser.opened();
    page.onEnd('quiet');
    assert.equal((await chat.next('end')).reason, 'dropped');
    await chat.done;
    assert.equal(chat.lines.some((m) => m.t === 'connected'), false);
  } finally {
    service.close();
  }
});

test('a LIVE that is off, a name TikTok does not have, or a page that cannot be read says so', async () => {
  for (const [room, kind] of [[{ state: 'offline' }, 'offline'], [{ state: 'none' }, 'name'], [new Error('blocked'), 'other']]) {
    const browser = new FakeBrowser(room);
    const service = new TikTokService({ load: async () => lib, browser });
    await service.listen();
    try {
      const chat = await open(service, { user: 'ember' });
      assert.equal((await chat.next('error')).kind, kind);
      assert.equal(browser.page, null); // No page opened.
    } finally {
      service.close();
    }
  }
});

test('only the core, with the token, may use the service', async () => {
  const service = new TikTokService({ load: async () => lib, browser: new FakeBrowser() });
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

test('an id is sent once, and the oldest ids are forgotten', () => {
  const seen = new SeenIds(2);
  assert.equal(seen.first('a'), true);
  assert.equal(seen.first('a'), false);
  seen.first('b');
  seen.first('c');
  assert.equal(seen.first('a'), true);
});

test('a closed LIVE logs what it skipped', async () => {
  const logged = [];
  const browser = new FakeBrowser();
  const service = new TikTokService({ load: async () => lib, log: (line) => logged.push(line), browser });
  await service.listen();
  try {
    const chat = await open(service, { user: 'ember' });
    const page = await browser.opened();
    page.onFrame({ events: [['streamEnd', { action: 3 }]], messages: [{ method: 'WebcastBarrageMessage', decodedData: {} }] });
    await chat.done;
    assert.ok(logged.some((line) => line.includes('not used: WebcastBarrageMessage 1')), logged.join('\n'));
  } finally {
    service.close();
  }
});

test('a comment is sent from the page, and a refusal says why', async () => {
  const browser = new FakeBrowser();
  const sent = [];
  browser.sendChat = async (text) => {
    if (text === 'fail') throw new Error('Ignite is not reading your TikTok LIVE right now.');
    sent.push(text);
  };
  const service = new TikTokService({ load: async () => lib, browser });
  await service.listen();
  const post = (body, token = service.token) => fetch(`http://127.0.0.1:${service.port}/tiktok/send`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const ok = await post({ text: 'hello chat' });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true });
    assert.deepEqual(sent, ['hello chat']);
    const refused = await post({ text: 'fail' });
    assert.equal(refused.status, 409);
    assert.match((await refused.json()).error, /not reading/);
    assert.equal((await post({ text: '  ' })).status, 400);
    assert.equal((await post({ text: 'x' }, 'nope')).status, 403);
    assert.deepEqual(sent, ['hello chat']);
  } finally {
    service.close();
  }
});

test('the service says which TikTok account the page is signed in as', async () => {
  const browser = new FakeBrowser();
  let account = { signedIn: true, username: 'ember' };
  browser.account = async () => { if (account instanceof Error) throw account; return account; };
  const service = new TikTokService({ load: async () => lib, browser });
  await service.listen();
  const ask = () => fetch(`http://127.0.0.1:${service.port}/tiktok/account`, {
    method: 'POST', headers: { Authorization: `Bearer ${service.token}`, 'Content-Type': 'application/json' }, body: '{}',
  });
  try {
    assert.deepEqual(await (await ask()).json(), { signed_in: true, username: 'ember' });
    account = new Error('offline');
    assert.equal((await ask()).status, 502);
  } finally {
    service.close();
  }
});

test('moderation goes to the page, and a refusal says why', async () => {
  const browser = new FakeBrowser();
  const done = [];
  browser.moderate = async (userId, action) => {
    if (action === 'mod') throw new Error('TikTok\'s menu has no "Add as a moderator" for this viewer.');
    done.push([userId, action]);
    return 'You muted Ember for this LIVE';
  };
  const service = new TikTokService({ load: async () => lib, browser });
  await service.listen();
  const post = (body) => fetch(`http://127.0.0.1:${service.port}/tiktok/moderate`, {
    method: 'POST', headers: { Authorization: `Bearer ${service.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const ok = await post({ user_id: '7024', action: 'mute' });
    assert.deepEqual(await ok.json(), { ok: true, message: 'You muted Ember for this LIVE' });
    const refused = await post({ user_id: '7024', action: 'mod' });
    assert.equal(refused.status, 409);
    assert.match((await refused.json()).error, /no "Add as a moderator"/);
    assert.equal((await post({ action: 'mute' })).status, 400);
    assert.deepEqual(done, [['7024', 'mute']]);
  } finally {
    service.close();
  }
});
