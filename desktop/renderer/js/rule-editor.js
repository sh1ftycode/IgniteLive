// Create or change an action rule: when something happens, do these things.
// The core checks every field again when it saves (actions/rules.py), so this only has to be clear, not strict.

import { h, replace } from './dom.js';
import { icon } from './icons.js';
import { area, check, chips, choice, dialog, footer, number, text } from './forms.js';
import { button, saveSetting, toast } from './ui.js';

const WITH_TEXT = { alert: 'Alert text', tts: 'What to say', song: 'Song to request', minecraft: 'Command or message' };
const PLATFORM_NAMES = { tiktok: 'TikTok', twitch: 'Twitch', youtube: 'YouTube' };

export function blankRule(kind = 'follow') {
  return { id: '', name: '', enabled: true, cooldown_s: 0, user_cooldown_s: 0,
    trigger: { kind, role: 'everyone', platforms: ['tiktok', 'twitch', 'youtube'] },
    actions: [{ kind: 'alert', text: '{user} followed!' }] };
}

export function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The fields a trigger needs beyond its kind. Separated out so it can be checked without a browser. */
export function triggerFields(kind) {
  return {
    gift: ['gifts', 'min_coins', 'max_coins'],
    like: ['every'],
    viewers: ['every'],
    spike: ['every', 'factor'],
    command: ['command'],
    goal: ['goal'],
    leader: ['board'],
    game_end: ['game'],
  }[kind] || [];
}

/** The fields an action needs beyond its kind. */
export function actionFields(kind) {
  return {
    alert: ['text', 'seconds'],
    sound: ['target', 'volume'],
    tts: ['text'],
    scene: ['target', 'seconds'],
    source: ['target', 'scene', 'mode', 'seconds'],
    song: ['text'],
    clip: ['seconds'],
    points: ['amount'],
    game: ['target'],
    minecraft: ['text', 'mode', 'repeat'],
    wait: ['seconds'],
  }[kind] || [];
}

