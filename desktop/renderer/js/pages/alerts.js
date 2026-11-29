import { h } from '../dom.js';

import { act, badge, button, card, empty, field, liveView, select, toggle } from '../ui.js';
import { deleteGoal, deleteRule, openGoalEditor, openRuleEditor } from '../rule-editor.js';
import { confirm } from '../confirm.js';

export default function alerts(ctx) {
  const el = h('div', { class: 'page' });
  const draft = { title: 'Thanks for the support!', text: 'This is a test alert.', sound: '' };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Alerts'),
        h('p', null, 'What Ignite does when viewers follow, gift or type a command: overlays, sounds, speech, scenes and more.'))),
      rulesCard(ctx, s, redraw),
      goalsCard(ctx, s),
      testCard(s, draft),
    ];
  });
  return { el, watch: ['rules', 'sounds', 'goals', 'goal_defs', 'settings', 'obs', 'catalog'], update: redraw };
}

function rulesCard(ctx, s, redraw) {
  const rules = s.rules || [];
  const raw = (id) => (s.settings.action_rules || []).find((r) => r.id === id);
  return card('Rules', rules.length ? h('div', { class: 'list' }, rules.map((r) => h('div', { class: 'list-row' },
    h('div', { style: { flex: 1, minWidth: 0 } }, h('div', null, r.name, ' ', r.enabled ? null : badge('Off')),
      h('div', { class: 'muted small ellipsis' }, `${r.trigger} → ${r.does}`)),
    button({ label: 'Test', small: true, onClick: () => act(() => window.ignite.command('run_rule', { id: r.id })) }),
    button({ label: 'Edit', small: true, onClick: () => openRuleEditor(s, raw(r.id), redraw) }),
    button({ icon: 'trash', label: '', title: `Delete ${r.name}`, small: true, variant: 'ghost', onClick: async () => {
      if (await confirm(`Delete “${r.name}”?`, 'This cannot be undone.')) await deleteRule(s, r.id);
    } }),
    toggle(r.enabled, async (on) => (await act(() => window.ignite.command('set_rule_enabled', { id: r.id, enabled: on }))) !== null, `${r.name} on or off`))))
    : empty('No rules yet', 'A rule says what Ignite should do when something happens in chat.'),
  button({ label: 'New rule', icon: 'plus', variant: 'primary', small: true, onClick: () => openRuleEditor(s, null, redraw) }));
}

function goalsCard(ctx, s) {
  const defs = s.goal_defs || [];
  const live = Object.fromEntries((s.goals || []).map((g) => [g.id, g]));
  const raw = (id) => (s.settings.goals || []).find((g) => g.id === id);
  return card('Goals', defs.length ? h('div', { class: 'list' }, defs.map((g) => {
    const now = live[g.id] || {};
    const target = now.target || g.target || 1;
    const current = now.current || 0;
    return h('div', { class: 'list-row' },
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', null, g.name),
        h('div', { class: 'muted small' }, g.describe),
        h('div', { class: 'prog', style: { marginTop: '6px' } }, h('i', { style: { width: `${Math.min(100, (current / target) * 100)}%` } }))),
      h('span', { class: 'muted small' }, `${current} / ${target}`),
      button({ label: 'Test', small: true, onClick: () => act(() => window.ignite.call('test_goal', { id: g.id })) }),
      button({ label: 'Reset', small: true, onClick: () => act(() => window.ignite.call('reset_goal', { id: g.id })) }),
      button({ label: 'Edit', small: true, onClick: () => openGoalEditor(s, raw(g.id)) }),
      button({ icon: 'trash', label: '', title: `Delete ${g.name}`, small: true, variant: 'ghost', onClick: async () => {
        if (await confirm(`Delete “${g.name}”?`, 'This cannot be undone.')) await deleteGoal(s, g.id);
      } }));
  })) : empty('No goals yet', 'A goal is a bar on your overlay that fills as likes, coins or follows come in.'),
  h('div', { class: 'row' }, button({ label: 'Overlay link', small: true, variant: 'ghost', onClick: () => ctx.go('overlays') }),
    button({ label: 'New goal', icon: 'plus', variant: 'primary', small: true, onClick: () => openGoalEditor(s, null) })));
}

function testCard(s, draft) {
  return card('Try it out', h('div', { class: 'stack' },
    h('div', { class: 'grid cols-2' }, input('Title', draft, 'title', 80), input('Text', draft, 'text', 300)),
    field('Sound', select([['', 'No sound'], ...(s.sounds || []).map((n) => [n, n])], draft.sound, (v) => { draft.sound = v; }, 'Sound')),
    h('div', { class: 'row wrap' },
      button({ label: 'Show on the Alerts overlay', variant: 'primary', onClick: () => act(() => window.ignite.command('alert', { ...draft })) }),
      button({ label: 'Pretend someone followed', onClick: () => act(() => window.ignite.command('simulate', { kind: 'follow', user: 'Test viewer' })) }),
      button({ label: 'Pretend a gift', onClick: () => act(() => window.ignite.command('simulate', { kind: 'gift', user: 'Test viewer', gift: 'Rose', count: 1, diamonds: 1 })) }),
      button({ label: 'Open the sounds folder', icon: 'external', onClick: () => act(() => window.ignite.call('open_folder', { which: 'sounds' })) })),
    h('div', { class: 'muted small' }, 'Test events are marked as simulated: they never count in your stream report, points or leaderboards.')));
}

function input(label, draft, key, max) {
  const el = h('input', { class: 'input', maxlength: String(max), value: draft[key], 'aria-label': label });
  el.addEventListener('input', () => { draft[key] = el.value; });
  return field(label, el);
}

