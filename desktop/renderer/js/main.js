import { h, replace } from './dom.js';
import { icon } from './icons.js';
import { createStore } from './store.js';
import { act, button, dot, saveSetting, statusKind, toast, toggle } from './ui.js';
import { openPalette } from './palette.js';
import { dialog } from './forms.js';
import { applyTheme } from './theme.js';
import { syncPlayer } from './player.js';
import { syncBackground } from './background.js';
import { initials } from './format.js';
import { logo } from './logos.js';
import { guideProgress } from './progress.js';
import { handleSpeech, reportVoices } from './speech.js';
import { musicBar } from './musicbar.js';
import { SECTIONS, customizeSidebar, normalizeNav, pageFor, subnav, tabOf, visibleTabs } from './nav.js';

const EXTRA = { setup: 'Setup guide' };
const PLATFORM_TILES = ['twitch', 'youtube', 'tiktok'];
const store = createStore();
// PAGES: every page, for Search. nav: your sidebar (nav.js). advanced: show every setting, not just the common ones.
const ctx = { store, go, PAGES: SECTIONS, checks: {}, playerSlot: null, resyncPlayer: () => syncPlayer(store.state, playerHome()),
  nav: normalizeNav(null), advanced: false, customizeSidebar: () => customizeSidebar(ctx.nav, saveNav) };
let current = null; // { key, page, unwatch }
let routing = 0; // Counts navigations, so a page that loads late can tell it is no longer wanted.
let main;
let seenChat = 0; // The last chat line you have looked at, for the unread count on Chat.
const shell = {};

/** Where the player sits: the Music page's slot while you are there, otherwise its corner of the sidebar. */
function playerHome() {
  const dock = shell.playerDock;
  if (ctx.playerSlot) {
    if (dock) dock.hidden = true; // It is on the page itself: the sidebar keeps no empty box.
    return ctx.playerSlot;
  }
  if (!dock) return null;
  const compact = document.documentElement.dataset.compact === 'true';
  dock.hidden = compact || !(store.state.playback && store.state.playback.current);
  return dock.hidden ? null : dock;
}

function go(key) {
  const page = pageFor(key, EXTRA) || 'home';
  if (current && current.key === page) return;
  location.hash = page;
}

function saveNav(nav) {
  ctx.nav = normalizeNav(nav);
  window.ignite.setPref('nav', ctx.nav);
  paintNav();
}

/** The sidebar's tabs, as you arranged them. */
function paintNav() {
  replace(shell.nav, visibleTabs(ctx.nav).map((tab) =>
    h('a', { href: `#${tab.sections[0][0]}`, 'data-key': tab.key, title: tab.name }, icon(tab.icon, 20), h('span', null, tab.name),
      tab.key === 'chat' ? h('b', { class: 'count', hidden: true }) : null)));
  shell.chatCount = shell.nav.querySelector('.count');
  markNav(current ? current.key : '');
  if (store.state.ready) paintShell(store.state);
}

