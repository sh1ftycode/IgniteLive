// The floating chat window: its own small page, driven by the same event stream as the main window.

import { h, replace } from './dom.js';
import { icon } from './icons.js';
import { createStore } from './store.js';
import { createVirtualList } from './virtual-list.js';
import { renderRow, ROW } from './pages/chat.js';
import { initials, number } from './format.js';
import { applyTheme } from './theme.js';
import { platformName, saveSetting } from './ui.js';

const PLATFORMS = ['tiktok', 'twitch', 'youtube'];
const store = createStore();
const root = document.getElementById('popout');
const filters = { comments: true, gifts: true, follows: true, joins: true };
let locked = false;
let view = 'chat'; // 'chat' | 'viewers'
let menu = null;

// Look: the same theme and glass setting as the main window.
Promise.all([window.ignite.getPref('theme'), window.ignite.getPref('glass_strength'), window.ignite.getPref('look')])
  .then(([theme, strength, look]) => {
    applyTheme(typeof theme === 'string' ? theme : 'violet', typeof strength === 'number' ? strength : 1);
    document.documentElement.dataset.look = look === 'glass' ? 'glass' : 'classic';
  })
  .catch(() => applyTheme('violet'));

const bg = h('div', { class: 'popout-bg' });
const chatTab = h('button', { class: 'popout-tab', type: 'button', 'aria-pressed': 'true', title: 'Chat' }, icon('chat', 14), h('span', null, 'Chat'));
const viewersTab = h('button', { class: 'popout-tab', type: 'button', 'aria-pressed': 'false', title: 'Who is watching' }, icon('viewers', 14), h('span', null, 'Viewers'));
const menuButton = h('button', { class: 'popout-icon-btn hide-when-locked', type: 'button', 'aria-label': 'Options', title: 'Options' }, icon('settings', 15));
const lockButton = h('button', { class: 'popout-icon-btn popout-lock', type: 'button', 'aria-label': 'Lock in place', title: 'Lock in place', 'aria-pressed': 'false' }, icon('unlock', 15));
const closeButton = h('button', { class: 'popout-icon-btn hide-when-locked', type: 'button', 'aria-label': 'Close', title: 'Close' }, icon('x', 15));
const header = h('div', { class: 'popout-header' },
  h('div', { class: 'popout-tabs' }, chatTab, viewersTab),
  h('div', { class: 'popout-spacer' }),
  menuButton, lockButton, closeButton);
const stats = h('div', { class: 'popout-stats' });
const chatList = h('div', { class: 'popout-list' });
const audienceList = h('div', { class: 'popout-audience', hidden: true });
const hint = h('div', { class: 'popout-empty popout-hint' }, 'Chat appears here as it arrives.');
const body = h('div', { class: 'popout-body' }, chatList, audienceList, hint);
const music = h('div', { class: 'popout-music' });

root.append(bg, header, stats, body, music);

const vlist = createVirtualList(chatList, { rowHeight: ROW, renderRow: (m) => renderRow(m, []) });

function kindOf(m) {
  if (m.kind === 'comment') return 'comments';
  if (m.kind === 'gift') return 'gifts';
  if (m.kind === 'follow') return 'follows';
  return 'joins';
}
function visibleChat() {
  return store.state.chat.filter((m) => filters[kindOf(m)] !== false);
}

function paint(items) {
  hint.hidden = items.length > 0;
  vlist.setItems(items);
}

function setView(next) {
  view = next;
  chatTab.setAttribute('aria-pressed', String(view === 'chat'));
  viewersTab.setAttribute('aria-pressed', String(view === 'viewers'));
  chatList.hidden = view !== 'chat';
  audienceList.hidden = view !== 'viewers';
  if (view === 'chat') paint(visibleChat());
}
chatTab.addEventListener('click', () => setView('chat'));
viewersTab.addEventListener('click', () => setView('viewers'));

function drawStats(state) {
  const total = (state.stats && state.stats.total) || {};
  const platforms = (state.stats && state.stats.platforms) || {};
  const chips = [h('span', { class: 'popout-chip strong' }, icon('viewers', 12), `${number(total.viewers ?? 0)} watching`)];
  for (const key of PLATFORMS) {
    const row = platforms[key];
    if (row && row.viewers != null) chips.push(h('span', { class: 'popout-chip' }, `${platformName(key)} ${number(row.viewers)}`));
  }
  replace(stats, chips);
}

function drawAudience(state) {
  const people = (state.audience && state.audience.people) || [];
  replace(audienceList, people.length ? people.map((p) => h('div', { class: 'popout-person' },
    p.avatar ? h('img', { class: 'avatar', alt: '', loading: 'lazy', src: `ignite-image://img/?url=${encodeURIComponent(p.avatar)}` })
      : h('span', { class: 'avatar' }, initials(p.name)),
    h('span', { class: 'ellipsis grow' }, p.name),
    h('span', { class: 'muted small' }, platformName(p.platform)))) : h('div', { class: 'popout-empty' }, 'No one here yet.'));
}

