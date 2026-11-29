import { h } from '../dom.js';

import { act, badge, button, card, empty, field, liveView, seg, select, toggle } from '../ui.js';
import { addPresetRules, deleteGoal, deleteRule, duplicateRule, exportRules, importRules, openGoalEditor, openRuleEditor } from '../rule-editor.js';
import { openSimulator } from '../simulate.js';
import { confirm } from '../confirm.js';

export default function alerts(ctx) {
  const el = h('div', { class: 'page' });
  const local = { tab: 'rules', activity: 'all', draft: { title: 'Thanks for the support!', text: 'This is a test alert.', sound: '' } };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const tabs = seg([['rules', 'Rules'], ['activity', 'Activity'], ['sounds', 'Sounds']], local.tab, (v) => { local.tab = v; redraw(); });
    const body = local.tab === 'activity' ? activityTab(s, local, redraw)
      : local.tab === 'sounds' ? soundsTab(ctx, s)
        : rulesTab(ctx, s, redraw, local);
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Alerts'),
        h('p', null, 'What Ignite does when viewers follow, gift or type a command: overlays, sounds, speech, scenes and more.'))),
      tabs,
      body,
    ];
  });
  return { el, watch: ['rules', 'sounds', 'goals', 'goal_defs', 'settings', 'obs', 'catalog', 'activity'], update: redraw };
}

function rulesTab(ctx, s, redraw, local) {
  return h('div', { class: 'stack' },
    rulesCard(ctx, s, redraw),
    typesCard(s, redraw),
    testCard(ctx, s, local.draft),
    goalsCard(ctx, s));
}

function rulesCard(ctx, s, redraw) {
  const rules = s.rules || [];
  const raw = (id) => (s.settings.action_rules || []).find((r) => r.id === id);
  const more = select([['', 'More…'], ['auto', 'Add Auto-Clip rules'], ['tt', 'Add TT Interactive rules (Minecraft)'],
    ['export', 'Export rules…'], ['import', 'Import rules…']], '', async (choice) => {
    const current = ctx.store.state;
    if (choice === 'auto') await act(() => addPresetRules('auto_clip'));
    if (choice === 'tt') await act(() => addPresetRules('tt_interactive'));
    if (choice === 'export') await act(() => exportRules(current));
    if (choice === 'import') { await act(() => importRules()); }
  }, 'More actions');
  return card('Rules', h('div', { class: 'stack' },
    h('div', { class: 'row wrap' },
      button({ label: 'New rule', icon: 'plus', variant: 'primary', small: true, onClick: () => openRuleEditor(s, null, redraw) }),
      more),
    rules.length ? h('div', { class: 'list' }, rules.map((r) => h('div', { class: 'list-row' },
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', null, r.name, ' ', r.enabled ? null : badge('Off')),
        h('div', { class: 'muted small ellipsis' }, `${r.trigger} → ${r.does}`)),
      button({ label: 'Test', small: true, title: "Run this rule's actions now with sample values (ignores cooldowns)", onClick: () => act(() => window.ignite.command('run_rule', { id: r.id })) }),
      button({ label: 'Duplicate', small: true, onClick: () => duplicateRule(s, r.id) }),
      button({ label: 'Edit', small: true, onClick: () => openRuleEditor(s, raw(r.id), redraw) }),
      button({ icon: 'trash', label: '', title: `Delete ${r.name}`, small: true, variant: 'ghost', onClick: async () => {
        if (await confirm(`Delete “${r.name}”?`, 'This cannot be undone.')) await deleteRule(s, r.id);
      } }),
      toggle(r.enabled, async (on) => (await act(() => window.ignite.command('set_rule_enabled', { id: r.id, enabled: on }))) !== null, `${r.name} on or off`))))
      : empty('No rules yet', 'A rule says what Ignite should do when something happens in chat.')));
}