function markNav(page) {
  const tab = tabOf(page);
  for (const link of shell.nav.querySelectorAll('a')) {
    if (tab && link.dataset.key === tab.key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

/** Settings shows the common options; this shows the rest too. */
function advancedSwitch() {
  return h('label', { class: 'row advanced-switch' }, h('span', { class: 'muted small' }, 'Show advanced settings'),
    toggle(ctx.advanced, (on) => {
      ctx.advanced = on;
      window.ignite.setPref('advanced', on);
      if (current) show(current.key);
    }, 'Show advanced settings'));
}

async function show(key) {
  key = pageFor(key, EXTRA) || 'home';
  const turn = ++routing;
  if (current) {
    current.unwatch();
    if (current.page.destroy) current.page.destroy();
    current = null;
  }
  ctx.playerSlot = null;
  markNav(key);
  if (key === 'overlays' || key === 'alerts') { ctx.checks = { ...ctx.checks, [key]: true }; window.ignite.setPref('checklist', ctx.checks); }
  if (key === 'chat') seenChat = store.state.chat.length ? store.state.chat[store.state.chat.length - 1].id : 0;
  replace(main, h('div', { class: 'page' }, h('div', { class: 'skeleton', style: { height: '28px', width: '220px' } }),
    h('div', { class: 'skeleton', style: { height: '140px' } })));
  main.scrollTop = 0;
  let module;
  try {
    module = await import(`./pages/${key}.js`); // Each page loads when it is first opened.
  } catch (error) {
    console.error(error);
    replace(main, h('div', { class: 'page' }, h('div', { class: 'note' }, 'This page could not be loaded.')));
    return;
  }
  if (turn !== routing) return; // Navigated again while this page was loading.
  const page = module.default(ctx);
  const keys = page.watch || '*';
  // A busy chat or audience changes the state many times a second. Redraw the page at most every 250 ms, with the latest
  // state, instead of rebuilding it for every change (that is what made pages flicker and refresh).
  let redrawTimer = 0;
  let changedKeys = new Set(); // Everything that changed since the last redraw, so the page still knows what to redraw.
  const unwatchStore = store.watch(keys, (state, changed) => {
    for (const key of changed) changedKeys.add(key);
    if (redrawTimer || !page.update) return;
    redrawTimer = setTimeout(() => {
      redrawTimer = 0;
      const all = changedKeys;
      changedKeys = new Set();
      page.update(store.state, all);
    }, 250);
  });
  // The opening animation plays once. Taken off before the first redraw can come, so redraws never replay it.
  page.el.classList.add('entering');
  const entered = setTimeout(() => page.el.classList.remove('entering'), 600);
  const unwatch = () => { clearTimeout(redrawTimer); clearTimeout(entered); unwatchStore(); };
  current = { key, page, unwatch };
  const tab = tabOf(key);
  const bar = subnav(tab, key, go, tab && tab.key === 'settings' ? advancedSwitch() : null);
  main.classList.toggle('with-subnav', !!bar);
  replace(main, bar, page.el);
  if (bar) { // The tabs line up with the page under them, whatever its width and padding.
    const box = getComputedStyle(page.el);
    Object.assign(bar.style, { maxWidth: box.maxWidth, paddingLeft: box.paddingLeft, paddingRight: box.paddingRight });
  }
  if (page.update) page.update(store.state, new Set());
  requestAnimationFrame(ctx.resyncPlayer);
}

// The frame around every page.

function buildShell() {
  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' });
  shell.nav = nav;
  shell.guide = h('div', { class: 'guide-card' });
  const collapse = h('button', { class: 'btn ghost', type: 'button', title: 'Collapse the sidebar', 'aria-label': 'Collapse the sidebar', onClick: async () => {
    await saveSetting({ sidebar_collapsed: !store.state.settings.sidebar_collapsed });
  } }, icon('sidebar'));
  const customize = h('button', { class: 'btn ghost', type: 'button', title: 'Customize the sidebar', 'aria-label': 'Customize the sidebar',
    onClick: () => ctx.customizeSidebar() }, icon('settings'));
  // The in-app player needs to stay visible, so it has a home of its own here instead of floating over a page.
  shell.playerDock = h('div', { class: 'player-dock', hidden: true });
  shell.musicBar = musicBar(store);
  const sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' }, h('div', { class: 'mark' }, logo('flame', 34)), h('span', null, 'IgniteLive')),
    nav, h('div', { class: 'foot' }, shell.musicBar, shell.playerDock, shell.guide, h('div', { class: 'foot-buttons' }, customize, collapse)));

  shell.ready = h('span', { class: 'pill ready' });
  shell.obs = h('span', { class: 'pill plain clickable', title: 'OBS connection', onClick: () => go('home') });
  shell.tiles = h('div', { class: 'row tiles', style: { gap: '8px' } });
  shell.bell = h('button', { class: 'bell', type: 'button', 'aria-label': 'Notifications', onClick: toggleNotices }, icon('alerts', 20), h('b', { hidden: true }));
  shell.user = h('button', { class: 'user', type: 'button', onClick: () => go('account') });
  shell.panic = h('button', { class: 'btn small', type: 'button' });
  shell.panic.addEventListener('click', () => act(() => window.ignite.command(store.state.panic ? 'resume' : 'panic')));
  const search = button({ label: 'Search', icon: 'search', small: true, onClick: () => openPalette(ctx) });
  const topbar = h('header', { class: 'topbar' }, shell.ready, h('i', { class: 'sep' }), shell.obs, h('i', { class: 'sep' }), shell.tiles,
    h('div', { class: 'spacer' }), shell.panic, search, shell.bell, shell.user);

  shell.sync = h('span', { class: 'muted small' });
  shell.look = h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'Glass or classic look', title: 'Glass or classic look', onClick: () => {
    const next = document.documentElement.dataset.look === 'glass' ? 'classic' : 'glass';
    document.documentElement.dataset.look = next;
    window.ignite.setPref('look', next);
    window.ignite.setLook(next);
  } }, icon('moon'));
  const footer = h('footer', { class: 'footer' }, shell.sync, h('div', { class: 'spacer' }),
    h('button', { class: 'btn ghost small', type: 'button', 'aria-haspopup': 'menu', onClick: (e) => { e.stopPropagation(); toggleHelp(); } }, icon('help'), 'Help'),
    h('button', { class: 'btn ghost small', type: 'button', onClick: () => go('preferences') }, icon('settings'), 'Settings'), shell.look);

  shell.banner = h('div');
  shell.update = h('div', { class: 'banner', hidden: true });
  main = h('main', { class: 'main', id: 'main' });
  main.style.flex = '1';
  const wrap = h('div', { class: 'content' }, shell.banner, shell.update, main);
  replace(document.getElementById('app'), sidebar, topbar, wrap, footer);
  paintNav();
  shell.notices = null;
  main.addEventListener('scroll', () => ctx.resyncPlayer(), { passive: true });
  window.addEventListener('resize', () => ctx.resyncPlayer());
}

