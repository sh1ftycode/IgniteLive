import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TikTokBrowser, eventsFrom, livePage, profileHasUser, signedInName, isVideo } = require('../main/tiktok-browser.js');

test('only the LIVE video is kept from downloading', () => {
  assert.equal(isVideo('https://pull-f5-tt02.tiktokcdn-us.com/stage/stream-123_or4.flv?expire=1'), true);
  assert.equal(isVideo('https://pull-hls-f16.tiktokcdn.com/game/stream/index.m3u8'), true);
  assert.equal(isVideo('https://webcast.us.tiktok.com/webcast/im/fetch/'), false);
  assert.equal(isVideo('https://lf16-tiktok-web.tiktokcdn-us.com/obj/app.js'), false);
  assert.equal(isVideo('not a url'), false);
});

test('a WebSocket frame gives every event Ignite reads, sorted as the library sorts them', async () => {
  const messages = [
    { method: 'WebcastChatMessage', decodedData: { data: { content: 'hi' } } },
    { method: 'WebcastEmoteChatMessage', decodedData: { data: { emoteList: [] } } },
    { method: 'WebcastQuestionNewMessage', decodedData: { data: { data: { content: 'why?' } } } },
    { method: 'WebcastGiftMessage', decodedData: { data: { repeatCount: 1 } } },
    { method: 'WebcastSocialMessage', decodedData: { data: { common: { displayText: { key: 'pm_mt_msg_viewer_follow' } } } } },
    { method: 'WebcastSocialMessage', decodedData: { data: { common: { displayText: { key: 'pm_mt_msg_viewer_share' } } } } },
    { method: 'WebcastSocialMessage', decodedData: { data: { common: { displayText: { key: 'something_else' } } } } },
    { method: 'WebcastLikeMessage', decodedData: { data: { count: 3 } } },
    { method: 'WebcastMemberMessage', decodedData: { data: {} } },
    { method: 'WebcastRoomUserSeqMessage', decodedData: { data: { total: '5' } } },
    { method: 'WebcastControlMessage', decodedData: { data: { action: 1 } } }, // Paused: not an end.
    { method: 'WebcastControlMessage', decodedData: { data: { action: 3 } } },
    { method: 'WebcastRankUpdateMessage', decodedData: { data: {} } },
    { method: 'WebcastChatMessage' }, // Not readable.
  ];
  const decode = async (bytes) => {
    assert.equal(Buffer.from(bytes).toString(), 'frame');
    return { protoMessageFetchResult: { messages } };
  };
  const frame = await eventsFrom(Buffer.from('frame').toString('base64'), decode);
  assert.deepEqual(frame.events.map(([type]) => type),
    ['chat', 'emote', 'questionNew', 'gift', 'follow', 'share', 'like', 'member', 'roomUser', 'streamEnd']);
  assert.equal(frame.messages, messages);
  assert.deepEqual(await eventsFrom('', async () => ({})), { events: [], messages: [] });
});

const sigi = (state) => `<html><script id="SIGI_STATE" type="application/json">${JSON.stringify(state)}</script></html>`;

test('the LIVE page says whether the LIVE is on, with its title, cover and followers', () => {
  const info = (status) => ({ LiveRoom: { liveRoomUserInfo: {
    user: { uniqueId: 'ember' }, stats: { followerCount: 1200 },
    liveRoom: { status, title: 'Late night games', coverUrl: 'https://p16.example/cover.jpg' },
  } } });
  assert.deepEqual(livePage(sigi(info(2))), { state: 'live', title: 'Late night games', cover: 'https://p16.example/cover.jpg', followers: 1200 });
  assert.equal(livePage(sigi(info(4))).state, 'offline');
  assert.deepEqual(livePage(sigi({ CurrentRoom: {} })), { state: 'unknown' }); // Never live, or no such user.
  assert.equal(livePage('<html>a captcha</html>'), null);
  assert.equal(livePage(sigi({}).replace('}', '')), null);
});