function typesCard(s, redraw) {
  const triggers = Object.entries((s.catalog && s.catalog.triggers) || {});
  return card('Alert types', h('div', { class: 'stack' },
    h('div', { class: 'muted small' }, 'What can start a rule. Pick one to add a rule for it.'),
    h('div', { class: 'row wrap' }, triggers.map(([key, name]) => button({
      label: name, small: true, title: `Add a rule that starts when: ${name.toLowerCase()}`,
      onClick: () => openRuleEditor(s, null, redraw, key),
    })))));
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

function testCard(ctx, s, draft) {
  return card('Preview', h('div', { class: 'stack' },
    h('div', { class: 'muted small' }, 'Alerts and their sounds play in the Alerts overlay, so they are in the stream, not in this window.'),
    h('div', { class: 'grid cols-2' }, input('Title', draft, 'title', 80), input('Text', draft, 'text', 300)),
    field('Sound', select([['', 'No sound'], ...(s.sounds || []).map((n) => [n, n])], draft.sound, (v) => { draft.sound = v; }, 'Sound')),
    h('div', { class: 'row wrap' },
      button({ label: 'Send test alert', variant: 'primary', title: 'A sample gift and follow on the Alerts overlay', onClick: async () => {
        await act(() => window.ignite.command('simulate', { kind: 'gift', user: 'Test viewer', gift: 'Rose', count: 5, diamonds: 1 }));
        await act(() => window.ignite.command('simulate', { kind: 'follow', user: 'Another viewer' }));
      } }),
      button({ label: 'Show this alert on the overlay', onClick: () => act(() => window.ignite.command('alert', { ...draft })) }),
      button({ label: 'Simulate events', onClick: openSimulator }),
      button({ label: 'Preview in browser', icon: 'external', title: 'The Alerts overlay with sample alerts, in your browser', onClick: () => act(() => window.ignite.openExternal({ overlay: 'alerts' })) }),
      button({ label: 'Notification settings', title: 'Messages, speech and Discord forwarding', onClick: () => ctx.go('preferences') }))));
}

function activityTab(s, local, redraw) {
  const filter = seg([['all', 'All'], ['follow', 'Follows'], ['gift', 'Gifts'], ['share', 'Shares']], local.activity, (v) => { local.activity = v; redraw(); });
  const items = (s.activity || []).filter((a) => local.activity === 'all' || a.kind === local.activity).slice().reverse();
  return card('Alert activity', h('div', { class: 'stack' },
    h('div', { class: 'row between wrap' }, h('span', { class: 'muted small' }, 'Follows, gifts and shares since Ignite started.'), filter),
    items.length ? h('div', { class: 'list' }, items.map((a) => h('div', { class: 'list-row' },
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', null, describeActivity(a)),
        h('div', { class: 'muted small' }, a.platform)),
      h('span', { class: 'muted small' }, new Date(a.at).toLocaleTimeString())))) : empty('No alerts yet', "They're listed here as viewers follow, gift or share your LIVE.")));
}

export function describeActivity(a) {
  if (a.kind === 'follow') return `${a.name} followed`;
  if (a.kind === 'share') return `${a.name} shared your LIVE`;
  return `${a.name} sent ${a.count} × ${a.gift}${a.diamonds ? ` (${a.diamonds} coins)` : ''}`;
}

function soundsTab(ctx, s) {
  const names = s.sounds || [];
  const refresh = async () => {
    const fresh = await window.ignite.state();
    ctx.store.apply({ t: 'patch', k: 'sounds', d: fresh.sounds || [] });
  };
  return card('Sounds', h('div', { class: 'stack' },
    h('div', { class: 'row between wrap' },
      h('span', { class: 'muted small' }, 'mp3, wav or ogg files in the sounds folder. Rules, chat commands and the test buttons use them.'),
      h('div', { class: 'row' },
        button({ label: 'Open sounds folder', icon: 'external', small: true, onClick: () => act(() => window.ignite.call('open_folder', { which: 'sounds' })) }),
        button({ label: 'Refresh', icon: 'refresh', small: true, onClick: refresh }))),
    names.length ? h('div', { class: 'list' }, names.map((n) => h('div', { class: 'list-row' },
      h('span', { class: 'grow' }, n),
      button({ label: 'Play', icon: 'play', small: true, onClick: () => act(() => window.ignite.command('play_sound', { name: n })) }))))
      : empty('No sounds yet', 'Add files to the sounds folder, then Refresh.')));
}

function input(label, draft, key, max) {
  const el = h('input', { class: 'input', maxlength: String(max), value: draft[key], 'aria-label': label });
  el.addEventListener('input', () => { draft[key] = el.value; });
  return field(label, el);
}
