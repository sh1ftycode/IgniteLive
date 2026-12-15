import { h, replace } from '../dom.js';
import { initials } from '../format.js';
import { act, badge, button, card, dot, platformName, saveSetting, seg, statusKind, toast, toggle } from '../ui.js';
import { createVirtualList } from '../virtual-list.js';

export const TEXT_SIZE = { min: 70, max: 200, step: 10 };
const KIND_FILTERS = [['comments', 'Comments'], ['gifts', 'Gifts'], ['follows', 'Follows'], ['joins', 'Joins']];
const PLATFORM_ROWS = [
  ['tiktok', 'TikTok', 'TikTok username', 'tiktok_username'],
  ['twitch', 'Twitch', 'Twitch channel', 'twitch_channel'],
  ['youtube', 'YouTube', '@handle, channel or live link', 'youtube_channel'],
];

/** The chat line as it is drawn: a profile picture (kept on this PC after the first download), who, and what. */
export function renderRow(m, keywords, onMenu) {
  const text = m.kind === 'gift' ? `sent ${m.count} × ${m.gift}${m.message ? ` — ${m.message}` : ''}`
    : m.kind === 'follow' ? 'followed' : m.kind === 'join' ? 'joined' : m.text;
  const hit = m.kind === 'comment' && matchesKeyword(m.text, keywords);
  const avatar = m.avatar
    ? h('img', { class: 'avatar', alt: '', loading: 'lazy', src: `ignite-image://img/?url=${encodeURIComponent(m.avatar)}` })
    : h('div', { class: 'avatar' }, initials(m.name));
  avatar.addEventListener?.('error', () => avatar.replaceWith(h('div', { class: 'avatar' }, initials(m.name))), { once: true });
  const row = h('div', { class: `chat-row ${m.kind === 'gift' ? 'gift' : ''} ${hit ? 'keyword' : ''}`, title: text }, avatar,
    h('div', { class: 'chat-body' },
      h('div', { class: 'who' }, h('b', null, m.name), ...(m.badges || []).map((b) => badge(b, b === 'MOD' ? 'blue' : 'purple')),
        h('span', { class: `small platform-${m.platform}` }, m.platform_name || platformName(m.platform))),
      h('div', { class: 'text' }, text)));
  if (onMenu && m.key) row.addEventListener('contextmenu', (event) => { event.preventDefault(); onMenu(event, m); });
  return row;
}

export function matchesKeyword(text, keywords) {
  if (!keywords.length || typeof text !== 'string') return false;
  const lower = text.toLowerCase();
  return keywords.some((k) => lower.includes(k));
}

/** What the right-click menu offers for a viewer: block (or unblock) in Ignite, TikTok moderation when it is set up, copy. */
export function viewerActions(m, s) {
  const key = m.key;
  const blocked = ((s.settings && s.settings.blocked_users) || []).some((entry) => String(entry).toLowerCase() === key.toLowerCase());
  const items = [[blocked ? 'Unblock in Ignite' : 'Block in Ignite',
    () => act(() => window.ignite.call('block_viewer', { entry: key, blocked: !blocked }))]];
  if (m.platform === 'tiktok' && s.tiktok_account && s.tiktok_account.moderation) {
    for (const [label, action] of [['Make moderator', 'mod'], ['Remove moderator', 'unmod'], ['Mute for 5 minutes', 'mute'], ['Unmute', 'unmute'], ['Kick from LIVE', 'kick']]) {
      items.push([label, () => act(() => window.ignite.call('tiktok_moderate', { key, action, amount: 300 }))]);
    }
  }
  items.push(['Copy name', () => act(() => window.ignite.copy(m.name))]);
  return items;
}