test('the profile page tells a user from a name TikTok does not have', () => {
  const page = (detail) => `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.user-detail': detail } })}</script>`;
  assert.equal(profileHasUser(page({ statusCode: 0, userInfo: { user: { uniqueId: 'nasa' } } })), true);
  assert.equal(profileHasUser(page({ statusCode: 10221 })), false);
  assert.equal(profileHasUser(page({ statusCode: 10000 })), null);
  assert.equal(profileHasUser('<html></html>'), null);
});

test('reading needs no TikTok sign-in, and comments do', async () => {
  let signedIn = false;
  const fakeSession = {
    getUserAgent: () => 'Mozilla/5.0 Chrome/156.0 ignite/2.0.6 Electron/45.7.0 Safari/537.36',
    setUserAgent(ua) { this.ua = ua; },
    setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
    webRequest: { onBeforeRequest() {} },
    cookies: { get: async () => (signedIn ? [{ value: 'abc' }] : []) },
  };
  const loaded = [];
  const commands = [];
  let boxText = '';
  let shown = null;
  class FakeWindow {
    constructor() {
      shown = this;
      this.webContents = {
        on() {}, setWindowOpenHandler() {}, setAudioMuted() {},
        debugger: { attach() {}, sendCommand: async (method, params) => { commands.push([method, params]); if (method === 'Input.insertText') boxText = params.text; if (method === 'Input.dispatchKeyEvent' && params.type === 'keyUp') boxText = ''; }, on() {} },
        executeJavaScript: async (script) => (script.includes("return 'none'") ? (boxText ? 'busy' : 'ok') : !boxText),
      };
    }
    on(event, listener) { if (event === 'close') this.closing = listener; }
    async loadURL(url) { loaded.push(url); }
    isDestroyed() { return false; }
    destroy() {}
    show() { this.visible = true; }
    focus() {}
    hide() { this.visible = false; }
  }
  const electron = { app: { whenReady: async () => {} }, session: { fromPartition: () => fakeSession }, BrowserWindow: FakeWindow };
  const browser = new TikTokBrowser({ electron });
  assert.equal(await browser.signedIn(), false);
  const reader = await browser.read('ember', async () => null, { onFrame() {}, onEnd() {} });
  assert.ok(reader);
  assert.deepEqual(loaded, ['about:blank', 'https://www.tiktok.com/@ember/live']);
  await assert.rejects(browser.sendChat('hi'), /Sign in to TikTok/);
  signedIn = true;
  await browser.sendChat('  hello   chat  ');
  assert.deepEqual(commands.filter(([m]) => m.startsWith('Input.')).map(([m, p]) => p.text || p.type),
    ['hello chat', 'rawKeyDown', '\r', 'keyUp']);
  boxText = 'half typed';
  await assert.rejects(browser.sendChat('hi'), /already has text/);
  boxText = '';
  assert.equal(browser.showPage(), true);
  assert.equal(shown.visible, true);
  let prevented = false;
  shown.closing({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true, 'closing the page only hides it');
  assert.equal(shown.visible, false);
  reader.stop();
  assert.equal(browser.showPage(), false, 'nothing to show once reading stops');
  await assert.rejects(browser.sendChat('hi'), /not reading/);
  await assert.rejects(browser.moderate('123', 'mute'), /not reading/);
  await assert.rejects(browser.moderate('12; alert(1)', 'mute'), /TikTok id/);
  await assert.rejects(browser.moderate('123', 'mod'), /can't do that/);
  assert.equal(fakeSession.ua, 'Mozilla/5.0 Chrome/156.0 Safari/537.36');
});

test('any TikTok page names the signed-in account', () => {
  const page = (user) => `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.app-context': { user } } })}</script>`;
  assert.equal(signedInName(page({ uniqueId: 'shifty.mc_u', nickName: 'Shifty' })), 'shifty.mc_u');
  assert.equal(signedInName(page({})), '');
  assert.equal(signedInName(page({ uniqueId: '<b>' })), '');
  assert.equal(signedInName('<html></html>'), '');
});
