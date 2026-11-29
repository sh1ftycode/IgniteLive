// Shared building blocks, so every page looks and behaves the same.

import { h, replace } from './dom.js';
import { icon } from './icons.js';

export function toast(text, level = 'info', ms = 5000) {
  const host = document.getElementById('toasts');
  const el = h('div', { class: `toast ${level === 'error' ? 'err' : level === 'ok' ? 'ok' : ''}`, role: level === 'error' ? 'alert' : 'status' },
    h('div', { style: { flex: 1 } }, text),
    h('button', { class: 'btn ghost icon small', 'aria-label': 'Dismiss', onClick: () => el.remove() }, icon('x', 14)));
  host.append(el);
  while (host.children.length > 4) host.firstChild.remove();
  setTimeout(() => el.remove(), ms);
}

/** Runs something that talks to the core; says what happened in plain words either way. */
export async function act(work, { ok, fail } = {}) {
  try {
    const result = await work();
    if (ok) toast(typeof ok === 'function' ? ok(result) : ok, 'ok', 3500);
    else if (result && result.message) toast(result.message, 'ok', 3500);
    return result;
  } catch (error) {
    toast(fail ? `${fail} ${cleanError(error)}` : cleanError(error), 'error');
    return null;
  }
}

/** Electron wraps errors as "Error invoking remote method …: Error: message": keep only the message. */
export function cleanError(error) {
  const text = String((error && error.message) || error || '');
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') || 'That did not work. Try again.';
}

/**
 * A button. `off` is a reason it can't do its job yet (say, "Connect OBS first"): it stays clickable and says that
 * instead of doing nothing, so it never looks broken. `disabled` is for a button that truly can't be pressed.
 */
export function button({ label, icon: iconName, variant = '', small = false, onClick, disabled = false, title, type = 'button', off = '' }) {
  const el = h('button', { class: `btn ${variant} ${small ? 'small' : ''} ${off ? 'is-off' : ''}`, type, title: off || title, disabled },
    iconName && icon(iconName), label && h('span', null, label));
  if (onClick) {
    el.addEventListener('click', async () => {
      if (el.disabled) return;
      if (off) { toast(off, 'info', 4000); return; }
      el.disabled = true;
      try {
        await onClick(el);
      } finally {
        el.disabled = disabled;
      }
    });
  }
  return el;
}

/** A question to the core (a query). Failures are shown in plain words instead of leaving the page blank. */
export async function ask(name, args = {}, fail = 'Ignite could not load that.') {
  try {
    const result = await window.ignite.query(name, args);
    if (result && result.ok) return result;
    toast(fail, 'error');
    return null;
  } catch (error) {
    toast(`${fail} ${cleanError(error)}`, 'error');
    return null;
  }
}

export function iconButton(name, label, onClick, variant = 'ghost') {
  return h('button', { class: `btn ${variant} icon`, 'aria-label': label, title: label, type: 'button', onClick }, icon(name));
}

export function toggle(checked, onChange, label) {
  const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label });
  input.checked = !!checked;
  input.addEventListener('change', async () => {
    const wanted = input.checked;
    input.disabled = true;
    const done = await onChange(wanted);
    if (done === false) input.checked = !wanted; // Didn't save: show what is still true.
    input.disabled = false;
  });
  return h('label', { class: 'switch' }, input, h('i'));
}

export function badge(text, kind = '') {
  return h('span', { class: `badge ${kind}` }, text);
}

export function dot(kind, extra = '') {
  return h('span', { class: `dot ${kind} ${extra}` });
}

export function field(label, control, hint) {
  return h('div', { class: 'field' }, h('label', null, label), control, hint && h('div', { class: 'hint' }, hint));
}

export function card(title, content, actions) {
  return h('section', { class: 'card' },
    (title || actions) && h('header', null, title ? h('h2', null, title) : h('span'), actions),
    content);
}

export function empty(title, text, action) {
  return h('div', { class: 'empty' }, h('strong', null, title), text && h('div', null, text), action);
}

