// Home's cards from the old Overview (pages/home.js puts them together).

import { h } from '../dom.js';
import { icon } from '../icons.js';
import { logo } from '../logos.js';
import { ago, number } from '../format.js';
import { act, button, empty, platformName, toast } from '../ui.js';
import { checklist } from '../progress.js';
import { openPalette } from '../palette.js';
import { checkedGoLive, openChecklist } from '../golive.js';

const TIPS = [
  { title: 'Level Up Your Streams', text: 'Discover new overlays, alerts, and tools to make your streams stand out.', page: 'overlays' },
  { title: 'Play Music in Ignite', text: 'Let chat request songs and play them right here on your PC.', page: 'music' },
  { title: 'Make It Yours', text: 'Pick your colours and choose a glass or solid window.', page: 'themes' },
];
const RATE_WINDOW_MS = 60 * 1000;

/** The greeting and the Go Live button. */
export function welcomeCard(ctx, s, local, redraw) {
  const name = s.ignite_account && s.ignite_account.username;
  return h('div', { class: 'welcome' },
    h('div', { class: 'welcome-mark' }, logo('rocket', 64)),
    h('div', { style: { flex: 1 } }, h('h1', null, name ? `Welcome back, ${name}!` : 'Welcome to IgniteLive!'),
      h('p', { class: 'muted' }, s.live ? 'You are live. Have a great stream.' : 'Ready to go live? Let\'s make it happen.')),
    goLive(s, !!(s.obs && s.obs.connected), local, redraw));
}

export function searchBar(ctx) {
  return h('button', { class: 'btn outline wide command-bar', type: 'button', onClick: () => openPalette(ctx) },
    icon('search', 16), h('span', { style: { flex: 1, textAlign: 'left' } }, 'Search or run a command…'), h('kbd', null, 'Ctrl K'));
}

function goLive(s, obsUp, local, redraw) {
  const run = (name) => () => { local.menu = false; redraw(); return act(() => window.ignite.command(name)); };
  const need = (fn) => () => (obsUp ? fn() : toast('Connect OBS first', 'info'));
  const start = need(() => checkedGoLive());
  const main = h('button', { class: 'golive-main', type: 'button', title: obsUp ? '' : 'Connect OBS first',
    onClick: s.live ? need(() => act(() => window.ignite.command('stop_stream'))) : start }, icon('broadcast', 22), s.live ? 'End Stream' : 'Go Live');
  const more = h('button', { class: 'golive-more', type: 'button', 'aria-label': 'More ways to start', 'aria-expanded': String(local.menu),
    onClick: () => { local.menu = !local.menu; redraw(); } }, icon('chevron', 16));
  return h('div', { class: `golive ${s.live ? 'live' : ''}` }, main, more, local.menu ? h('div', { class: 'menu', role: 'menu' },
    h('button', { role: 'menuitem', type: 'button', onClick: s.live ? need(run('stop_stream')) : () => { local.menu = false; redraw(); start(); } }, s.live ? 'Stop streaming' : 'Start streaming'),
    h('button', { role: 'menuitem', type: 'button', onClick: need(run('send_key')) }, 'Put the stream key in OBS'),
    h('button', { role: 'menuitem', type: 'button', onClick: openChecklist }, 'Check first')) : null);
}

/** Viewers now, chat in the last minute, gifts and new followers since Ignite opened (the same four as the PyQt overview). */
export function metrics(s) {
  const viewers = (s.stats && s.stats.total && s.stats.total.viewers) ?? null;
  const now = Date.now();
  const rate = (s.chat || []).filter((m) => m.kind === 'comment' && now - m.at < RATE_WINDOW_MS).length;
  const activity = s.activity || [];
  const gifts = activity.filter((a) => a.kind === 'gift').reduce((sum, a) => sum + (a.count || 0), 0);
  const followers = activity.filter((a) => a.kind === 'follow').length;
  const tile = (iconName, label, value, hint) => h('div', { class: 'card stat metric' },
    h('div', { class: 'label' }, icon(iconName, 16), ' ', label), h('div', { class: 'value' }, value), h('div', { class: 'muted small' }, hint));
  return h('div', { class: 'grid cols-4' },
    tile('viewers', 'Viewers', viewers == null ? '–' : number(viewers), viewers == null ? 'Shown once you are live' : 'Watching now'),
    tile('chat', 'Chat per min', number(rate), rate >= 60 ? 'Busy' : rate >= 15 ? 'Steady' : 'Quiet'),
    tile('gift', 'Gifts', number(gifts), 'Since Ignite opened'),
    tile('heart', 'New followers', number(followers), 'Since Ignite opened'));
}

function panel(title, body, action, cls = '') {
  return h('section', { class: `card panel ${cls}` }, h('header', null, h('h2', null, title), action), body);
}

