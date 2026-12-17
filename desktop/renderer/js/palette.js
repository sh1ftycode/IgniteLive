// Ctrl+K: jump to a page, a setting, or do a common thing, from the keyboard.

import { h, replace } from './dom.js';
import { label } from './format.js';
import { act } from './ui.js';

const SETTING_PAGE = 'preferences';
const HIDE = /^(bg_|chat_popout|window|tab_|closed_|tuning|setup_done|custom_themes|action_rules|goals$|points$|games$|presence$)/;

export function actions(ctx) {
  const s = ctx.store.state;
  const list = ctx.PAGES.map(([key, text]) => ({ title: `Go to ${text}`, run: () => ctx.go(key), kind: 'Page' }));
  list.push({ title: 'Open the setup guide', run: () => ctx.go('setup'), kind: 'Page' });
  if (ctx.customizeSidebar) list.push({ title: 'Customize the sidebar', run: () => ctx.customizeSidebar(), kind: 'Action' });
  if (s.obs && s.obs.connected) {
    list.push({ title: s.live ? 'Stop streaming' : 'Start streaming', kind: 'Action',
      run: () => act(() => window.ignite.command(s.live ? 'stop_stream' : 'start_stream')) });
  }
  list.push({ title: s.panic ? 'Resume from panic' : 'Panic: pause alerts, music and speech', kind: 'Action',
    run: () => act(() => window.ignite.command(s.panic ? 'resume' : 'panic')) });
  list.push({ title: 'Reload every overlay', kind: 'Action', run: () => act(() => window.ignite.command('refresh_overlays')) });
  list.push({ title: 'Clear chat', kind: 'Action', run: () => act(() => window.ignite.command('clear_chats')) });
  list.push({ title: 'Check TikTok LIVE access', kind: 'Action', run: () => window.ignite.openExternal('tiktok_access') });
  for (const key of Object.keys(s.settings || {})) {
    if (!HIDE.test(key)) list.push({ title: label(key), kind: 'Setting', run: () => { sessionStorage.setItem('focusSetting', key); ctx.go(SETTING_PAGE); } });
  }
  return list;
}

export function matches(list, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list.filter((a) => a.kind !== 'Setting').slice(0, 12);
  return list.filter((a) => words.every((w) => a.title.toLowerCase().includes(w))).slice(0, 30);
}

export function openPalette(ctx) {
  if (document.getElementById('palette')) return;
  const all = actions(ctx);
  let shown = matches(all, '');
  let index = 0;
  const input = h('input', { class: 'search', placeholder: 'Search pages, settings and actions', 'aria-label': 'Search', spellcheck: 'false' });
  const results = h('div', { class: 'results', role: 'listbox' });
  const close = () => { bg.remove(); previous && previous.focus && previous.focus(); };
  const previous = document.activeElement;
  const draw = () => replace(results, shown.length ? shown.map((a, i) =>
    h('button', { class: 'result', role: 'option', 'aria-selected': String(i === index), onClick: () => { close(); a.run(); } },
      h('span', { class: 'badge' }, a.kind), h('span', null, a.title))) : h('div', { class: 'muted', style: { padding: '12px' } }, 'No matches.'));
  input.addEventListener('input', () => { shown = matches(all, input.value); index = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') { e.preventDefault(); index = Math.min(shown.length - 1, index + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); index = Math.max(0, index - 1); draw(); }
    else if (e.key === 'Enter' && shown[index]) { const chosen = shown[index]; close(); chosen.run(); }
  });
  const bg = h('div', { id: 'palette', class: 'overlay-bg', onClick: (e) => e.target === bg && close() },
    h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search' }, input, results));
  document.body.append(bg);
  draw();
  input.focus();
}
