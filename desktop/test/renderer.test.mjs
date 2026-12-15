import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, CHAT_KEPT } from '../renderer/js/store.js';
import { label, ago, duration, initials } from '../renderer/js/format.js';
import { atBottom } from '../renderer/js/virtual-list.js';
import { matches } from '../renderer/js/palette.js';
import { matchesKeyword } from '../renderer/js/pages/chat.js';
import { groupOf, listed } from '../renderer/js/pages/preferences.js';
import { checklist, guideProgress } from '../renderer/js/progress.js';
import { BANDS, bandEdges, bandLevels, beatFollower } from '../renderer/js/levels.js';

// Pages import without a browser; they only touch the document when something is drawn.

test('raw setting names become readable', () => {
  assert.equal(label('Feedback_Requests'), 'Feedback Requests');
  assert.equal(label('obs_live_scene'), 'OBS Live Scene');
  assert.equal(label('close_to_tray'), 'Close to Tray');
  assert.equal(label('tts_max_chars'), 'TTS Max Chars');
});

test('times and names read plainly', () => {
  assert.equal(ago(1000, 1000), 'just now');
  assert.equal(ago(0, 90_000), '2 min ago');
  assert.equal(duration(75), '1 h 15 min');
  assert.equal(duration(0), '–');
  assert.equal(initials('big fan'), 'BF');
});

test('the store tells watchers once, and only about their own keys', async () => {
  const store = createStore();
  let chatCalls = 0;
  let liveCalls = 0;
  store.watch(['chat'], () => { chatCalls += 1; });
  store.watch(['live'], () => { liveCalls += 1; });
  store.apply({ t: 'state', d: { live: false, settings: {} } });
  store.apply({ t: 'chat', d: { id: 1 } });
  store.apply({ t: 'chat', d: { id: 2 } });
  await Promise.resolve();
  assert.equal(chatCalls, 1); // Two messages, one redraw.
  assert.equal(liveCalls, 1);
  store.apply({ t: 'patch', k: 'live', d: true });
  await Promise.resolve();
  assert.equal(store.state.live, true);
  assert.equal(chatCalls, 1);
  assert.equal(liveCalls, 2);
});

test('chat history is bounded so long streams do not grow memory', () => {
  const store = createStore();
  for (let i = 0; i < CHAT_KEPT + 50; i += 1) store.apply({ t: 'chat', d: { id: i } });
  assert.equal(store.state.chat.length, CHAT_KEPT);
  assert.equal(store.state.chat.at(-1).id, CHAT_KEPT + 49);
  store.apply({ t: 'chat_history', d: [] });
  assert.equal(store.state.chat.length, 0);
});

test('the same state again redraws nothing', async () => {
  const store = createStore();
  const seen = [];
  store.watch(['settings', 'status', 'live'], (_state, changed) => { seen.push([...changed].sort()); });
  store.apply({ t: 'state', d: { live: false, settings: { a: 1 }, status: { obs: { state: 'connected' } } } });
  await Promise.resolve();
  store.apply({ t: 'state', d: { live: false, settings: { a: 1 }, status: { obs: { state: 'connected' } } } });
  store.apply({ t: 'patch', k: 'status', d: { obs: { state: 'connected' } } });
  await Promise.resolve();
  assert.equal(seen.length, 1);
  store.apply({ t: 'state', d: { live: false, settings: { a: 2 }, status: { obs: { state: 'connected' } } } });
  await Promise.resolve();
  assert.deepEqual(seen[1], ['settings', 'updatedAt']);
});

test('unsubscribed watchers are not called', async () => {
  const store = createStore();
  let calls = 0;
  const stop = store.watch('*', () => { calls += 1; });
  stop();
  store.apply({ t: 'patch', k: 'live', d: true });
  await Promise.resolve();
  assert.equal(calls, 0);
});

test('the chat list knows when you are reading the latest lines', () => {
  assert.ok(atBottom({ scrollTop: 600, viewport: 400, total: 1000 }));
  assert.equal(atBottom({ scrollTop: 100, viewport: 400, total: 1000 }), false);
});

test('the search finds pages, settings and actions', () => {
  const list = [{ title: 'Go to Overlays', kind: 'Page' }, { title: 'Reload every overlay', kind: 'Action' }, { title: 'Max Queue', kind: 'Setting' }];
  assert.equal(matches(list, 'overlay').length, 2);
  assert.equal(matches(list, 'max q')[0].title, 'Max Queue');
  assert.equal(matches(list, '').some((a) => a.kind === 'Setting'), false);
  assert.equal(matches(list, 'zzz').length, 0);
});

