// The sidebar: five tabs, each with the pages it holds. You choose their order, names and which ones show.

import { h, replace } from './dom.js';
import { dialog } from './forms.js';
import { icon } from './icons.js';
import { button, toggle } from './ui.js';

export const TABS = Object.freeze([
  { key: 'home', name: 'Home', icon: 'overview', sections: [['home', 'Home']] },
  { key: 'chat', name: 'Chat', icon: 'chat', sections: [['chat', 'Chat'], ['viewers', 'Viewers']] },
  { key: 'music', name: 'Music', icon: 'music', sections: [['music', 'Music']] },
  { key: 'overlays', name: 'Overlays', icon: 'overlays', sections: [['overlays', 'Overlays'], ['alerts', 'Alerts'], ['themes', 'Themes']] },
  { key: 'settings', name: 'Settings', icon: 'settings',
    sections: [['integrations', 'Connections'], ['preferences', 'Preferences'], ['account', 'Account'], ['games', 'Games'], ['analytics', 'Analytics']] },
]);
const ALWAYS_SHOWN = 'settings'; // Hiding it would hide the way back.
// Pages that were merged into others: their old addresses still work.
export const ALIASES = Object.freeze({ overview: 'home', stream: 'home' });
export const SECTIONS = TABS.flatMap((tab) => tab.sections);
const NAME_MAX = 24;

/** The page an address shows, or '' for none. `extra` are pages outside the tabs (the setup guide). */
export function pageFor(key, extra = {}) {
  const k = ALIASES[key] || key;
  return SECTIONS.some(([s]) => s === k) || Object.prototype.hasOwnProperty.call(extra, k) ? k : '';
}

export function tabOf(page) {
  return TABS.find((tab) => tab.sections.some(([s]) => s === page)) || null;
}

/** Your sidebar: { order, hidden, names } from prefs, made safe. Unknown tabs are dropped and missing ones added. */
export function normalizeNav(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const known = TABS.map((t) => t.key);
  const order = [...new Set((Array.isArray(s.order) ? s.order : []).filter((k) => known.includes(k)))];
  for (const k of known) if (!order.includes(k)) order.push(k);
  const hidden = [...new Set((Array.isArray(s.hidden) ? s.hidden : []).filter((k) => known.includes(k) && k !== ALWAYS_SHOWN))];
  const names = {};
  for (const [k, v] of Object.entries(s.names && typeof s.names === 'object' ? s.names : {})) {
    const name = typeof v === 'string' ? v.trim().slice(0, NAME_MAX) : '';
    if (known.includes(k) && name) names[k] = name;
  }
  return { order, hidden, names };
}

/** The tabs as the sidebar shows them: in your order, with your names, without the hidden ones. */
export function visibleTabs(nav) {
  const n = normalizeNav(nav);
  return n.order.filter((k) => !n.hidden.includes(k)).map((k) => {
    const tab = TABS.find((t) => t.key === k);
    return { ...tab, name: n.names[k] || tab.name };
  });
}

/** Rearrange, rename and show or hide the sidebar's tabs. `save(nav)` stores and applies them. */
export function customizeSidebar(current, save) {
  let nav = normalizeNav(current);
  const commit = (next, redraw) => { nav = normalizeNav(next); save(nav); redraw(); };
  dialog('Customize the sidebar', (close, redraw) => {
    const rows = nav.order.map((k, i) => {
      const tab = TABS.find((t) => t.key === k);
      const name = h('input', { class: 'input', value: nav.names[k] || '', placeholder: tab.name, maxlength: String(NAME_MAX), 'aria-label': `Name for ${tab.name}` });
      name.addEventListener('change', () => commit({ ...nav, names: { ...nav.names, [k]: name.value } }, redraw));
      const move = (by) => {
        const order = [...nav.order];
        order.splice(i, 1);
        order.splice(i + by, 0, k);
        commit({ ...nav, order }, redraw);
      };
      return h('div', { class: 'list-row customize-row' },
        k === ALWAYS_SHOWN ? h('span', { class: 'muted small', title: 'Settings always shows' }, 'Always')
          : toggle(!nav.hidden.includes(k), (on) => commit({ ...nav, hidden: on ? nav.hidden.filter((x) => x !== k) : [...nav.hidden, k] }, redraw), `Show ${tab.name}`),
        h('div', { class: 'grow' }, name),
        moveButton('up', `Move ${tab.name} up`, i > 0, () => move(-1)),
        moveButton('down', `Move ${tab.name} down`, i < nav.order.length - 1, () => move(1)));
    });
    return [
      h('div', { class: 'muted small' }, 'Turn tabs on or off, give them your own names, and move them up or down. A hidden tab’s pages are still in Search (Ctrl+K).'),
      h('div', { class: 'list' }, rows),
      h('div', { class: 'row between' },
        button({ label: 'Reset', variant: 'ghost', onClick: () => commit({}, redraw) }),
        button({ label: 'Done', variant: 'primary', onClick: close })),
    ];
  });
}

/** An up or down arrow for a list you can reorder. */
export function moveButton(direction, label, enabled, onClick) {
  return h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': label, title: label, disabled: !enabled, onClick }, icon(direction));
}

/** The row of pages above a tab that holds more than one. */
export function subnav(tab, page, go, extra) {
  if (!tab || tab.sections.length < 2) return null;
  const bar = h('div', { class: 'subnav' });
  replace(bar, h('div', { class: 'tabs', role: 'tablist' }, tab.sections.map(([key, text]) =>
    h('button', { role: 'tab', type: 'button', 'aria-selected': String(key === page), onClick: () => go(key) }, text))), extra || null);
  return bar;
}