/** Help: where to find things, not a shortcut to one page. */
function toggleHelp() {
  if (shell.help) { shell.help.remove(); shell.help = null; return; }
  const item = (label, action) => h('button', { type: 'button', role: 'menuitem', onClick: () => { closeHelp(); action(); } }, label);
  shell.help = h('div', { class: 'card popover help-menu', role: 'menu' },
    item('Setup guide', () => go('setup')),
    item('Keyboard shortcuts', showShortcuts),
    item('Search everything (Ctrl+K)', () => openPalette(ctx)),
    item('Check for updates', () => act(() => window.ignite.update('check'))),
    item("What's new", showWhatsNew),
    item('Open log folder', () => act(() => window.ignite.openLogs())),
    item('Feedback & requests', () => act(() => window.ignite.openFeedback())),
    item('About Ignite', async () => {
      const info = await window.ignite.info().catch(() => null);
      toast(info ? `Ignite ${info.version}` : 'Ignite', 'info');
    }));
  document.body.append(shell.help);
}

/** The release notes of the newest version found (from the last check). Shown as plain text, never as markup. */
function showWhatsNew() {
  const update = store.state.update || {};
  const text = update.notes || (update.version ? `Ignite ${update.version} is out.` : 'Check for updates to see what is new.');
  dialog("What's new", () => [h('h2', null, update.version ? `Ignite ${update.version}` : "What's new"),
    h('div', { class: 'notes' }, text)]);
}

/** The update bar: a version is out, is downloading, or is ready to install. Errors stay quiet here (the toast says them). */
function paintUpdate(update) {
  const u = update || {};
  const visible = ['available', 'downloading', 'ready', 'installing'].includes(u.state);
  shell.update.hidden = !visible;
  if (!visible) return;
  const actions = [];
  if (u.state === 'available') actions.push(button({ label: 'Update', small: true, variant: 'primary', onClick: () => act(() => window.ignite.update('download')) }));
  if (u.state === 'ready') actions.push(button({ label: 'Restart and update', small: true, variant: 'primary', onClick: () => act(() => window.ignite.update('restart')) }));
  if (u.notes) actions.push(button({ label: "What's new", small: true, onClick: showWhatsNew }));
  replace(shell.update, h('span', null, u.message), ...actions);
}

function closeHelp() {
  if (shell.help) { shell.help.remove(); shell.help = null; }
}

function showShortcuts() {
  const rows = [['Ctrl+K', 'Search pages, settings and actions'], ['Ctrl+1 to Ctrl+5', 'Go to the tabs in the sidebar, in its order'],
    ['Esc', 'Close a window or a menu'], ['Enter', 'Save or send in a form']];
  dialog('Keyboard shortcuts', () => [h('div', { class: 'list' }, rows.map(([keys, text]) => h('div', { class: 'list-row' },
    h('span', { class: 'kbd mono' }, keys), h('div', { class: 'grow' }, text))))]);
}

function toggleNotices() {
  if (shell.notices) { shell.notices.remove(); shell.notices = null; return; }
  const items = store.state.notices;
  shell.notices = h('div', { class: 'card popover' },
    h('header', null, h('h2', null, 'Notifications')),
    items.length ? h('div', { class: 'list' }, items.map((n) => h('div', { class: 'list-row' }, dot(n.level === 'error' ? 'err' : 'ok'),
      h('div', { class: 'grow' }, n.text)))) : h('div', { class: 'muted' }, 'Nothing new.'));
  document.body.append(shell.notices);
}

