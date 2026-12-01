// Going live, as the PyQt app did it: the pre-stream checks run first. Failing checks ask before anything starts
// ("Go Live Anyway"); warnings do not stop the stream. "Check first" shows the same list on its own.

import { h, replace } from './dom.js';
import { dialog } from './forms.js';
import { icon } from './icons.js';
import { act, ask, badge } from './ui.js';
import { confirm } from './confirm.js';

/** The checks as the core runs them: [{title, status, detail, ...}]. Null when they could not be run. */
export async function runChecks() {
  const result = await ask('checklist', {}, 'Ignite could not run the check just now.');
  return result && Array.isArray(result.data) ? result.data : null;
}

/** A check that will stop the stream from working. Anything that is neither ok nor a warning counts as a failure. */
export function isFailing(check) {
  return check.status !== 'ok' && check.status !== 'warn';
}

/** Runs the checks, asks about failures, then starts OBS's output (the same as Start streaming). */
export async function checkedGoLive() {
  const checks = await runChecks();
  if (!checks) return null;
  const failing = checks.filter(isFailing);
  if (failing.length) {
    const yes = await confirm(`${failing.length} thing${failing.length === 1 ? '' : 's'} will stop the stream from working`,
      failing.map((c) => c.title).join('. '), 'Go Live Anyway');
    if (!yes) return null;
  }
  return act(() => window.ignite.command('start_stream'));
}

/** Before you go live: Ignite's own look over everything (OBS, the key, overlays, sounds, rules). */
export function openChecklist() {
  const body = h('div', { class: 'checklist-body' },
    h('div', { class: 'skeleton', style: { height: '44px' } }), h('div', { class: 'skeleton', style: { height: '44px' } }),
    h('div', { class: 'skeleton', style: { height: '44px' } }));
  dialog('Before you go live', () => [body,
    h('div', { class: 'muted small' }, 'Ignite checks what it can see. Anything it cannot check is left out rather than guessed at.')]);
  runChecks().then((checks) => {
    if (!checks) { replace(body, h('div', { class: 'note' }, 'Ignite could not run the check just now.')); return; }
    replace(body, h('div', { class: 'list' }, checks.map((c) => h('div', { class: 'list-row' },
      h('span', { class: `check ${c.status === 'ok' ? 'done' : ''}` }, c.status === 'ok' ? icon('check', 13) : null),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', null, c.title),
        c.detail ? h('div', { class: 'muted small' }, c.detail) : null),
      c.status === 'ok' ? null : badge(c.status === 'warn' ? 'Worth a look' : 'Needs you', c.status === 'warn' ? 'warn' : 'err')))));
  }).catch(() => replace(body, h('div', { class: 'note' }, 'Ignite could not run the check just now.')));
}
