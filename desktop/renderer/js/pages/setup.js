import { h, replace } from '../dom.js';

import { act, ask, button, card, dot, empty, field, platformName, saveSetting, select, statusKind, toast } from '../ui.js';
import { checkedGoLive } from '../golive.js';
import { secretField } from './integrations.js';

// Three steps. Everything else (the overlay look, your Ignite account) waits until you want it.
const STEPS = ['Your channels', 'OBS', 'Done'];

export default function setup(ctx) {
  const local = { step: 0, values: {}, tune: null, chosen: new Set(), upload: 'unknown', busy: false, obsDone: false };
  const el = h('div', { class: 'setup stack' });

  const draw = () => {
    const s = ctx.store.state;
    replace(el,
      h('div', { class: 'steps', 'aria-label': `Step ${local.step + 1} of ${STEPS.length}` },
        STEPS.map((_, i) => h('i', { class: i <= local.step ? 'done' : '' }))),
      h('div', null, h('h1', null, STEPS[local.step]), h('p', { class: 'muted' }, `Step ${local.step + 1} of ${STEPS.length}`)),
      h('div', { class: 'stack' }, [channels, obs, finish][local.step](s, ctx, local, draw)),
      h('div', { class: 'row between' },
        button({ label: 'Back', variant: 'ghost', disabled: local.step === 0, onClick: () => { local.step -= 1; draw(); } }),
        h('div', { class: 'row' },
          local.step < STEPS.length - 1
            ? [button({ label: 'Skip setup', variant: 'ghost', onClick: async () => { await saveSetting({ setup_done: true }); ctx.go('home'); } }),
              button({ label: 'Continue', variant: 'primary', onClick: async () => { await save(local); local.step += 1; draw(); } })]
            : button({ label: 'Finish', variant: 'primary', onClick: async () => { if (await saveSetting({ setup_done: true })) ctx.go('home'); } }))));
  };
  draw();
  return {
    el, watch: ['status', 'obs', 'secrets', 'streamlabs', 'settings', 'platforms', 'key', 'links'],
    update(s, changed) { if (changed.size && !el.contains(document.activeElement)) draw(); },
  };
}

async function save(local) {
  if (Object.keys(local.values).length) await saveSetting({ ...local.values });
  local.values = {};
}

function channels(s, ctx, local) {
  const rows = [['tiktok', 'tiktok_username', 'Your TikTok username'], ['twitch', 'twitch_channel', 'Your Twitch channel'],
    ['youtube', 'youtube_channel', 'Your YouTube @handle or link']].map(([key, setting, hint]) => {
    const input = h('input', { class: 'input', value: s.settings[setting] || '', placeholder: hint, spellcheck: 'false', 'aria-label': platformName(key) });
    input.addEventListener('input', () => { local.values[setting] = input.value.trim(); });
    return field(platformName(key), input);
  });
  return [h('div', null, 'Where do you stream? Type your name for each one you use. Leave the others empty.'),
    h('div', { class: 'grid cols-3' }, rows)];
}

/** One button: Ignite adds the overlays to your scene and tunes OBS with safe settings for this computer. */
async function setUpObs(s, local, draw) {
  local.busy = true;
  draw();
  try {
    await act(() => window.ignite.call('add_overlays', { pages: Object.keys(s.links || {}), scene: (s.obs && s.obs.scene) || '' }));
    const result = await ask('tuning', { upload: 'unknown' }, 'Ignite could not read your OBS settings.');
    const rows = result && result.ok ? result.data.rows : [];
    const keys = rows.filter((r) => r.settable && r.current !== r.recommended).map((r) => r.key);
    if (keys.length) {
      const done = await act(() => window.ignite.call('apply_tuning', { keys }));
      if (done && (done.problems || []).length) toast(`OBS kept its own value for: ${done.problems.join(', ')}.`, 'error', 9000);
    }
    local.obsDone = true;
  } finally {
    local.busy = false;
    draw();
  }
}

function obs(s, ctx, local, draw) {
  const st = s.status.obs || { state: 'offline', detail: '' };
  const connected = !!(s.obs && s.obs.connected);
  return [
    h('div', null, 'Open OBS. In OBS, open Tools › WebSocket Server Settings and turn the server on.'),
    card(null, h('div', { class: 'stack' },
      h('div', { class: 'row' }, dot(statusKind(st.state)), h('span', null, connected ? 'OBS is connected.' : st.detail || 'OBS is not connected yet.'),
        connected ? null : button({ label: 'Try again', small: true, icon: 'refresh', onClick: () => act(() => window.ignite.call('reconnect_obs')) })),
      connected ? null : secretField('obs_password', 'OBS password, if you set one', s.secrets && s.secrets.obs_password),
      connected ? h('div', { class: 'row' },
        button({ label: local.obsDone ? 'Done. Set it up again' : 'Set up OBS for me', variant: 'primary', disabled: local.busy, onClick: () => setUpObs(s, local, draw) }),
        local.obsDone ? button({ label: 'Undo the settings', small: true, onClick: () => act(() => window.ignite.call('undo_tuning')) }) : null,
        h('span', { class: 'muted small' }, 'Adds your overlays to the scene and picks smooth stream settings for this computer.')) : null)),
    ctx.advanced && connected ? card('Choose the settings yourself', h('div', { class: 'stack' }, tune(s, ctx, local, draw))) : null,
  ];
}