export function seg(options, value, onPick) {
  const wrap = h('div', { class: 'seg', role: 'group' });
  const draw = (current) => replace(wrap, options.map(([key, text]) =>
    h('button', { type: 'button', 'aria-pressed': String(key === current), onClick: () => { onPick(key); draw(key); } }, text)));
  draw(value);
  return wrap;
}

export function tabs(items, current, onPick) {
  const wrap = h('div', { class: 'tabs', role: 'tablist' });
  const draw = (selected) => replace(wrap, items.map(([key, text]) =>
    h('button', { role: 'tab', 'aria-selected': String(key === selected), onClick: () => { onPick(key); draw(key); } }, text)));
  draw(current);
  return wrap;
}

/** Copy button that says it worked. */
export function copyButton(getText, label = 'Copy') {
  return button({
    label, icon: 'copy', small: true, onClick: async () => {
      await act(() => window.ignite.copy(getText()), { ok: 'Copied.' });
    },
  });
}

/** A setting that saves as soon as it changes. Returns false when it couldn't (the control then shows the old value). */
export async function saveSetting(values) {
  const result = await act(() => window.ignite.saveSettings(values), { fail: 'Ignite could not save that.' });
  return result !== null;
}

export function settingToggle(state, key, title, hint) {
  return h('div', { class: 'list-row' },
    h('div', { class: 'grow' }, h('div', null, title), hint && h('div', { class: 'muted small' }, hint)),
    toggle(state.settings[key], (on) => saveSetting({ [key]: on }), title));
}

/** A text/number setting: saved when you leave the field or press Enter, never mid-typing. */
export function settingText(state, key, label, { hint, type = 'text', placeholder = '' } = {}) {
  const input = h('input', { class: 'input', type, placeholder, spellcheck: 'false' });
  input.value = state.settings[key] ?? '';
  let saved = input.value;
  const commit = async () => {
    const raw = input.value.trim();
    if (raw === String(saved)) return;
    const value = type === 'number' ? Number(raw) : raw;
    if (type === 'number' && !Number.isFinite(value)) { input.value = saved; return; }
    if (await saveSetting({ [key]: value })) saved = raw;
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  return field(label, input, hint);
}

export function select(options, value, onChange, label) {
  const el = h('select', { class: 'select', 'aria-label': label },
    options.map(([key, text]) => h('option', { value: key }, text)));
  el.value = value;
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

export function platformName(key) {
  return { tiktok: 'TikTok', twitch: 'Twitch', youtube: 'YouTube' }[key] || key;
}

export function statusKind(state) {
  return { connected: 'ok', connecting: 'warn', degraded: 'warn', error: 'err', offline: '' }[state] ?? '';
}

/**
 * Redraws `el` from `build()`, but never while you are typing in it: that redraw waits until you leave the field,
 * so nothing you are in the middle of entering is lost.
 */
export function liveView(el, build) {
  let waiting = false;
  const draw = () => {
    waiting = false;
    el.replaceChildren(...[].concat(build()).flat(Infinity).filter(Boolean));
  };
  el.addEventListener('focusout', () => {
    if (waiting) setTimeout(() => { if (!el.contains(document.activeElement)) draw(); }, 0);
  });
  return () => {
    const active = document.activeElement;
    if (active && el.contains(active) && active.matches('input, textarea, select')) { waiting = true; return; }
    draw();
  };
}

/** Streamlabs reports the TikTok LIVE application as a code; this says it in words. */
export function accessText(status, canBeLive) {
  if (canBeLive) return 'TikTok lets this account go live from a computer.';
  return {
    never_applied: 'You have not applied for TikTok LIVE access from a computer yet.',
    pending: 'Your TikTok LIVE application is still being looked at.',
    rejected: 'TikTok turned down the last application.',
    approved: 'TikTok approved the application, but it is not active yet.',
  }[String(status || '').toLowerCase()] || 'TikTok has not granted this account access yet.';
}
