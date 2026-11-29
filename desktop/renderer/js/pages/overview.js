import { h, replace } from '../dom.js';
import { dialog } from '../forms.js';
import { icon } from '../icons.js';
import { logo } from '../logos.js';
import { ago, duration } from '../format.js';
import { act, badge, button, empty, liveView, platformName, toast } from '../ui.js';
import { checklist } from '../progress.js';

const TIPS = [
  { title: 'Level Up Your Streams', text: 'Discover new overlays, alerts, and tools to make your streams stand out.', page: 'overlays' },
  { title: 'Play Music in Ignite', text: 'Let chat request songs and play them right here on your PC.', page: 'music' },
  { title: 'Make It Yours', text: 'Pick your colours and choose a glass or solid window.', page: 'themes' },
];

export default function overview(ctx) {
  const el = h('div', { class: 'page overview' });
  const local = { tip: 0, menu: false };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const name = s.ignite_account && s.ignite_account.username;
    const obsUp = !!(s.obs && s.obs.connected);
    const items = checklist(s, ctx.checks);
    const done = items.filter((i) => i.done).length;
    return [
      h('div', { class: 'welcome' },
        h('div', { class: 'welcome-mark' }, logo('rocket', 64)),
        h('div', { style: { flex: 1 } }, h('h1', null, name ? `Welcome back, ${name}!` : 'Welcome to IgniteLive!'),
          h('p', { class: 'muted' }, s.live ? 'You are live. Have a great stream.' : 'Ready to go live? Let\'s make it happen.')),
        goLive(ctx, s, obsUp, local, redraw)),
      h('div', { class: 'grid mock-top' }, checklistCard(ctx, items, done), statusCard(s, obsUp), tipCard(ctx, local, redraw)),
      h('div', { class: 'grid mock-bottom' }, activity(ctx, s), platforms(ctx, s), quick(ctx)),
    ];
  });
  return { el, watch: ['live', 'obs', 'status', 'platforms', 'settings', 'chat', 'key', 'ignite_account', 'reports'], update: redraw };
}

function goLive(ctx, s, obsUp, local, redraw) {
  const run = (name) => () => { local.menu = false; redraw(); return act(() => window.ignite.command(name)); };
  const need = (fn) => () => (obsUp ? fn() : toast('Connect OBS first', 'info'));
  const main = h('button', { class: 'golive-main', type: 'button', title: obsUp ? '' : 'Connect OBS first',
    onClick: need(() => act(() => window.ignite.command(s.live ? 'stop_stream' : 'start_stream'))) }, icon('broadcast', 22), s.live ? 'End Stream' : 'Go Live');
  const more = h('button', { class: 'golive-more', type: 'button', 'aria-label': 'More ways to start', 'aria-expanded': String(local.menu),
    onClick: () => { local.menu = !local.menu; redraw(); } }, icon('chevron', 16));
  return h('div', { class: `golive ${s.live ? 'live' : ''}` }, main, more, local.menu ? h('div', { class: 'menu', role: 'menu' },
    h('button', { role: 'menuitem', type: 'button', onClick: need(run(s.live ? 'stop_stream' : 'start_stream')) }, s.live ? 'Stop streaming' : 'Start streaming'),
    h('button', { role: 'menuitem', type: 'button', onClick: need(run('send_key')) }, 'Put the stream key in OBS'),
    h('button', { role: 'menuitem', type: 'button', onClick: () => ctx.go('stream') }, 'Open Stream Control')) : null);
}

function panel(title, body, action, cls = '') {
  return h('section', { class: `card panel ${cls}` }, h('header', null, h('h2', null, title), action), body);
}

function prog(done, total) {
  return h('div', { class: 'prog' }, h('i', { style: { width: `${(done / total) * 100}%` } }));
}

function checklistCard(ctx, items, done) {
  return h('section', { class: 'card panel checklist' },
    h('header', null, h('h2', null, 'Stream Preparation Checklist'), h('span', { class: 'count-text' }, `${done} / ${items.length}`)),
    prog(done, items.length),
    h('div', { class: 'checks' }, items.map((i) => h('button', { class: 'check-row', type: 'button', onClick: () => ctx.go(i.page) },
      h('span', { class: `check ${i.done ? 'done' : ''}` }, i.done ? icon('check', 13) : null), h('span', null, i.text)))),
    h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
      h('button', { class: 'btn outline', type: 'button', onClick: openFullCheck }, 'View Details', icon('arrow', 16))));
}

function statusCard(s, obsUp) {
  const last = (s.reports || [])[0];
  const when = last && (typeof last.started === 'number' ? (last.started < 1e12 ? last.started * 1000 : last.started) : Date.parse(last.started));
  return panel('Stream Status', h('div', { class: 'stack', style: { gap: '14px' } },
    h('div', { class: 'status-big' }, h('span', { class: `big-dot ${s.live ? 'live' : 'ok'}` }), h('span', null, s.live ? 'Live' : 'Offline')),
    h('div', { class: 'muted' }, s.live ? 'Your stream is on the air.' : 'Your stream is currently offline.'),
    h('button', { class: 'btn outline wide', type: 'button', onClick: () => (obsUp ? act(() => window.ignite.command(s.live ? 'stop_stream' : 'start_stream')) : toast('Connect OBS first', 'info')) },
      icon(s.live ? 'stop' : 'play', 16), s.live ? 'Stop Streaming' : 'Start Streaming'),
    h('div', { class: 'last' }, h('div', { class: 'muted' }, 'Last Stream'),
      last && Number.isFinite(when) ? h('div', null, `${ago(when)}  •  ${duration(last.duration_min)}`) : h('div', { class: 'muted' }, 'No finished streams yet'))), null, 'status');
}

