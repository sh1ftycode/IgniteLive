import { h, replace } from '../dom.js';
import { initials } from '../format.js';
import { act, badge, button, card, platformName, seg, toggle } from '../ui.js';
import { createVirtualList } from '../virtual-list.js';

export const ROW = 52;

/** The chat line as it is drawn: a profile picture (kept on this PC after the first download), who, and what. */
export function renderRow(m, keywords) {
  const text = m.kind === 'gift' ? `sent ${m.count} × ${m.gift}${m.message ? ` — ${m.message}` : ''}`
    : m.kind === 'follow' ? 'followed' : m.kind === 'join' ? 'joined' : m.text;
  const hit = m.kind === 'comment' && matchesKeyword(m.text, keywords);
  const avatar = m.avatar
    ? h('img', { class: 'avatar', alt: '', loading: 'lazy', src: `ignite-image://img/?url=${encodeURIComponent(m.avatar)}` })
    : h('div', { class: 'avatar' }, initials(m.name));
  avatar.addEventListener?.('error', () => avatar.replaceWith(h('div', { class: 'avatar' }, initials(m.name))), { once: true });
  return h('div', { class: `chat-row ${m.kind === 'gift' ? 'gift' : ''} ${hit ? 'keyword' : ''}`, title: text }, avatar,
    h('div', { class: 'chat-body' },
      h('div', { class: 'who' }, h('b', null, m.name), ...(m.badges || []).map((b) => badge(b, b === 'MOD' ? 'blue' : 'purple')),
        h('span', { class: `small platform-${m.platform}` }, m.platform_name || platformName(m.platform))),
      h('div', { class: 'text' }, text)));
}

export function matchesKeyword(text, keywords) {
  if (!keywords.length || typeof text !== 'string') return false;
  const lower = text.toLowerCase();
  return keywords.some((k) => lower.includes(k));
}

export default function chat(ctx) {
  const state = { filter: 'all', keywords: [], away: false };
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
    return f === 'all' ? all : all.filter((m) => (f === 'gifts' ? m.kind === 'gift' : m.platform === f));
  };
  const paint = () => { raf = 0; const items = visible(); emptyEl.hidden = items.length > 0; if (vlist) vlist.setItems(items); };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };

  vlist = createVirtualList(list, { rowHeight: ROW, renderRow: (m) => renderRow(m, state.keywords),
    onAway: (away) => { state.away = away; newer.hidden = !away; } });

  const keywordInput = h('input', { class: 'input', placeholder: 'Highlight words', style: { width: '260px' }, 'aria-label': 'Highlight words' });
  window.ignite.getPref('keywords').then((saved) => {
    state.keywords = Array.isArray(saved) ? saved : [];
    keywordInput.value = state.keywords.join(', ');
    schedule();
  });
  keywordInput.addEventListener('change', () => {
    state.keywords = keywordInput.value.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 30);
    window.ignite.setPref('keywords', state.keywords);
    schedule();
  });

  const filter = seg([['all', 'All'], ['tiktok', 'TikTok'], ['twitch', 'Twitch'], ['youtube', 'YouTube'], ['gifts', 'Gifts']], 'all', (v) => { state.filter = v; schedule(); });
  replace(toolbar, filter, h('div', { class: 'row' }, keywordInput,
    button({ label: 'Clear', small: true, onClick: () => act(() => window.ignite.command('clear_chats')) }),
    button({ label: 'Pop-out chat', icon: 'external', small: true, title: 'A small window you can keep on top of a game',
      onClick: () => window.ignite.openPopout().catch(() => {}) })));

  const experimental = h('div');
  const drawExperimental = (s) => replace(experimental, ...(s.experimental || []).map((e) => card('Experimental', h('div', { class: 'list-row' },
    h('div', { class: 'grow' }, h('div', null, 'Read TikTok chat through Ignite\'s own connection ', badge('Experimental', 'warn')),
      h('div', { class: 'muted small' }, 'Off by default. It can help when TikTok chat will not connect directly, but it may be unstable and is limited to signed-in accounts. Turn it off if chat becomes unreliable.')),
    toggle(e.on, async (on) => { const r = await act(() => window.ignite.call('set_experimental', { key: e.key, on })); return r !== null; }, 'TikTok experimental mode')))));

  const el = h('div', { class: 'page wide' },
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Live Chat'), h('p', null, 'Messages from every connected channel, newest at the bottom.'))),
    toolbar, wrap, experimental);
  el.style.display = 'flex';
  return {
    el,
    watch: ['chat', 'experimental'],
    update(s, changed) {
      if (changed.size === 0 || changed.has('chat')) schedule();
      if (changed.size === 0 || changed.has('experimental')) drawExperimental(s);
    },
    destroy() { cancelAnimationFrame(raf); vlist.destroy(); },
  };
}