function paintShell(state) {
  document.documentElement.dataset.compact = String(!!(state.settings && state.settings.sidebar_collapsed));
  const live = !!state.live;
  const obsUp = !!(state.obs && state.obs.connected);
  shell.ready.className = `pill ready ${live ? 'live' : obsUp ? '' : 'idle'}`;
  replace(shell.ready, h('span', { class: 'ready-ico' }, icon(live ? 'broadcast' : 'check', 13)), live ? 'Live' : obsUp ? 'Ready to Stream' : 'Not ready yet');
  const obs = state.status && state.status.obs;
  replace(shell.obs, h('span', { class: `ring ${obsUp ? 'on' : ''}` }), obsUp ? 'OBS Connected' : 'OBS not connected');
  replace(shell.tiles, PLATFORM_TILES.map((key) => {
    const p = (state.platforms || {})[key] || {};
    return h('span', { class: `logo ${p.connected ? 'on' : ''}`, title: `${key[0].toUpperCase()}${key.slice(1)}: ${p.connected ? 'connected' : p.channel ? 'not connected' : 'no channel added'}` }, logo(key, 30));
  }));
  const name = state.ignite_account && state.ignite_account.username;
  replace(shell.user, h('span', { class: 'avatar' }, initials(name || '?')), h('span', null, name || 'Sign in'), icon('chevron', 14));
  shell.panic.className = `btn small ${state.panic ? 'danger' : ''}`;
  replace(shell.panic, icon('panic'), h('span', null, state.panic ? 'Resume' : 'Panic'));
  const unread = state.notices.length;
  shell.bell.lastChild.hidden = !unread;
  shell.bell.lastChild.textContent = String(unread);
  const fresh = state.chat.filter((m) => m.id > seenChat && m.kind === 'comment').length;
  if (shell.chatCount) {
    shell.chatCount.hidden = !fresh || (current && current.key === 'chat');
    shell.chatCount.textContent = fresh > 99 ? '99+' : String(fresh);
  }
  if (current && current.key === 'chat' && state.chat.length) seenChat = state.chat[state.chat.length - 1].id;
  const { done, total } = guideProgress(state, ctx.checks);
  // Once every step is done the guide goes away for good: remembered in settings, so it never comes back.
  const setupDone = !!(state.settings && state.settings.setup_done);
  if (done >= total && state.settings && !setupDone) saveSetting({ setup_done: true });
  shell.guide.hidden = setupDone || done >= total;
  replace(shell.guide, h('b', null, 'Setup Guide'), h('div', { class: 'muted small' }, 'Complete your setup to get the most out of IgniteLive.'),
    h('div', { class: 'prog' }, h('i', { style: { width: `${(done / total) * 100}%` } })), h('div', { class: 'muted small', style: { textAlign: 'right' } }, `${done} / ${total}`),
    h('a', { class: 'btn primary', href: '#setup' }, 'View Guide'));
  const sync = state.sync || {};
  const healthy = state.backend === 'ready' && !state.status.overlay;
  replace(shell.sync, h('span', { class: `row ${healthy ? 'good' : 'bad'}` }, dot(healthy ? 'ok' : 'warn'), healthy ? 'All Systems Operational' : 'Something needs attention'),
    h('span', { class: 'row', style: { marginLeft: '28px' } }, icon('refresh', 14), state.ignite_account ? (sync.state === 'connected' ? 'Last sync: Just now' : 'Sync paused, working locally') : 'Working on this PC'));
  // Never present old information as current.
  const overlayError = state.status && state.status.overlay;
  const stale = state.backend !== 'ready';
  main.classList.toggle('stale', stale && state.ready);
  replace(shell.banner, stale ? h('div', { class: `banner ${state.backend === 'failed' ? 'err' : ''}` },
    state.backend === 'failed'
      ? ['Ignite could not start its background services.', button({ label: 'Try again', small: true, onClick: () => window.ignite.retryCore() })]
      : [state.ready ? 'Reconnecting… what you see may be out of date.' : 'Starting Ignite…'])
    : overlayError ? h('div', { class: 'banner err' }, overlayError.detail) : null);
  paintUpdate(state.update);
  syncPlayer(state, playerHome());
  syncBackground(state);
}