export function openRuleEditor(state, existing, onSaved, kind = 'follow') {
  const rule = structuredClone(existing || blankRule(kind));
  const cat = state.catalog || {};
  const goals = (state.goal_defs || []).map((g) => [g.id, g.name || g.kind]);
  const scenes = ((state.obs && state.obs.scenes) || []).map((n) => [n, n]);
  const sounds = (state.sounds || []).map((n) => [n, n]);
  const error = h('div', { class: 'form-error' });

  const view = dialog(existing ? 'Edit rule' : 'New rule', (close) => [
    text(rule, 'name', 'Name', { placeholder: cat.triggers ? cat.triggers[rule.trigger.kind] : '', max: 60 }),
    h('h3', null, 'When this happens'),
    choice(rule.trigger, 'kind', 'Trigger', Object.entries(cat.triggers || {}), { onChange: () => { resetTrigger(rule); view.redraw(); } }),
    ...triggerControls(rule.trigger, { goals, cat }),
    rule.trigger.kind === 'viewers' || rule.trigger.kind === 'goal' || rule.trigger.kind === 'game_end' ? null
      : choice(rule.trigger, 'role', 'Who it counts for', Object.entries(cat.roles || {})),
    platformPicker(rule.trigger),
    h('h3', null, 'Do this'),
    h('div', { class: 'stack', style: { gap: '10px' } }, rule.actions.map((action, i) => actionCard(action, i))),
    button({ label: 'Add an action', icon: 'plus', small: true, onClick: () => { rule.actions.push({ kind: 'alert', text: '' }); view.redraw(); } }),
    placeholderHint(cat, rule.trigger.kind),
    h('h3', null, 'Limits'),
    h('div', { class: 'grid cols-2' }, number(rule, 'cooldown_s', 'Wait between runs (seconds)', { max: 86400 }),
      number(rule, 'user_cooldown_s', 'Wait per viewer (seconds)', { max: 86400 })),
    error,
    footer(close, () => save(close), existing ? 'Save rule' : 'Create rule'),
  ], { wide: true });

  function actionCard(action, index) {
    const body = h('div', { class: 'stack', style: { gap: '8px' } });
    const draw = () => replace(body, ...controlsFor(action));
    const kindPicker = choice(action, 'kind', 'Action', Object.entries(cat.actions || {}), { onChange: () => { resetAction(action); draw(); } });
    draw();
    return h('div', { class: 'action-card' },
      h('div', { class: 'row between' }, h('div', { style: { flex: 1 } }, kindPicker),
        h('div', { class: 'row', style: { gap: '4px' } },
          button({ icon: 'up', label: '', title: 'Move up', small: true, variant: 'ghost', disabled: index === 0, onClick: () => move(index, -1) }),
          button({ icon: 'down', label: '', title: 'Move down', small: true, variant: 'ghost', disabled: index === rule.actions.length - 1, onClick: () => move(index, 1) }),
          button({ icon: 'x', label: '', title: 'Remove', small: true, variant: 'ghost', onClick: () => { rule.actions.splice(index, 1); view.redraw(); } }))),
      body);
  }

  function move(index, by) {
    const [item] = rule.actions.splice(index, 1);
    rule.actions.splice(index + by, 0, item);
    view.redraw();
  }

  function controlsFor(action) {
    const fields = actionFields(action.kind);
    const out = [];
    if (fields.includes('text')) out.push(area(action, 'text', WITH_TEXT[action.kind] || 'Text', { rows: 2, max: 300 }));
    if (action.kind === 'sound') out.push(choice(action, 'target', 'Sound', [['', 'Pick a sound'], ...sounds]));
    if (action.kind === 'scene') out.push(choice(action, 'target', 'Scene', [['', 'Pick a scene'], ...scenes]));
    if (action.kind === 'source') {
      out.push(text(action, 'target', 'Source name', { max: 80 }));
      out.push(choice(action, 'scene', 'In this scene', [['', 'The scene showing now'], ...scenes]));
      out.push(choice(action, 'mode', 'What to do', (cat.source_modes || ['show', 'hide', 'toggle']).map((m) => [m, m[0].toUpperCase() + m.slice(1)])));
    }
    if (action.kind === 'game') out.push(choice(action, 'target', 'Game', [['', 'Stop the game'], ...Object.entries(cat.games || {})]));
    if (action.kind === 'points') out.push(number(action, 'amount', 'Points (a minus takes them away)', { min: -1000000, max: 1000000 }));
    if (action.kind === 'minecraft') {
      out.push(choice(action, 'mode', 'Send as', [['command', 'Console command'], ['broadcast', 'Message to everyone']]));
      out.push(choice(action, 'repeat', 'For a multi-gift', [['once', 'Run once'], ['per_gift', 'Run once per gift']]));
    }
    if (fields.includes('volume')) out.push(number(action, 'volume', 'Volume', { min: 0, max: 100 }));
    if (fields.includes('seconds')) {
      out.push(number(action, 'seconds', secondsLabel(action.kind), { min: 0, max: 3600, step: 0.5 }));
    }
    return out;
  }

  async function save(close) {
    if (!rule.actions.length) { error.textContent = 'Add at least one action.'; return; }
    const blank = rule.actions.find((a) => WITH_TEXT[a.kind] && !String(a.text || '').trim());
    if (blank) { error.textContent = `Fill in the ${(WITH_TEXT[blank.kind] || 'text').toLowerCase()}.`; return; }
    if (!rule.name.trim()) rule.name = (cat.triggers || {})[rule.trigger.kind] || 'Rule';
    const all = (state.settings.action_rules || []).slice();
    if (existing) {
      const at = all.findIndex((r) => r.id === existing.id);
      if (at >= 0) all[at] = rule; else all.push(rule);
    } else {
      rule.id = newId();
      all.push(rule);
    }
    if (await saveSetting({ action_rules: all })) {
      close();
      if (onSaved) onSaved();
    } else {
      error.textContent = 'Ignite could not save that rule.';
    }
  }

  function triggerControls(trigger, { goals: goalList, cat: catalog }) {
    const out = [];
    const fields = triggerFields(trigger.kind);
    if (fields.includes('gifts')) out.push(chips(trigger, 'gifts', 'Only these gifts', { hint: 'Leave empty for any gift.' }));
    if (fields.includes('min_coins')) {
      out.push(h('div', { class: 'grid cols-2' }, number(trigger, 'min_coins', 'At least this many coins'),
        number(trigger, 'max_coins', 'At most this many coins', { hint: '0 means no upper limit.' })));
    }
    if (fields.includes('every')) {
      out.push(number(trigger, 'every', trigger.kind === 'like' ? 'Every this many likes' : trigger.kind === 'viewers'
        ? 'When viewers reach' : 'At least this many messages', { min: 1 }));
    }
    if (fields.includes('factor')) out.push(number(trigger, 'factor', 'And this many times the usual rate', { min: 1, max: 100 }));
    if (fields.includes('command')) out.push(text(trigger, 'command', 'Command name (without the prefix)', { max: 30 }));
    if (fields.includes('goal')) out.push(choice(trigger, 'goal', 'Which goal', [['', 'Any goal'], ...goalList]));
    if (fields.includes('board')) out.push(choice(trigger, 'board', 'Which leaderboard', [['', 'Any leaderboard'], ...Object.entries(catalog.boards || {})]));
    if (fields.includes('game')) out.push(choice(trigger, 'game', 'Which game', [['', 'Any game'], ...Object.entries(catalog.games || {})]));
    return out;
  }

  function platformPicker(trigger) {
    const current = new Set(trigger.platforms || Object.keys(PLATFORM_NAMES));
    return h('div', { class: 'field' }, h('label', null, 'Platforms'), h('div', { class: 'row wrap' },
      Object.entries(PLATFORM_NAMES).map(([key, name]) => {
        const input = h('input', { type: 'checkbox', 'aria-label': name });
        input.checked = current.has(key);
        input.addEventListener('change', () => {
          if (input.checked) current.add(key); else current.delete(key);
          trigger.platforms = [...current];
        });
        return h('label', { class: 'tick' }, input, name);
      })));
  }
}

