import { h } from '../dom.js';
import { ago, initials, number } from '../format.js';
import { number as numberField, check, text as textField, dialog, footer } from '../forms.js';
import { act, ask, badge, button, card, empty, liveView, platformName, saveSetting, tabs } from '../ui.js';
import { confirm } from '../confirm.js';
import { openMenuUnder } from '../menu.js';

// The points settings' defaults, as the core has them (viewers/points.py); a key missing from the settings uses these.
const POINTS_DEFAULTS = { enabled: false, currency: 'points', active: 10, chat: 1, per_coin: 1, follow: 50, share: 20,
  cost_request: 0, cost_bump: 0, cost_say: 0, cost_sound: 0, sound_prices: {} };
const ACTIVE_EVERY_MIN = 5;
const ACTIVE_WINDOW_MIN = 10;
const CHAT_COOLDOWN_S = 30;

export default function viewers(ctx) {
  const el = h('div', { class: 'page' });
  const local = { tab: 'here', query: '', people: [], currency: 'points', loading: false, points: null };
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
    if (local.tab === 'points') return pointsCard(s, local);
    return allCard(ctx, s, local, load);
  });

  const bar = tabs([['here', 'Here now'], ['all', 'Everyone'], ['points', 'Points'], ['boards', 'Leaderboards']], 'here', (t) => {
    local.tab = t;
    search.hidden = t !== 'all';
    draw();
    if (t === 'all' && !local.people.length) load();
  });
  search.hidden = true;

  el.append(h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Viewers'),
    h('p', null, 'Who is watching, what they have done, and the points they have earned.')), search), bar, list);
  return { el, watch: ['audience', 'leaderboards', 'settings', 'tiktok_account', 'sounds'], update: draw };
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
        button({ label: 'What viewers see', small: true, title: 'Shows a balance and a “not enough points” message on the overlays', onClick: () => act(() => window.ignite.call('test_points')) }),
        button({ label: 'Reset everyone’s points', small: true, variant: 'danger', onClick: async () => {
          if (await confirm('Reset every viewer’s points?', 'This cannot be undone.', 'Reset')) {
            await act(() => window.ignite.call('reset_all_points'), { ok: 'Points reset.' });
            reload();
          }
        } }))));
}

/** Points: how viewers earn them, what they cost to spend, and each sound's own price. Saved together with Apply. */
function pointsCard(s, local) {
  if (!local.points) {
    const saved = s.settings.points || {};
    local.points = { ...POINTS_DEFAULTS, ...saved, sound_prices: { ...(saved.sound_prices || {}) } };
  }
  const d = local.points;
  const names = s.settings.command_names || {};
  const catalogNames = (s.catalog && s.catalog.commands) || {};
  const name = (kind) => String(names[kind] || catalogNames[kind] || kind).split(',')[0].trim();
  const prefix = s.settings.command_prefix || '!';
  const costs = (key, label) => numberField(d, key, label, { min: 0, max: 10000000 });
  const sounds = s.sounds || [];
  const feedback = h('div', { class: 'muted small' });
  const apply = async () => {
    const config = { ...d, sound_prices: Object.fromEntries(Object.entries(d.sound_prices).filter(([, v]) => v > 0)) };
    const ok = await saveSetting({ points: config });
    feedback.textContent = ok ? (config.enabled ? 'Points settings saved.' : 'Points settings saved. Points are off: viewers don’t earn or spend any.') : 'Ignite could not save the points settings.';
    if (ok) local.points = null;
  };
  return card('Loyalty points', h('div', { class: 'stack' },
    check(d, 'enabled', 'Viewers earn and spend points'),
    textField(d, 'currency', 'Name', { placeholder: 'points', max: 30 }),
    h('h3', null, 'Earning'),
    h('div', { class: 'grid cols-2' },
      numberField(d, 'active', `Being around, every ${ACTIVE_EVERY_MIN} minutes`, { min: 0, max: 100000,
        hint: `For viewers who commented, liked or gifted in the last ${ACTIVE_WINDOW_MIN} minutes. TikTok doesn’t say who watches silently.` }),
      numberField(d, 'chat', 'Chatting, per message', { min: 0, max: 100000, hint: `At most once every ${CHAT_COOLDOWN_S} s per viewer.` }),
      numberField(d, 'per_coin', 'Gifts, per coin', { min: 0, max: 100000 }),
      numberField(d, 'follow', 'Follow (once per stream)', { min: 0, max: 1000000 }),
      numberField(d, 'share', 'Share (once per stream)', { min: 0, max: 1000000 })),
    h('h3', null, 'Spending (free when 0)'),
    h('div', { class: 'grid cols-2' },
      costs('cost_request', 'Song request'),
      costs('cost_bump', `${prefix}${name('bump')} (play my song next)`),
      costs('cost_say', `${prefix}${name('say')} (read my message)`),
      costs('cost_sound', `${prefix}${name('sound')} (any sound)`)),
    h('h3', null, 'Sounds'),
    sounds.length ? h('div', { class: 'list' }, sounds.map((n) => h('div', { class: 'list-row' }, h('span', { class: 'grow' }, n),
      priceInput(d.sound_prices, n)))) : h('div', { class: 'muted small' }, 'No sounds yet: add files to the sounds folder.'),
    h('div', { class: 'muted small' }, `Viewers also get ${prefix}points to see their balance. Moderators can ${prefix}give @name 100 (or −100).`),
    feedback,
    h('div', { class: 'row' },
      button({ label: 'Test', small: true, title: 'Shows a balance and a “not enough points” message on the overlays', onClick: () => act(() => window.ignite.call('test_points')) }),
      button({ label: 'Apply', variant: 'primary', small: true, onClick: apply }))));
}