export default function chat(ctx) {
  const state = { filter: 'all', keywords: [], away: false, kinds: { comments: true, gifts: true, follows: true, joins: true } };
  let menu = null;
  let menuDismiss = null;
  const closeMenu = () => {
    if (menu) menu.remove();
    if (menuDismiss) document.removeEventListener('mousedown', menuDismiss);
    menu = null;
    menuDismiss = null;
  };
  const openMenu = (event, m) => {
    closeMenu();
    const items = viewerActions(m, ctx.store.state);
    menu = h('div', { class: 'card chat-menu', role: 'menu', style: { left: `${event.clientX}px`, top: `${event.clientY}px` } },
      h('div', { class: 'muted small menu-head' }, `${m.name} · ${m.platform_name || platformName(m.platform)}`),
      items.map(([label, run]) => h('button', { type: 'button', role: 'menuitem', onClick: () => { closeMenu(); run(); } }, label)));
    document.body.append(menu);
    menuDismiss = (e) => { if (menu && !menu.contains(e.target)) closeMenu(); };
    document.addEventListener('mousedown', menuDismiss);
  };
  const list = h('div', { class: 'vlist', role: 'log', 'aria-live': 'off', 'aria-label': 'Chat' });
  const newer = h('button', { class: 'btn primary small newbar', type: 'button', hidden: true, onClick: () => vlist.toBottom() }, 'Jump to the latest');
  const emptyEl = h('div', { class: 'empty', style: { position: 'absolute', inset: 0, justifyContent: 'center', pointerEvents: 'none' } },
    h('strong', null, 'No messages yet'), h('div', null, 'Connect a channel in Stream Control. Chat appears here as it arrives.'));
  const wrap = h('div', { style: { position: 'relative', flex: 1, minHeight: 0, display: 'flex' } }, list, emptyEl, newer);
  list.style.flex = '1';
  const toolbar = h('div', { class: 'row between wrap' });
  let vlist;
  let raf = 0;

  const visible = () => {
    const all = ctx.store.state.chat;
    const f = state.filter;
    return all.filter((m) => {
      const kindShown = m.kind === 'comment' ? state.kinds.comments : m.kind === 'gift' ? state.kinds.gifts
        : m.kind === 'follow' ? state.kinds.follows : m.kind === 'join' ? state.kinds.joins : true;
      if (!kindShown) return false;
      if (f === 'all') return true;
      return f === 'gifts' ? m.kind === 'gift' : m.platform === f;
    });
  };
  const paint = () => { raf = 0; const items = visible(); emptyEl.hidden = items.length > 0; if (vlist) vlist.setItems(items); };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };

  vlist = createVirtualList(list, { renderRow: (m) => renderRow(m, state.keywords, (event, row) => openMenu(event, row)),
    onAway: (away) => { state.away = away; newer.hidden = !away; } });

  const keywordInput = h('input', { class: 'input', placeholder: 'Highlight words', style: { width: '260px' }, 'aria-label': 'Highlight words' });
  window.ignite.getPref('keywords').then((saved) => {
    state.keywords = Array.isArray(saved) ? saved : [];
    keywordInput.value = state.keywords.join(', ');
    vlist.refresh();
    schedule();
  });
  window.ignite.getPref('chat_filter').then((saved) => {
    if (saved && typeof saved === 'object') state.kinds = { ...state.kinds, ...saved };
    schedule();
  });
  keywordInput.addEventListener('change', () => {
    state.keywords = keywordInput.value.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 30);
    window.ignite.setPref('keywords', state.keywords);
    vlist.refresh();
    schedule();
  });

  // Locked, the pop-out lets every click through to the game, so it is unlocked from here (or the tray).
  let popoutLocked = false;
  const lockButton = button({ label: 'Lock pop-out', icon: 'lock', small: true,
    title: 'Locked, clicks go through the pop-out to your game',
    onClick: () => saveSetting({ chat_popout_locked: !popoutLocked }) });
  const filter = seg([['all', 'All'], ['tiktok', 'TikTok'], ['twitch', 'Twitch'], ['youtube', 'YouTube'], ['gifts', 'Gifts']], 'all', (v) => { state.filter = v; schedule(); });
  replace(toolbar, filter, h('div', { class: 'row' }, keywordInput,
    button({ label: 'Clear', small: true, onClick: () => act(() => window.ignite.command('clear_chats')) }),
    button({ label: 'Pop-out chat', icon: 'external', small: true, title: 'A small window you can keep on top of a game',
      onClick: () => window.ignite.openPopout().catch(() => {}) }), lockButton));

  const composer = chatComposer();
  const side = sidePanel(state, schedule);

  const experimental = h('div');
  const drawExperimental = (s) => replace(experimental, ...(s.experimental || []).map((e) => card('Experimental', h('div', { class: 'list-row' },
    h('div', { class: 'grow' }, h('div', null, 'Read TikTok chat through Ignite\'s own connection ', badge('Experimental', 'warn')),
      h('div', { class: 'muted small' }, 'Off by default. It can help when TikTok chat will not connect directly, but it may be unstable and is limited to signed-in accounts. Turn it off if chat becomes unreliable.')),
    toggle(e.on, async (on) => { const r = await act(() => window.ignite.call('set_experimental', { key: e.key, on })); return r !== null; }, 'TikTok experimental mode')))));

  const column = h('div', { class: 'chat-column' }, h('div', { class: 'chat-main' }, toolbar, wrap, composer.el), side.el);
  const el = h('div', { class: 'page wide' },
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Live Chat'), h('p', null, 'Messages from every connected channel, newest at the bottom.'))),
    column, experimental);
  el.style.display = 'flex';
  return {
    el,
    watch: ['chat', 'experimental', 'platforms', 'status', 'settings', 'audience', 'tts_muted', 'tiktok_account'],
    update(s, changed) {
      if (changed.size === 0 || changed.has('chat') || changed.has('settings')) schedule();
      if (changed.size === 0 || changed.has('experimental')) drawExperimental(s);
      composer.paint(s);
      side.paint(s);
      popoutLocked = !!(s.settings && s.settings.chat_popout_locked);
      lockButton.querySelector('span').textContent = popoutLocked ? 'Unlock pop-out' : 'Lock pop-out';
      list.style.setProperty('--chat-scale', String(((s.settings && s.settings.chat_text_size) || 100) / 100));
    },
    destroy() { cancelAnimationFrame(raf); closeMenu(); vlist.destroy(); },
  };
}