test('chat keywords match anywhere, ignoring case', () => {
  assert.ok(matchesKeyword('Please play Despacito', ['despacito']));
  assert.equal(matchesKeyword('hello', []), false);
  assert.equal(matchesKeyword(undefined, ['a']), false);
});

test('preferences list only simple settings, in plain groups', () => {
  const settings = { close_to_tray: true, volume: 5, tts_rate: 0, obs_record_while_live: false, blocked_words: [], action_rules: [{}], bg_hue: 3, custom_x: 'a', auto_update: true };
  const keys = listed(settings);
  assert.ok(keys.includes('volume'), 'volume is listed');
  // Settings with a section of their own are not repeated in the generic lists.
  for (const hidden of ['action_rules', 'bg_hue', 'auto_update', 'tts_rate', 'blocked_words', 'close_to_tray']) {
    assert.ok(!keys.includes(hidden), `${hidden} is not in the generic list`);
  }
  assert.equal(groupOf('tts_rate'), 'speech');
  assert.equal(groupOf('blocked_words'), 'moderation');
  assert.equal(groupOf('panic_tts'), 'panic');
  assert.equal(groupOf('volume'), 'music');
  assert.equal(groupOf('custom_x'), 'advanced');
});

test('the checklist reflects the real state', () => {
  const none = checklist({ obs: { connected: false }, key: { present: false }, settings: { stream_title: '' } });
  assert.deepEqual(none.map((i) => i.done), [false, false, false, false, false]);
  const all = checklist({ obs: { connected: true }, key: { present: true }, settings: { stream_title: 'Hi' } }, { overlays: true, alerts: true });
  assert.ok(all.every((i) => i.done));
  const state = { platforms: { tiktok: { channel: 'me' } }, obs: { connected: true }, key: { present: false }, settings: {} };
  assert.deepEqual(guideProgress(state, { overlays: true }), { done: 3, total: 6 });
});

test('TikTok access status is said in words, never as a code', async () => {
  const { accessText } = await import('../renderer/js/ui.js');
  assert.match(accessText('never_applied', false), /have not applied/);
  assert.match(accessText('anything_else', false), /has not granted/);
  assert.doesNotMatch(accessText('never_applied', false), /_/);
  assert.match(accessText('never_applied', true), /lets this account go live/);
});

test('rule and action editors know which fields each kind needs', async () => {
  const { triggerFields, actionFields, blankRule } = await import('../renderer/js/rule-editor.js');
  assert.deepEqual(triggerFields('gift'), ['gifts', 'min_coins', 'max_coins']);
  assert.deepEqual(triggerFields('follow'), []);
  assert.ok(actionFields('source').includes('mode'));
  assert.ok(actionFields('sound').includes('target'));
  assert.deepEqual(actionFields('unknown'), []);
  const rule = blankRule('gift');
  assert.equal(rule.trigger.kind, 'gift');
  assert.equal(rule.actions.length, 1);
});

test('the visualizer bands cover low to high notes without gaps', () => {
  const edges = bandEdges(48000, 2048);
  assert.equal(edges.length, BANDS);
  for (const [from, to] of edges) assert.ok(from >= 1 && to > from && to <= 1024);
  for (let i = 1; i < edges.length; i += 1) assert.ok(edges[i][0] >= edges[i - 1][0]);
  const data = new Uint8Array(1024);
  data[edges[0][0]] = 200;
  data[edges[BANDS - 1][1] - 1] = 90;
  const levels = bandLevels(data, edges);
  assert.equal(levels[0], 200);
  assert.equal(levels[BANDS - 1], 90);
});

test('a bass hit is a beat that then falls away', () => {
  const follow = beatFollower();
  const quiet = new Array(BANDS).fill(20);
  const loud = new Array(BANDS).fill(20).fill(230, 0, 6);
  let t = 0;
  for (let i = 0; i < 30; i += 1) assert.equal(follow(quiet, (t += 33)), 0);
  assert.equal(follow(loud, (t += 33)), 1);
  const after = follow(quiet, (t += 33));
  assert.ok(after > 0 && after < 1);
  assert.equal(follow(loud, (t += 33)), after * 0.82 >= 0.01 ? Math.round(after * 0.82 * 100) / 100 : 0, 'no second hit within 240 ms');
});
