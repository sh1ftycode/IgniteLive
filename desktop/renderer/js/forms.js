// Form controls bound to a plain object, and the dialog the editors live in.
// Nothing here saves by itself: the editor decides when to send the whole thing to the core.

import { h, replace } from './dom.js';
import { icon } from './icons.js';
import { button, field } from './ui.js';

/** `onChange`, when given, fires once the field is left (not on every keystroke): for settings that save themselves. */
export function text(draft, key, label, { hint, placeholder = '', max = 200, onChange } = {}) {
  const el = h('input', { class: 'input', value: draft[key] ?? '', placeholder, maxlength: String(max), 'aria-label': label });
  el.addEventListener('input', () => { draft[key] = el.value; });
  if (onChange) el.addEventListener('change', () => onChange(draft[key]));
  return field(label, el, hint);
}

export function area(draft, key, label, { hint, rows = 3, max = 2000, onChange } = {}) {
  const el = h('textarea', { class: 'input', rows: String(rows), maxlength: String(max), spellcheck: 'false', 'aria-label': label });
  el.value = draft[key] ?? '';
  el.addEventListener('input', () => { draft[key] = el.value; });
  if (onChange) el.addEventListener('change', () => onChange(draft[key]));
  return field(label, el, hint);
}

export function number(draft, key, label, { hint, min = 0, max = 100000000, step = 1 } = {}) {
  const el = h('input', { class: 'input', type: 'number', min: String(min), max: String(max), step: String(step), 'aria-label': label });
  el.value = String(draft[key] ?? 0);
  el.addEventListener('input', () => {
    const value = Number(el.value);
    draft[key] = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
  });
  return field(label, el, hint);
}

export function choice(draft, key, label, options, { hint, onChange } = {}) {
  const el = h('select', { class: 'select', 'aria-label': label }, options.map(([value, name]) => h('option', { value }, name)));
  el.value = draft[key] ?? (options[0] && options[0][0]) ?? '';
  el.addEventListener('change', () => { draft[key] = el.value; if (onChange) onChange(el.value); });
  return field(label, el, hint);
}

export function check(draft, key, label, hint) {
  const el = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label });
  el.checked = !!draft[key];
  el.addEventListener('change', () => { draft[key] = el.checked; });
  return h('div', { class: 'list-row' }, h('div', { style: { flex: 1 } }, h('div', null, label), hint ? h('div', { class: 'muted small' }, hint) : null),
    h('label', { class: 'switch' }, el, h('i')));
}

export function colour(draft, key, label, { onChange } = {}) {
  const swatch = h('input', { type: 'color', class: 'colour', 'aria-label': label });
  swatch.value = draft[key] || '#000000';
  const code = h('input', { class: 'input mono', maxlength: '7', 'aria-label': `${label} colour code`, style: { width: '110px' } });
  code.value = draft[key] || '';
  swatch.addEventListener('input', () => { draft[key] = swatch.value; code.value = swatch.value; });
  if (onChange) swatch.addEventListener('change', () => onChange(draft[key]));
  code.addEventListener('change', () => {
    const value = code.value.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(value)) { draft[key] = value; swatch.value = value; if (onChange) onChange(value); }
    else code.value = draft[key] || '';
  });
  return field(label, h('div', { class: 'row' }, swatch, code));
}

/** A list of short strings, edited as chips. */
export function chips(draft, key, label, { hint, placeholder = 'Add and press Enter', max = 20 } = {}) {
  const wrap = h('div', { class: 'chips-edit' });
  const input = h('input', { class: 'input', placeholder, 'aria-label': label });
  const draw = () => replace(wrap, (draft[key] || []).map((value, i) => h('span', { class: 'chip' }, value,
    h('button', { type: 'button', 'aria-label': `Remove ${value}`, onClick: () => { draft[key].splice(i, 1); draw(); } }, icon('x', 12)))));
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const value = input.value.trim().slice(0, 40);
    if (!value) return;
    draft[key] = [...(draft[key] || []), value].slice(0, max);
    input.value = '';
    draw();
  });
  draw();
  return field(label, h('div', { class: 'stack', style: { gap: '6px' } }, wrap, input), hint);
}

export function slider(draft, key, label, { min = 0, max = 100, hint, format = (v) => String(v) } = {}) {
  const out = h('span', { class: 'muted small', style: { minWidth: '52px', textAlign: 'right' } }, format(draft[key] ?? 0));
  const el = h('input', { type: 'range', min: String(min), max: String(max), 'aria-label': label });
  el.value = String(draft[key] ?? 0);
  el.addEventListener('input', () => { draft[key] = Number(el.value); out.textContent = format(draft[key]); });
  return field(label, h('div', { class: 'row' }, el, out), hint);
}

/** A dialog that fills with whatever `build(close)` returns, redrawn by calling the returned `redraw`. */
export function dialog(title, build, { wide = false } = {}) {
  const body = h('div', { class: 'dialog-body' });
  const bg = h('div', { class: 'overlay-bg', onClick: (e) => e.target === bg && close() },
    h('div', { class: `dialog ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', { class: 'dialog-head' }, h('h2', null, title),
        h('button', { class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', onClick: () => close() }, icon('x', 16))),
      body));
  function close() {
    bg.remove();
    document.removeEventListener('keydown', onKey);
  }
  function onKey(e) { if (e.key === 'Escape') close(); }
  const redraw = () => replace(body, build(close, redraw));
  redraw();
  document.addEventListener('keydown', onKey);
  document.body.append(bg);
  const first = body.querySelector('input, select, textarea, button');
  if (first) first.focus();
  return { close, redraw };
}

export function footer(onCancel, onSave, saveLabel = 'Save') {
  return h('div', { class: 'dialog-foot' }, button({ label: 'Cancel', onClick: onCancel }),
    button({ label: saveLabel, variant: 'primary', onClick: onSave }));
}