/** Ignite looks at this computer and at OBS, then suggests settings. Nothing changes until you say so. */
function tune(s, ctx, local, draw) {
  const connected = !!(s.obs && s.obs.connected);
  const t = local.tune;
  const check = async () => {
    local.busy = true;
    draw();
    const result = await ask('tuning', { upload: local.upload }, 'Ignite could not read your OBS settings.');
    local.busy = false;
    local.tune = result && result.ok ? result.data : null;
    local.chosen = new Set((local.tune ? local.tune.rows : []).filter((r) => r.settable && r.current !== r.recommended).map((r) => r.key));
    draw();
  };
  if (!connected) {
    return [empty('OBS is not connected', 'Connect OBS above first.')];
  }
  return [
    h('div', { class: 'muted' }, 'Ignite looks at your computer and OBS and suggests settings. It changes only the ones you tick.'),
    h('div', { class: 'stack' },
      field('Your upload speed', select([['unknown', 'I don’t know'], ['slow', 'Slow (under 5 Mbps)'], ['ok', 'Normal (5 to 15 Mbps)'],
        ['fast', 'Fast (over 15 Mbps)']], local.upload, (v) => { local.upload = v; }, 'Upload speed')),
      h('div', { class: 'row' }, button({ label: t ? 'Look again' : 'Look at my setup', variant: 'primary', disabled: local.busy, onClick: check }),
        t && t.can_undo ? button({ label: 'Undo tuning', onClick: () => act(() => window.ignite.call('undo_tuning')) }) : null),
      local.busy ? h('div', { class: 'skeleton', style: { height: '120px' } }) : null,
      t ? tuneResult(t, local, draw) : null),
  ];
}

function tuneResult(t, local, draw) {
  const hw = t.hardware;
  const changes = t.rows.filter((r) => r.current !== r.recommended);
  return h('div', { class: 'stack' },
    h('div', { class: 'muted small' }, hw.detected
      ? `This computer: ${hw.threads} threads, ${Math.round(hw.ram_gb)} GB memory${hw.gpus.length ? `, ${hw.gpus[0]}` : ''}.`
      : 'Ignite could not read this computer’s details, so these are safe general settings.'),
    changes.length ? h('div', { class: 'list' }, changes.map((r) => {
      const input = h('input', { type: 'checkbox', 'aria-label': r.label, disabled: !r.settable });
      input.checked = local.chosen.has(r.key);
      input.addEventListener('change', () => { if (input.checked) local.chosen.add(r.key); else local.chosen.delete(r.key); });
      return h('label', { class: 'list-row', style: { cursor: r.settable ? 'pointer' : 'default' } }, input,
        h('div', { style: { flex: 1 } }, h('div', null, r.label),
          h('div', { class: 'muted small' }, `Now ${r.current} → ${r.recommended}${r.settable ? '' : ' (change this one in OBS yourself)'}`)));
    })) : h('div', { class: 'note' }, 'Your OBS settings already look right. Nothing to change.'),
    (t.notes || []).length ? h('div', { class: 'note' }, t.notes.join(' ')) : null,
    t.by_hand ? h('div', { class: 'note warn' }, t.by_hand) : null,
    changes.some((r) => r.settable) ? button({ label: 'Apply the ticked settings', variant: 'primary', onClick: async () => {
      const done = await act(() => window.ignite.call('apply_tuning', { keys: [...local.chosen] }));
      if (done && (done.problems || []).length) toast(`OBS kept its own value for: ${done.problems.join(', ')}.`, 'error', 9000);
      local.tune = null;
      draw();
    } }) : null);
}

function finish(s) {
  const obsUp = !!(s.obs && s.obs.connected);
  return [
    h('div', null, 'You are ready. For TikTok, sign in to Streamlabs once so Ignite can make your stream key.'),
    card(null, h('div', { class: 'stack' },
      h('div', { class: 'row' }, dot(s.streamlabs ? 'ok' : ''),
        h('span', null, s.streamlabs ? `Signed in to Streamlabs as ${s.streamlabs.username}.` : 'Not signed in to Streamlabs.'),
        s.streamlabs ? null : button({ label: 'Sign in to Streamlabs', small: true, onClick: () => act(() => window.ignite.call('streamlabs_sign_in')) })),
      h('div', { class: 'row' }, button({ label: 'Go Live', icon: 'broadcast', variant: 'primary', off: obsUp ? '' : 'Connect OBS first', onClick: () => checkedGoLive() }),
        h('span', { class: 'muted small' }, 'Or press Finish and go live from Home whenever you like.')))),
  ];
}
