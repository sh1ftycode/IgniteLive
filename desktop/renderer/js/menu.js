// A small menu at a point on the screen: from a right-click, or under a button. Closes on a choice, a click outside or Escape.

import { h } from './dom.js';

let current = null;

export function closeMenu() {
  if (!current) return;
  current.el.remove();
  document.removeEventListener('mousedown', current.dismiss, true);
  document.removeEventListener('keydown', current.onKey, true);
  current = null;
}

/** items: [label, action] pairs, or null for a line between groups. */
export function openMenu(x, y, heading, items) {
  closeMenu();
  const el = h('div', { class: 'card chat-menu', role: 'menu' },
    heading ? h('div', { class: 'muted small menu-head' }, heading) : null,
    items.map((item) => (item === null
      ? h('hr', { class: 'menu-line' })
      : h('button', { type: 'button', role: 'menuitem', onClick: () => { closeMenu(); item[1](); } }, item[0]))));
  document.body.append(el);
  // Keep it on screen: a menu opened near the right or bottom edge opens back inside the window.
  const left = Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  const dismiss = (event) => { if (!el.contains(event.target)) closeMenu(); };
  const onKey = (event) => { if (event.key === 'Escape') closeMenu(); };
  current = { el, dismiss, onKey };
  document.addEventListener('mousedown', dismiss, true);
  document.addEventListener('keydown', onKey, true);
}

/** Opens a menu under an element (a button), so it lines up with what was clicked. */
export function openMenuUnder(anchor, heading, items) {
  const box = anchor.getBoundingClientRect();
  openMenu(box.left, box.bottom + 4, heading, items);
}