export function chatComposer() {
  const input = h('input', { class: 'input', maxlength: '150', 'aria-label': 'Message to TikTok chat' });
  const send = async () => {
    const text = input.value.trim();
    if (!text) return;
    const sent = await act(() => window.ignite.call('send_tiktok_chat', { text }));
    if (sent !== null) input.value = '';
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  const sendButton = button({ label: 'Send', variant: 'primary', small: true, title: 'Send to your TikTok LIVE chat (Enter)', onClick: send });
  return {
    el: h('div', { class: 'row chat-composer' }, input, sendButton),
    paint(s) {
      const ready = !!(s.tiktok_account && s.tiktok_account.connected);
      const name = s.tiktok_account && s.tiktok_account.username;
      input.disabled = !ready;
      sendButton.disabled = !ready;
      input.placeholder = ready && name ? `Send a message as @${name}…` : ready ? 'Send a message to your TikTok chat…'
        : 'To chat from here, sign in to TikTok in your Ignite account (Integrations)';
    },
  };
}

/** Platforms, chat settings and the audience, beside the feed. Typed channel names are kept while the state changes. */
function sidePanel(state, schedule) {
  const rows = {};
  const platformsBody = h('div', { class: 'stack' });
  for (const [key, title, hint] of PLATFORM_ROWS) {
    const input = h('input', { class: 'input', placeholder: hint, 'aria-label': `${title} channel`, spellcheck: 'false' });
    const status = h('div', { class: 'row' });
    const detail = h('div', { class: 'muted small' });
    const row = { input, status, detail, title, key, connected: false };
    row.button = button({ label: 'Connect', small: true, onClick: () => toggleConnection(row) });
    const actionBox = h('div', { class: 'row' }, input, row.button);
    rows[key] = row;
    platformsBody.append(h('div', { class: 'stack' }, status, actionBox, detail));
  }
  const connectAll = button({ label: 'Connect all', icon: 'plug', small: true, onClick: () => connectEveryChat(rows) });
  const disconnectAll = button({ label: 'Disconnect all', small: true, onClick: () => act(() => window.ignite.command('disconnect_chat', {})) });
  const platformsCard = card('Platforms', h('div', { class: 'stack' }, platformsBody, h('div', { class: 'row' }, connectAll, disconnectAll)));

  const kindToggles = KIND_FILTERS.map(([kind, label]) => toggle(state.kinds[kind], (on) => {
    state.kinds[kind] = on;
    window.ignite.setPref('chat_filter', state.kinds);
    schedule();
  }, label));
  const sizeInput = h('input', { type: 'range', class: 'range', min: TEXT_SIZE.min, max: TEXT_SIZE.max, step: TEXT_SIZE.step, 'aria-label': 'Chat text size' });
  const sizeLabel = h('span', { class: 'muted small' });
  sizeInput.addEventListener('change', () => saveSetting({ chat_text_size: Number(sizeInput.value) }));
  sizeInput.addEventListener('input', () => { sizeLabel.textContent = `${sizeInput.value} %`; });
  const speech = h('div', { class: 'row' });
  const settingsCard = card('Chat settings', h('div', { class: 'stack' },
    h('div', { class: 'muted small' }, 'Show'), h('div', { class: 'row wrap' }, kindToggles),
    h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Text size'), sizeInput, sizeLabel),
    h('div', { class: 'muted small' }, 'Text to speech'), speech));

  const audience = h('div', { class: 'muted' });
  const audienceCard = card('Audience', audience);

  const el = h('aside', { class: 'chat-side' }, platformsCard, settingsCard, audienceCard);

  return {
    el,
    paint(s) {
      for (const row of Object.values(rows)) paintPlatform(row, s);
      const size = (s.settings && s.settings.chat_text_size) || 100;
      if (document.activeElement !== sizeInput) sizeInput.value = String(size);
      sizeLabel.textContent = `${size} %`;
      replace(speech,
        button({ label: s.tts_muted ? 'Unmute speech' : 'Mute speech', small: true, icon: 'volume', onClick: () => act(() => window.ignite.command('mute_tts', { muted: !s.tts_muted })) }),
        button({ label: 'Skip message', small: true, onClick: () => act(() => window.ignite.command('skip_tts')) }));
      const total = (s.audience && s.audience.total) || 0;
      replace(audience, h('div', null, `${total} ${total === 1 ? 'viewer' : 'viewers'} now`));
    },
  };
}

function paintPlatform(row, s) {
  const p = (s.platforms || {})[row.key] || {};
  const st = (s.status || {})[row.key] || { state: 'offline', detail: '' };
  replace(row.status, dot(statusKind(st.state)), h('b', null, row.title), h('span', { class: 'muted small' }, p.connected ? 'Connected' : 'Off'),
    p.live ? badge('Live', 'err') : null);
  // Only the label changes: rebuilding the row would take the cursor out of the name you are typing.
  row.connected = !!p.connected;
  row.button.querySelector('span').textContent = row.connected ? 'Disconnect' : 'Connect';
  if (document.activeElement !== row.input && row.input.value !== (p.channel || '')) row.input.value = p.channel || '';
  const showDetail = (st.state === 'error' || st.state === 'degraded') && st.detail;
  row.detail.textContent = showDetail ? st.detail : '';
  row.detail.hidden = !showDetail;
}

async function toggleConnection(row) {
  if (row.connected) return act(() => window.ignite.command('disconnect_chat', { platform: row.key }));
  const name = row.input.value.trim().replace(/^@/, row.key === 'youtube' ? '@' : '');
  if (!name) { toast(`Enter your ${row.title} name first.`, 'error'); return null; }
  return act(() => window.ignite.call('connect_platform', { platform: row.key, name }));
}

/** Connect all: each platform with a name typed in; with none typed, the core explains what to fill in. */
async function connectEveryChat(rows) {
  const typed = Object.values(rows).filter((row) => row.input.value.trim());
  if (!typed.length) return act(() => window.ignite.command('connect_chat'));
  for (const row of typed) {
    await act(() => window.ignite.call('connect_platform', { platform: row.key, name: row.input.value.trim().replace(/^@/, row.key === 'youtube' ? '@' : '') }));
  }
  return null;
}