function prog(done, total) {
  return h('div', { class: 'prog' }, h('i', { style: { width: `${(done / total) * 100}%` } }));
}

export function checklistCard(ctx, s) {
  const items = checklist(s, ctx.checks);
  const done = items.filter((i) => i.done).length;
  return h('section', { class: 'card panel checklist' },
    h('header', null, h('h2', null, 'Stream Preparation Checklist'), h('span', { class: 'count-text' }, `${done} / ${items.length}`)),
    prog(done, items.length),
    h('div', { class: 'checks' }, items.map((i) => h('button', { class: 'check-row', type: 'button', onClick: () => ctx.go(i.page) },
      h('span', { class: `check ${i.done ? 'done' : ''}` }, i.done ? icon('check', 13) : null), h('span', null, i.text)))),
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
      h('button', { class: 'btn outline', type: 'button', onClick: openChecklist }, 'View Details', icon('arrow', 16))));
}

export function tipCard(ctx, local, redraw) {
  const tip = TIPS[local.tip];
  return h('section', { class: `card tip art-${local.tip}` },
    h('div', { class: 'art', 'aria-hidden': 'true' }, icon(['overlays', 'music', 'themes'][local.tip], 84)),
    h('div', { class: 'tip-body' }, h('h2', null, tip.title), h('p', null, tip.text),
      h('div', { class: 'row between' }, h('button', { class: 'btn primary', type: 'button', onClick: () => ctx.go(tip.page) }, 'Explore Features', icon('arrow', 16)),
        h('div', { class: 'dots' }, TIPS.map((_, i) => h('button', { type: 'button', 'aria-label': `Tip ${i + 1}`, 'aria-pressed': String(i === local.tip), onClick: () => { local.tip = i; redraw(); } }))))));
}

const ICON_OF = { gift: 'gift', follow: 'heart', comment: 'chat', join: 'viewers', share: 'heart' };

export function activity(ctx, s) {
  const rows = (s.activity || []).slice(-4).reverse();
  const link = h('button', { class: 'link', type: 'button', onClick: () => ctx.go('alerts') }, 'View All', icon('arrow', 14));
  return panel('Recent Activity', rows.length ? h('div', { class: 'list' }, rows.map((a) => h('div', { class: 'list-row' },
    h('span', { class: `ico ${a.kind}` }, icon(ICON_OF[a.kind] || 'chat', 20)),
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', { class: 'ellipsis' }, a.kind === 'gift' ? 'New Gift' : a.kind === 'follow' ? 'New Follower' : 'Shared your LIVE'),
      h('div', { class: 'muted small ellipsis' }, a.kind === 'gift' ? `${a.name} sent ${a.count} × ${a.gift}` : a.kind === 'follow' ? `${a.name} joined the community` : `${a.name} shared`)),
    h('span', { class: 'muted small' }, ago(a.at)))))
    : empty('Nothing yet', 'Gifts, followers and shares show up here while you stream.'), link, 'activity');
}

export function quick(ctx) {
  const row = (iconName, title, hint, onClick, external) => h('button', { class: 'quick-row', type: 'button', onClick },
    h('span', { class: 'ico' }, icon(iconName, 22)), h('span', { style: { flex: 1, textAlign: 'left' } }, h('div', null, title), hint ? h('div', { class: 'muted small' }, hint) : null),
    external ? icon('external', 18) : null);
  return panel('Quick Actions', h('div', { class: 'stack', style: { gap: '8px' } },
    row('overlays', 'Open Overlays', null, () => ctx.go('overlays')),
    row('key', 'Check Streamlabs Access', 'Verify your TikTok LIVE access', () => act(() => window.ignite.openExternal('tiktok_access')), true),
    row('analytics', 'View Analytics', null, () => ctx.go('analytics')),
    row('themes', 'Change Theme', null, () => ctx.go('themes'))), null, 'quick');
}

/** The newest TikTok chat, and a box to say something in it (when TikTok is signed in on your account). */
export function chatCard(ctx, s, composer) {
  const lines = (s.chat || []).filter((m) => m.kind === 'comment').slice(-6);
  return panel('Chat', h('div', { class: 'stack' },
    lines.length ? h('div', { class: 'list' }, lines.map((m) => h('div', { class: 'list-row' },
      h('div', { style: { flex: 1, minWidth: 0 } }, h('b', null, m.name), ' ', h('span', { class: 'muted small' }, m.platform_name || platformName(m.platform)),
        h('div', { class: 'ellipsis' }, m.text))))) : empty('No messages yet', 'Chat from your connected platforms appears here.'),
    composer.el), h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
    button({ label: 'Open Chat', small: true, onClick: () => ctx.go('chat') })), 'chat');
}
