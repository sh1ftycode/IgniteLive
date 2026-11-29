// View → Simulate events: fake gifts, follows, likes, shares, comments and viewer counts, to test a setup offline.
// Simulated events run through rules, goals, games, overlays and speech, but never reach reports, points or leaderboards.

import { h } from './dom.js';
import { act, button } from './ui.js';
import { choice, dialog, number, text } from './forms.js';

const ROLES = [['viewer', 'Viewer'], ['follower', 'Follower'], ['mod', 'Moderator']];
const PLATFORMS = [['tiktok', 'TikTok'], ['twitch', 'Twitch'], ['youtube', 'YouTube']];

export function openSimulator() {
  const who = { name: 'Test viewer', role: 'follower', platform: 'tiktok' };
  const f = { gift: 'Rose', count: 1, coins: 1, likes: 50, comment: '!sr Never Gonna Give You Up - Rick Astley', viewers: 25 };
  const send = (kind, extra = {}) => act(() => window.ignite.command('simulate', {
    kind, user: who.name, role: who.role, platform: who.platform, ...extra,
  }));
  // A combo: a tick per gift (they flood chat, and fade fast), then the total, which counts.
  const combo = async () => {
    const timers = [];
    for (let count = 1; count < f.count; count += 1) {
      timers.push(setTimeout(() => send('gift', { gift: f.gift, count, diamonds: f.coins, streaking: true }), 150 * count));
    }
    timers.push(setTimeout(() => send('gift', { gift: f.gift, count: f.count, diamonds: f.coins }), 150 * f.count));
    return timers;
  };
  const row = (label, fields, onSend) => h('div', { class: 'row between wrap sim-row' },
    h('b', null, label),
    h('div', { class: 'row wrap' }, ...fields, button({ label: 'Send', small: true, onClick: onSend })));

  dialog('Simulate events', () => [
    h('p', { class: 'muted small' }, 'Test your rules, goals, games and overlays without going live. Simulated events never count in stream reports, points or leaderboards.'),
    h('div', { class: 'grid cols-3' }, text(who, 'name', 'As', { max: 40 }), choice(who, 'role', 'Role', ROLES), choice(who, 'platform', 'Platform', PLATFORMS)),
    row('Gift', [text(f, 'gift', 'Gift', { max: 60 }), number(f, 'count', 'Count', { min: 1, max: 999 }), number(f, 'coins', 'Coins each', { min: 0, max: 100000 })],
      () => send('gift', { gift: f.gift, count: f.count, diamonds: f.coins })),
    row('Gift combo', [], combo),
    row('Follow', [], () => send('follow')),
    row('Joins', [], () => send('join')),
    row('Likes', [number(f, 'likes', 'Likes', { min: 1, max: 10000 })], () => send('like', { count: f.likes })),
    row('Share', [], () => send('share')),
    row('Comment', [text(f, 'comment', 'Message', { max: 300 })], () => send('comment', { text: f.comment })),
    row('Viewer count', [number(f, 'viewers', 'Viewers', { min: 0, max: 1000000 })], () => send('viewers', { count: f.viewers, platform: who.platform })),
  ], { wide: true });
}