function tipCard(ctx, local, redraw) {
  const tip = TIPS[local.tip];
  return h('section', { class: `card tip art-${local.tip}` },
    h('div', { class: 'art', 'aria-hidden': 'true' }, icon(['overlays', 'music', 'themes'][local.tip], 84)),
    h('div', { class: 'tip-body' }, h('h2', null, tip.title), h('p', null, tip.text),
      h('div', { class: 'row between' }, h('button', { class: 'btn primary', type: 'button', onClick: () => ctx.go(tip.page) }, 'Explore Features', icon('arrow', 16)),
        h('div', { class: 'dots' }, TIPS.map((_, i) => h('button', { type: 'button', 'aria-label': `Tip ${i + 1}`, 'aria-pressed': String(i === local.tip), onClick: () => { local.tip = i; redraw(); } }))))));
}

const ICON_OF = { gift: 'gift', follow: 'heart', comment: 'chat', join: 'viewers' };

function activity(ctx, s) {
  const rows = s.chat.filter((m) => m.kind !== 'join').slice(-4).reverse();
  const link = h('button', { class: 'link', type: 'button', onClick: () => ctx.go('chat') }, 'View All', icon('arrow', 14));
  return panel('Recent Activity', rows.length ? h('div', { class: 'list' }, rows.map((m) => h('div', { class: 'list-row' },
    h('span', { class: `ico ${m.kind}` }, icon(ICON_OF[m.kind] || 'chat', 20)),
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', { class: 'ellipsis' }, m.kind === 'gift' ? `New Gift` : m.kind === 'follow' ? 'New Follower' : 'New Chat Message'),
      h('div', { class: 'muted small ellipsis' }, m.kind === 'gift' ? `${m.name} sent ${m.count} × ${m.gift}` : m.kind === 'follow' ? `${m.name} joined the community` : `${m.name}: ${m.text}`)),
    h('span', { class: 'muted small' }, ago(m.at)))))
    : empty('Nothing yet', 'Gifts, followers and chat show up here while you stream.'), link, 'activity');
}

function platforms(ctx, s) {
  const link = h('button', { class: 'link', type: 'button', onClick: () => ctx.go('stream') }, 'Manage', icon('arrow', 14));
  return panel('Your Platforms', h('div', { class: 'list' }, ['twitch', 'youtube', 'tiktok'].map((key) => {
    const p = (s.platforms || {})[key] || {};
    return h('div', { class: 'list-row plat' }, h('span', { class: 'plat-logo' }, logo(key, 34)),
      h('div', { style: { flex: 1 } }, platformName(key), p.channel ? h('span', { class: 'muted small' }, `  ${p.channel}`) : null), p.live ? badge('Live', 'err') : null,
      h('span', { class: `state ${p.connected ? 'ok' : ''}` }, p.connected ? h('span', { class: 'row', style: { gap: '8px' } }, h('i', { class: 'dot ok' }), 'Connected') : p.channel ? 'Not connected' : 'Not set up'));
  })), link, 'platforms');
}

function quick(ctx) {
  const row = (iconName, title, hint, onClick, external) => h('button', { class: 'quick-row', type: 'button', onClick },
    h('span', { class: 'ico' }, icon(iconName, 22)), h('span', { style: { flex: 1, textAlign: 'left' } }, h('div', null, title), hint ? h('div', { class: 'muted small' }, hint) : null),
    external ? icon('external', 18) : null);
  return panel('Quick Actions', h('div', { class: 'stack', style: { gap: '8px' } },
    row('overlays', 'Open Overlays', null, () => ctx.go('overlays')),
    row('key', 'Check Streamlabs Access', 'Verify your TikTok LIVE access', () => act(() => window.ignite.openExternal('tiktok_access')), true),
    row('analytics', 'View Analytics', null, () => ctx.go('analytics')),
    row('themes', 'Change Theme', null, () => ctx.go('themes'))), null, 'quick');
}

/** Ignite's own look over everything before a stream: OBS, the key, overlays in your scene, sounds, rules. */
function openFullCheck() {
  const body = h('div', { class: 'skeleton', style: { height: '160px' } });
  const view = dialog('Before you go live', () => [body,
    h('div', { class: 'muted small' }, 'Ignite checks what it can see. Anything it cannot check is left out rather than guessed at.')]);
  window.ignite.query('checklist').then((result) => {
    const checks = result && result.ok ? result.data : null;
    if (!checks) { replace(body, h('div', { class: 'note' }, 'Ignite could not run the check just now.')); return; }
    replace(body, h('div', { class: 'list' }, checks.map((c) => h('div', { class: 'list-row' },
      h('span', { class: `check ${c.status === 'ok' ? 'done' : ''}` }, c.status === 'ok' ? icon('check', 13) : null),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', null, c.title),
        c.detail ? h('div', { class: 'muted small' }, c.detail) : null),
      c.status === 'ok' ? null : badge(c.status === 'warn' ? 'Worth a look' : 'Needs you', c.status === 'warn' ? 'warn' : 'err')))));
  }).catch(() => replace(body, h('div', { class: 'note' }, 'Ignite could not run the check just now.')));
  return view;
}