function drawMusic(state) {
  const visible = !!(state.settings && state.settings.chat_popout_music);
  music.hidden = !visible;
  if (!visible) return;
  const current = state.queue && state.queue.current;
  replace(music,
    h('button', { class: 'popout-icon-btn', 'aria-label': 'Previous', title: 'Previous', onClick: () => window.ignite.command('previous_song').catch(() => {}) }, icon('up', 13)),
    h('button', { class: 'popout-icon-btn', 'aria-label': 'Pause or play', title: 'Pause or play', onClick: () => window.ignite.command('pause_music').catch(() => {}) }, icon('play', 13)),
    h('button', { class: 'popout-icon-btn', 'aria-label': 'Skip', title: 'Skip', onClick: () => window.ignite.command('skip_song').catch(() => {}) }, icon('down', 13)),
    h('span', { class: 'title' }, current ? current.title : 'No song playing'));
}

function applySettings(state) {
  const s = state.settings || {};
  root.style.setProperty('--popout-opacity', `${Math.max(0, Math.min(100, s.chat_popout_opacity ?? 55))}%`);
  stats.hidden = !s.chat_popout_stats;
  drawMusic(state);
  const pct = Math.max(70, Math.min(200, s.chat_popout_text_size ?? 100));
  chatList.style.fontSize = `${(13 * pct) / 100}px`;
  if (locked !== !!s.chat_popout_locked) setLocked(!!s.chat_popout_locked);
}

function setLocked(next) {
  locked = next;
  root.classList.toggle('locked', locked);
  lockButton.setAttribute('aria-pressed', String(locked));
  lockButton.setAttribute('aria-label', locked ? 'Unlock' : 'Lock in place');
  lockButton.title = locked ? 'Unlock: click to move and use the chat again' : 'Lock in place: clicks go through to your game';
  replace(lockButton, icon(locked ? 'lock' : 'unlock', 15));
  window.ignite.setPopoutLocked(locked).catch(() => {});
  if (locked && menu) toggleMenu(false);
}

lockButton.addEventListener('click', () => {
  setLocked(!locked);
  saveSetting({ chat_popout_locked: locked }).catch(() => {});
});
closeButton.addEventListener('click', () => window.ignite.closePopout());

function toggleMenu(force) {
  const open = force ?? !menu;
  if (!open) {
    if (menu) { menu.remove(); menu = null; }
    return;
  }
  const s = store.state.settings || {};
  menu = h('div', { class: 'popout-menu', role: 'menu' },
    h('div', { class: 'popout-menu-title' }, 'Show'),
    ...[['comments', 'Comments'], ['gifts', 'Gifts'], ['follows', 'Follows'], ['joins', 'Joins']].map(([key, label]) =>
      checkbox(label, filters[key], (on) => { filters[key] = on; if (view === 'chat') paint(visibleChat()); })),
    h('div', { class: 'popout-menu-title' }, 'Extras'),
    checkbox('Viewer and follower counts', !!s.chat_popout_stats, (on) => saveSetting({ chat_popout_stats: on })),
    checkbox('Music buttons', !!s.chat_popout_music, (on) => saveSetting({ chat_popout_music: on })),
    h('div', { class: 'popout-menu-title' }, 'Look'),
    slider('Background', s.chat_popout_opacity ?? 55, 0, 100, '%', (v) => saveSetting({ chat_popout_opacity: v })),
    slider('Text size', s.chat_popout_text_size ?? 100, 70, 200, '%', (v) => saveSetting({ chat_popout_text_size: v })));
  root.append(menu);
}
menuButton.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(); });
document.addEventListener('click', (e) => {
  if (menu && !menu.contains(e.target) && !menuButton.contains(e.target)) toggleMenu(false);
});

function checkbox(label, checked, onChange) {
  const input = h('input', { type: 'checkbox', 'aria-label': label });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'popout-check' }, input, h('span', null, label));
}

function slider(label, value, min, max, unit, onChange) {
  const input = h('input', { type: 'range', min: String(min), max: String(max), value: String(value), 'aria-label': label });
  const out = h('span', { class: 'popout-value' }, `${value}${unit}`);
  input.addEventListener('input', () => { out.textContent = `${input.value}${unit}`; });
  input.addEventListener('change', () => onChange(Number(input.value)));
  return h('label', { class: 'popout-slider' }, h('span', null, label), input, out);
}

store.watch(['chat'], () => { if (view === 'chat') paint(visibleChat()); });
store.watch(['stats'], drawStats);
store.watch(['audience'], drawAudience);
store.watch(['queue', 'settings'], (state) => { drawMusic(state); applySettings(state); });
store.watch(['settings'], applySettings);

window.ignite.onEvents((batch) => { for (const message of batch) store.apply(message); });
window.ignite.state().then((state) => {
  store.apply({ t: 'state', d: state });
  applySettings(state);
  drawStats(state);
  drawAudience(state);
  paint(visibleChat());
}).catch(() => {});