function secondsLabel(kind) {
  return { alert: 'Show for (seconds, 0 uses the overlay’s own)', scene: 'Switch back after (seconds, 0 stays)',
    source: 'Undo after (seconds, 0 keeps it)', clip: 'Wait before saving (seconds)', wait: 'Wait (seconds)' }[kind] || 'Seconds';
}

function resetTrigger(rule) {
  rule.trigger = { kind: rule.trigger.kind, role: rule.trigger.role || 'everyone', platforms: rule.trigger.platforms };
  if (triggerFields(rule.trigger.kind).includes('gifts')) rule.trigger.gifts = [];
}

function resetAction(action) {
  for (const key of Object.keys(action)) if (key !== 'kind') delete action[key];
  if (action.kind === 'source') action.mode = 'show';
  if (action.kind === 'minecraft') { action.mode = 'command'; action.repeat = 'once'; }
  if (action.kind === 'sound') action.volume = 100;
}

function placeholderHint(cat, kind) {
  const holders = (cat.placeholders || {})[kind] || [];
  if (!holders.length) return null;
  return h('div', { class: 'note' }, 'In any text you can use ', h('span', { class: 'mono' }, holders.map((p) => `{${p}}`).join(' ')),
    '. They are filled in when the rule runs.');
}

export async function deleteRule(state, id) {
  return saveSetting({ action_rules: (state.settings.action_rules || []).filter((r) => r.id !== id) });
}

/** A copy of a rule with a new id and "(copy)" after its name, as the PyQt Alerts page made it. */
export async function duplicateRule(state, id) {
  const rules = state.settings.action_rules || [];
  const rule = rules.find((r) => r.id === id);
  if (!rule) return false;
  const copy = structuredClone(rule);
  copy.id = newId();
  copy.name = `${rule.name || 'Rule'} (copy)`.slice(0, 80);
  return saveSetting({ action_rules: [...rules, copy] });
}

/** The rules as a file. The core reads it back with Import (the same format as the PyQt app). */
export async function exportRules(state) {
  const data = { ignite_rules: 1, rules: state.settings.action_rules || [] };
  return window.ignite.saveTextFile('my.ignite-rules.json', JSON.stringify(data, null, 2));
}

/** Adds the rules from a file. The core checks them, gives them new ids and never overwrites yours. */
export async function importRules() {
  const text = await window.ignite.openTextFile();
  if (text === null) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    toast("That file isn't an Ignite rules file.", 'error');
    return null;
  }
  return window.ignite.call('import_rules', { rules: parsed });
}

/** Adds the Auto-Clip or TT Interactive (Minecraft) rules, the ones the Alerts page offered. */
export async function addPresetRules(which) {
  return window.ignite.call('add_preset_rules', { which });
}

/** Goals: the bars on the Goals overlay. */
export function openGoalEditor(state, existing) {
  const goal = structuredClone(existing || { id: '', name: 'Likes goal', kind: 'likes', target: 1000, gift: '', label: '', when_done: 'stop', step: 0, keep: false });
  const cat = state.catalog || {};
  const error = h('div', { class: 'form-error' });
  const view = dialog(existing ? 'Edit goal' : 'New goal', (close) => [
    text(goal, 'name', 'Name', { max: 40 }),
    choice(goal, 'kind', 'Counts', Object.entries(cat.goal_kinds || {}), { onChange: () => view.redraw() }),
    goal.kind === 'gift' ? text(goal, 'gift', 'Which gift', { hint: 'The gift’s name, any capitalisation.' }) : null,
    number(goal, 'target', 'Target', { min: 1 }),
    text(goal, 'label', 'Text on the bar', { hint: 'Leave empty for Ignite’s own wording.', max: 60 }),
    choice(goal, 'when_done', 'When it is reached', [['stop', 'Stop there'], ['raise', 'Raise the target and keep going'], ['hide', 'Hide the bar']],
      { onChange: () => view.redraw() }),
    goal.when_done === 'raise' ? number(goal, 'step', 'Raise by', { hint: '0 raises it by the original target.' }) : null,
    check(goal, 'keep', 'Keep progress between streams'),
    error,
    footer(close, async () => {
      if (!goal.name.trim()) { error.textContent = 'Give the goal a name.'; return; }
      if (goal.kind === 'gift' && !String(goal.gift || '').trim()) { error.textContent = 'Say which gift counts.'; return; }
      const all = (state.settings.goals || []).slice();
      if (existing) {
        const at = all.findIndex((g) => g.id === existing.id);
        if (at >= 0) all[at] = goal; else all.push(goal);
      } else {
        goal.id = newId();
        all.push(goal);
      }
      if (await saveSetting({ goals: all })) close(); else error.textContent = 'Ignite could not save that goal.';
    }, existing ? 'Save goal' : 'Create goal'),
  ]);
}

export async function deleteGoal(state, id) {
  return saveSetting({ goals: (state.settings.goals || []).filter((g) => g.id !== id) });
}