function keys(event) {
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return;
  if (event.key.toLowerCase() === 'k') { event.preventDefault(); openPalette(ctx); return; }
  const n = Number(event.key);
  const tabs = visibleTabs(ctx.nav);
  if (n >= 1 && n <= tabs.length) { event.preventDefault(); go(tabs[n - 1].sections[0][0]); }
}

/** The start-up screen: shown until the core has sent its first state, and for at least a moment, so it does not flash. */
function showSplash() {
  const splash = h('div', { class: 'splash', id: 'splash', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'splash-mark' }, logo('flame', 56)),
    h('div', { class: 'splash-name' }, 'IgniteLive'),
    h('div', { class: 'splash-note muted small' }, 'Starting…'));
  document.body.append(splash);
  const shownAt = Date.now();
  let done = false;
  const hide = () => {
    if (done) return;
    done = true;
    const wait = Math.max(0, 400 - (Date.now() - shownAt));
    setTimeout(() => {
      splash.classList.add('gone');
      setTimeout(() => splash.remove(), 450);
    }, wait);
  };
  const stop = store.watch('*', (state) => { if (state.ready) { stop(); hide(); } });
  setTimeout(hide, 12_000); // If the core never answers, the start-up screen must not stay forever.
}

async function boot() {
  showSplash();
  document.documentElement.dataset.look = 'classic'; // The default; replaced below by what you chose.
  applyTheme('violet');
  window.ignite.getPref('checklist').then((c) => { if (c && typeof c === 'object') ctx.checks = { overlays: !!c.overlays, alerts: !!c.alerts }; });
  const layout = Promise.all([window.ignite.getPref('nav'), window.ignite.getPref('advanced')]).then(([nav, advanced]) => {
    ctx.nav = normalizeNav(nav);
    ctx.advanced = advanced === true;
  }, () => {});
  Promise.all([window.ignite.getPref('look'), window.ignite.getPref('theme'), window.ignite.getPref('glass_strength')]).then(([look, theme, strength]) => {
    if (look === 'classic' || look === 'glass') document.documentElement.dataset.look = look;
    applyTheme(typeof theme === 'string' ? theme : 'violet', typeof strength === 'number' ? strength : 1);
    window.ignite.setLook(document.documentElement.dataset.look).catch(() => {});
  });
  document.documentElement.dataset.platform = /Mac/.test(navigator.userAgent) ? 'mac' : /Linux/.test(navigator.userAgent) ? 'linux' : 'windows';
  buildShell();
  store.watch('*', (state) => state.ready && paintShell(state));
  window.ignite.onEvents((batch) => {
    for (const message of batch) {
      if (message.t === 'navigate') go(message.d);
      else if (message.t === 'speak') handleSpeech(message.d);
      else {
        store.apply(message);
        if (message.t === 'notice') toast(message.d.text, message.d.level === 'error' ? 'error' : 'ok'); // Results of things you just did.
      }
    }
  });
  reportVoices();
  window.addEventListener('keydown', keys);
  window.addEventListener('hashchange', () => show(location.hash.slice(1) || 'home'));
  document.addEventListener('click', (e) => {
    if (shell.notices && !shell.notices.contains(e.target) && !shell.bell.contains(e.target)) { shell.notices.remove(); shell.notices = null; }
    if (shell.help && !shell.help.contains(e.target)) closeHelp();
  });
  try {
    store.apply({ t: 'state', d: await window.ignite.state() });
    store.apply({ t: 'backend', d: { state: 'ready' } });
  } catch {
    // The core isn't up yet: its first message arrives through the event stream.
  }
  await layout;
  paintNav();
  await new Promise((resolve) => {
    if (store.state.ready) resolve();
    else { const stop = store.watch(['ready'], () => { stop(); resolve(); }); }
  });
  const s = store.state.settings;
  const first = !location.hash && !s.setup_done && !s.tiktok_username && !s.twitch_channel && !s.youtube_channel;
  const target = first ? 'setup' : pageFor(location.hash.slice(1), EXTRA) || 'home';
  if (location.hash.slice(1) === target) show(target);
  else location.hash = target; // The change of address shows it.
  // Load the other pages while nothing else is happening, so opening one later is instant.
  const preload = () => { for (const name of [...SECTIONS.map(([k]) => k), ...Object.keys(EXTRA)]) import(`./pages/${name}.js`).catch(() => {}); };
  if (window.requestIdleCallback) requestIdleCallback(preload, { timeout: 3000 });
  else setTimeout(preload, 1500);
}

boot().catch((error) => { console.error(error); toast('Ignite could not start. Close it and open it again.', 'error', 20000); });
