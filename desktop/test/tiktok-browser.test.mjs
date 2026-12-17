import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TikTokBrowser, chatFrom, isVideo } = require('../main/tiktok-browser.js');

test('only the LIVE video is kept from downloading', () => {
  assert.equal(isVideo('https://pull-f5-tt02.tiktokcdn-us.com/stage/stream-123_or4.flv?expire=1'), true);
  assert.equal(isVideo('https://pull-hls-f16.tiktokcdn.com/game/stream/index.m3u8'), true);
  assert.equal(isVideo('https://webcast.us.tiktok.com/webcast/im/fetch/'), false);
  assert.equal(isVideo('https://lf16-tiktok-web.tiktokcdn-us.com/obj/app.js'), false);
  assert.equal(isVideo('not a url'), false);
});

test('a WebSocket frame gives its chat, emotes and questions and nothing else', async () => {
  const decode = async (bytes) => {
    assert.equal(Buffer.from(bytes).toString(), 'frame');
    return { protoMessageFetchResult: { messages: [
      { method: 'WebcastChatMessage', decodedData: { data: { content: 'hi' } } },
      { method: 'WebcastEmoteChatMessage', decodedData: { data: { emoteList: [] } } },
      { method: 'WebcastQuestionNewMessage', decodedData: { data: { data: { content: 'why?' } } } },
      { method: 'WebcastGiftMessage', decodedData: { data: {} } }, // The direct connection has gifts.
      { method: 'WebcastChatMessage' }, // Not readable.
    ] } };
  };
  const list = await chatFrom(Buffer.from('frame').toString('base64'), decode);
  assert.deepEqual(list.map(([type]) => type), ['chat', 'emote', 'questionNew']);
  assert.deepEqual(await chatFrom('', async () => ({})), []);
});

test('without a TikTok sign-in nothing is read', async () => {
  const fakeSession = {
    getUserAgent: () => 'Mozilla/5.0 Chrome/156.0 ignite/2.0.6 Electron/45.7.0 Safari/537.36',
    setUserAgent(ua) { this.ua = ua; },
    setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
    webRequest: { onBeforeRequest() {} },
    cookies: { get: async () => [] },
  };
  let windows = 0;
  const electron = { app: { whenReady: async () => {} }, session: { fromPartition: () => fakeSession }, BrowserWindow: class { constructor() { windows += 1; } } };
  const browser = new TikTokBrowser({ electron });
  assert.equal(await browser.signedIn(), false);
  assert.equal(await browser.read('ember', async () => null, () => {}), null);
  assert.equal(windows, 0);
  assert.equal(fakeSession.ua, 'Mozilla/5.0 Chrome/156.0 Safari/537.36');
});
