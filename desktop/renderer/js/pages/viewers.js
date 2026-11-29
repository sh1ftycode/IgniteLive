import { h } from '../dom.js';
import { ago, initials, number } from '../format.js';
import { number as numberField, dialog, footer } from '../forms.js';
import { act, ask, badge, button, card, empty, liveView, platformName, tabs } from '../ui.js';
import { confirm } from '../confirm.js';

export default function viewers(ctx) {
  const el = h('div', { class: 'page' });
  const local = { tab: 'here', query: '', people: [], currency: 'points', loading: false };
  const list = h('div');

  const search = h('input', { class: 'input', placeholder: 'Find someone', style: { maxWidth: '280px' }, 'aria-label': 'Find a viewer' });
  let timer;
  const load = async () => {
    local.loading = true;
    const result = await ask('viewers', { search: local.query }, 'The viewers could not be loaded.');
    local.loading = false;
    if (result && result.ok) { local.people = result.data; local.currency = result.currency; }
    draw();
  };
  search.addEventListener('input', () => { local.query = search.value; clearTimeout(timer); timer = setTimeout(load, 250); });

  const draw = liveView(list, () => {
    const s = ctx.store.state;
    if (local.tab === 'here') return hereCard(s);
    if (local.tab === 'boards') return boardsCard(s);
    return allCard(ctx, s, local, load);
  });

  const bar = tabs([['here', 'Here now'], ['all', 'Everyone'], ['boards', 'Leaderboards']], 'here', (t) => {
    local.tab = t;
    search.hidden = t !== 'all';
    draw();
    if (t === 'all' && !local.people.length) load();
  });
  search.hidden = true;

  el.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Viewers'),
    h('p', null, 'Who is watching, what they have done, and the points they have earned.')), search), bar, list);
  return { el, watch: ['audience', 'leaderboards', 'settings', 'tiktok_account'], update: draw };
}

function hereCard(s) {
  const a = s.audience || { people: [], total: 0 };
  return card(`Here now (${number(a.total)})`, a.people.length ? h('div', { class: 'list' }, a.people.map((p) => h('div', { class: 'list-row' },
    avatar(p), h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', { class: 'ellipsis' }, p.name, ' ', ...(p.badges || []).map((b) => badge(b, b === 'moderator' ? 'blue' : ''))),
      h('div', { class: 'muted small' }, `${platformName(p.platform)} · ${p.in_chat ? 'in chat' : 'watching'}${p.idle_s > 60 ? ` · quiet for ${Math.round(p.idle_s / 60)} min` : ''}`)),
    moderationButtons(s, p))))
    : empty('Nobody to show', 'Viewers appear while a chat is connected. Platforms only tell Ignite about people who chat or are listed.'));
}

function allCard(ctx, s, local, reload) {
  const rows = local.people;
  return card(`Everyone Ignite has seen${rows.length ? ` (${number(rows.length)})` : ''}`,
    h('div', { class: 'stack' },
      rows.length ? h('div', { class: 'list' }, rows.map((v) => h('div', { class: 'list-row' },
        avatar(v), h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'ellipsis' }, v.name),
          h('div', { class: 'muted small' }, `${platformName(v.platform)} · ${number(v.messages)} messages · ${number(v.coins)} coins · last seen ${v.last_seen ? ago(v.last_seen * 1000) : 'never'}`)),
        h('span', { class: 'mono' }, `${number(v.points)} ${local.currency}`),
        button({ label: 'Points', small: true, onClick: () => openPoints(v, local.currency, reload) }),
        moderationButtons(s, v))))
        : local.loading ? h('div', { class: 'skeleton', style: { height: '120px' } })
          : empty('Nobody yet', 'Ignite remembers viewers once they have chatted or sent something.'),
      h('div', { class: 'row wrap' },
        button({ label: 'What viewers see', small: true, onClick: () => act(() => window.ignite.call('test_points')) }),
        button({ label: 'Reset everyone’s points', small: true, variant: 'danger', onClick: async () => {
          if (await confirm('Reset every viewer’s points?', 'This cannot be undone.', 'Reset')) {
            await act(() => window.ignite.call('reset_all_points'), { ok: 'Points reset.' });
            reload();
          }
        } }),
        button({ label: 'Points settings', small: true, variant: 'ghost', onClick: () => ctx.go('preferences') }))));
}

function boardsCard(s) {
  const boards = s.leaderboards || {};
  const keys = Object.keys(boards).filter((k) => ((boards[k] || {}).rows || []).length);
  const one = (key) => {
    const board = boards[key];
    return card(board.title, h('div', { class: 'list' }, board.rows.slice(0, 10).map((row, i) => h('div', { class: 'list-row' },
      h('span', { class: 'rank' }, String(i + 1)),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'ellipsis' }, row.name),
        h('div', { class: 'muted small' }, row.platform_name || platformName(row.platform))),
      h('span', { class: 'mono' }, `${number(row.value)} ${board.unit}`)))));
  };
  return h('div', { class: 'stack' },
    keys.length ? h('div', { class: 'grid cols-2' }, keys.map(one))
      : card(null, empty('No leaders yet', 'Leaderboards fill up as viewers chat, like and send gifts.')),
    h('div', { class: 'row' }, button({ label: 'Show on the overlay', small: true, onClick: () => act(() => window.ignite.call('test_leaderboard')) })));
}

function avatar(p) {
  return p.avatar ? h('img', { class: 'avatar', alt: '', loading: 'lazy', src: `ignite-image://img/?url=${encodeURIComponent(p.avatar)}` })
    : h('div', { class: 'avatar' }, initials(p.name));
}

/** Blocking works everywhere; TikTok's own mute and kick only when your account allows it. */
function moderationButtons(s, viewer) {
  const blocked = (s.settings.blocked_users || []).includes(viewer.key);
  const canTikTok = viewer.platform === 'tiktok' && s.tiktok_account && s.tiktok_account.moderation;
  return h('div', { class: 'row', style: { gap: '4px' } },
    canTikTok ? button({ label: 'Mute', small: true, variant: 'ghost', onClick: () => act(() => window.ignite.call('tiktok_moderate', { key: viewer.key, action: 'mute', amount: 300 }), { ok: 'Muted for 5 minutes.' }) }) : null,
    canTikTok ? button({ label: 'Kick', small: true, variant: 'ghost', onClick: async () => {
      if (await confirm(`Kick ${viewer.name} from your LIVE?`, '', 'Kick')) await act(() => window.ignite.call('tiktok_moderate', { key: viewer.key, action: 'kick' }), { ok: 'Kicked.' });
    } }) : null,
    button({ label: blocked ? 'Unblock' : 'Block', small: true, variant: blocked ? '' : 'ghost',
      onClick: () => act(() => window.ignite.call('block_viewer', { entry: viewer.key, blocked: !blocked }),
        { ok: blocked ? 'Unblocked.' : 'Blocked: Ignite ignores them everywhere.' }) }));
}

function openPoints(viewer, currency, reload) {
  const draft = { amount: viewer.points };
  const view = dialog(`${viewer.name}’s ${currency}`, (close) => [
    numberField(draft, 'amount', `How many ${currency}`, { max: 100000000 }),
    footer(close, async () => {
      await act(() => window.ignite.call('set_viewer_points', { key: viewer.key, amount: draft.amount }), { ok: 'Saved.' });
      close();
      reload();
    }),
  ]);
  return view;
}