/** A sound's own price; 0 means the default (the sound-effect price). */
function priceInput(prices, name) {
  const input = h('input', { class: 'input', type: 'number', min: '0', max: '10000000', value: String(prices[name] || 0), style: { width: '120px' }, 'aria-label': `${name} price` });
  input.addEventListener('change', () => {
    const value = Math.max(0, Math.min(10000000, Math.round(Number(input.value) || 0)));
    if (value) prices[name] = value; else delete prices[name];
    input.value = String(value);
  });
  return h('span', { class: 'row' }, input, h('span', { class: 'muted small' }, 'points (0: default)'));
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

/** Blocking works everywhere. TikTok's own moderation (moderator, mute, kick) only when your account allows it. */
function moderationButtons(s, viewer) {
  const blocked = (s.settings.blocked_users || []).includes(viewer.key);
  const canTikTok = viewer.platform === 'tiktok' && s.tiktok_account && s.tiktok_account.moderation;
  const tiktok = (anchor) => {
    const run = (action, amount) => act(() => window.ignite.call('tiktok_moderate', { key: viewer.key, action, amount }), { ok: 'Done.' });
    const kick = async () => { if (await confirm(`Kick ${viewer.name} out of your TikTok LIVE?`, "They can't come back in until you let them (TikTok → Let back in).", 'Kick')) run('kick', 0); };
    openMenuUnder(anchor, `${viewer.name} on TikTok`, [
      ['Make moderator', () => run('mod', 0)], ['Remove moderator', () => run('unmod', 0)], null,
      ['Mute for 30 seconds', () => run('mute', 30)], ['Mute for 5 minutes', () => run('mute', 300)],
      ['Mute for this LIVE', () => run('mute', -1)], ['Unmute', () => run('unmute', 0)], null,
      ['Kick from LIVE…', kick], ['Let back in', () => run('unkick', 0)],
    ]);
  };
  return h('div', { class: 'row', style: { gap: '4px' } },
    canTikTok ? button({ label: 'TikTok', small: true, variant: 'ghost', title: 'Make them a moderator, mute them, or kick them out of your LIVE',
      onClick: (e) => tiktok(e.currentTarget || e) }) : null,
    button({ label: blocked ? 'Unblock' : 'Block', small: true, variant: blocked ? '' : 'ghost',
      title: 'Ignite ignores their messages: no text to speech, commands, requests or points',
      onClick: () => act(() => window.ignite.call('block_viewer', { entry: viewer.key, blocked: !blocked }),
        { ok: blocked ? 'Unblocked.' : 'Blocked: Ignite ignores them everywhere.' }) }));
}

function openPoints(viewer, currency, reload) {
  const draft = { amount: viewer.points };
  return dialog(`${viewer.name}’s ${currency}`, (close) => [
    numberField(draft, 'amount', `How many ${currency}`, { max: 1000000000 }),
    footer(close, async () => {
      await act(() => window.ignite.call('set_viewer_points', { key: viewer.key, amount: draft.amount }), { ok: 'Saved.' });
      close();
      reload();
    }),
  ]);
}

