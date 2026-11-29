import { h, replace } from '../dom.js';

import { act, ask, button, card, dot, empty, field, platformName, saveSetting, select, statusKind, toast } from '../ui.js';
import { secretField } from './integrations.js';

const STEPS = ['Welcome', 'Your channels', 'Pick a look', 'OBS', 'Tune OBS', 'Go live'];

export default function setup(ctx) {
  const local = { step: 0, values: {}, tune: null, chosen: new Set(), upload: 'unknown', busy: false };
  const el = h('div', { class: 'setup stack' });

  const draw = () => {
    const s = ctx.store.state;
    replace(el,
      h('div', { class: 'steps', 'aria-label': `Step ${local.step + 1} of ${STEPS.length}` },
        STEPS.map((_, i) => h('i', { class: i <= local.step ? 'done' : '' }))),
      h('div', null, h('h1', null, STEPS[local.step]), h('p', { class: 'muted' }, `Step ${local.step + 1} of ${STEPS.length}`)),
      h('div', { class: 'stack' }, [welcome, channels, look, obs, tune, finish][local.step](s, ctx, local, draw)),
      h('div', { class: 'row between' },
        button({ label: 'Back', variant: 'ghost', disabled: local.step === 0, onClick: () => { local.step -= 1; draw(); } }),
        h('div', { class: 'row' },
          local.step < STEPS.length - 1
            ? [button({ label: 'Skip setup', variant: 'ghost', onClick: async () => { await saveSetting({ setup_done: true }); ctx.go('overview'); } }),
              button({ label: 'Continue', variant: 'primary', onClick: async () => { await save(local); local.step += 1; draw(); } })]
            : button({ label: 'Finish', variant: 'primary', onClick: async () => { if (await saveSetting({ setup_done: true })) ctx.go('overview'); } }))));
  };
  draw();
  return {
    el, watch: ['status', 'obs', 'ignite_account', 'secrets', 'streamlabs', 'settings', 'platforms', 'key'],
    update(s, changed) { if (changed.size && !el.contains(document.activeElement)) draw(); },
  };
}

async function save(local) {
  if (Object.keys(local.values).length) await saveSetting({ ...local.values });
  local.values = {};
}

function welcome(s, ctx) {
  const name = s.ignite_account && s.ignite_account.username;
  return [
    h('div', null, 'Ignite brings your chat, OBS and overlays into one place. This takes about two minutes, '
      + 'and you can come back to it any time from Help.'),
    card('Your Ignite account', h('div', { class: 'row between' },
      h('div', null, name ? `Signed in as ${name}.` : 'Optional. An account keeps your settings and gives you overlay links that work anywhere.'),
      name ? dot('ok') : button({ label: 'Sign in or create one', onClick: () => ctx.go('account') }))),
  ];
}

function channels(s, ctx, local) {
  const rows = [['tiktok', 'tiktok_username', 'Your TikTok username'], ['twitch', 'twitch_channel', 'Your Twitch channel'],
    ['youtube', 'youtube_channel', 'Your YouTube @handle or link']].map(([key, setting, hint]) => {
    const input = h('input', { class: 'input', value: s.settings[setting] || '', placeholder: hint, spellcheck: 'false', 'aria-label': platformName(key) });
    input.addEventListener('input', () => { local.values[setting] = input.value.trim(); });
    const connect = button({ label: 'Connect', small: true, onClick: async () => {
      const name = input.value.trim().replace(/^@/, key === 'youtube' ? '@' : '');
      if (!name) { toast(`Enter your ${platformName(key)} name first.`, 'error'); return; }
      await act(() => window.ignite.call('connect_platform', { platform: key, name }));
    } });
    return field(platformName(key), h('div', { class: 'row' }, input, connect));
  });
  return [h('div', { class: 'muted' }, 'Add the channels you stream on. You can leave any of them empty.'),
    h('div', { class: 'grid cols-3' }, rows)];
}

/** The overlay look for every overlay at once (the same as Overlays → Look). More themes are in Overlays. */
function look(s, ctx) {
  return [
    h('div', null, 'Pick how your overlays look. You can change it any time, and it applies to every overlay at once.'),
    card(null, h('div', { class: 'stack' },
      field('Overlay look', select(Object.entries(s.themes || {}), s.overlay_theme,
        (v) => act(() => window.ignite.command('set_overlay_theme', { theme: v })), 'Overlay look')),
      h('div', { class: 'row' }, button({ label: 'Browse themes', icon: 'themes', onClick: () => ctx.go('themes') })))),
  ];
}

function obs(s) {
  const st = s.status.obs || { state: 'offline', detail: '' };
  return [
    h('div', { class: 'muted' }, 'In OBS, open Tools › WebSocket Server Settings and turn the server on. If you set a password there, enter it here.'),
    card(null, h('div', { class: 'stack' },
      h('div', { class: 'row' }, dot(statusKind(st.state)), h('span', null, s.obs && s.obs.connected ? 'OBS is connected.' : st.detail || 'OBS is not connected yet.'),
        button({ label: 'Try again', small: true, icon: 'refresh', onClick: () => act(() => window.ignite.call('reconnect_obs')) })),
      secretField('obs_password', 'OBS password', s.secrets && s.secrets.obs_password))),
    card('Overlays in OBS', h('div', { class: 'stack' },
      h('div', { class: 'muted small' }, 'Add every Ignite overlay to your current scene as a browser source. Ignite never adds one that is already there.'),
      h('div', { class: 'row' }, button({ label: 'Add my overlays to OBS', variant: 'primary', off: s.obs && s.obs.connected ? '' : 'Connect OBS first',
        onClick: () => act(() => window.ignite.call('add_overlays', { pages: Object.keys(s.links || {}), scene: (s.obs && s.obs.scene) || '' }),
          { ok: 'Asked OBS to add your overlays.' }) })))),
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
    return [card(null, empty('OBS is not connected', 'Go back a step and connect OBS, or skip this one.'))];
  }
  return [
    h('div', { class: 'muted' }, 'Ignite can look at your computer and OBS and suggest settings for a smooth stream. It changes nothing until you choose to.'),
    card(null, h('div', { class: 'stack' },
      field('Your upload speed', select([['unknown', 'I don’t know'], ['slow', 'Slow (under 5 Mbps)'], ['ok', 'Normal (5 to 15 Mbps)'],
        ['fast', 'Fast (over 15 Mbps)']], local.upload, (v) => { local.upload = v; }, 'Upload speed')),
      h('div', { class: 'row' }, button({ label: t ? 'Look again' : 'Look at my setup', variant: 'primary', disabled: local.busy, onClick: check }),
        t && t.can_undo ? button({ label: 'Undo tuning', onClick: () => act(() => window.ignite.call('undo_tuning')) }) : null),
      local.busy ? h('div', { class: 'skeleton', style: { height: '120px' } }) : null,
      t ? tuneResult(t, local, draw) : null)),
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

function finish(s, ctx) {
  return [
    h('div', null, 'Almost there. For TikTok, Ignite can make a stream key for you through Streamlabs.'),
    card('Stream key', h('div', { class: 'stack' },
      h('div', { class: 'row' }, dot(s.streamlabs ? 'ok' : ''),
        h('span', null, s.streamlabs ? `Signed in to Streamlabs as ${s.streamlabs.username}.` : 'Not signed in to Streamlabs.')),
      h('div', { class: 'row wrap' },
        s.streamlabs ? null : button({ label: 'Sign in to Streamlabs', onClick: () => act(() => window.ignite.call('streamlabs_sign_in')) }),
        button({ label: 'Check Streamlabs Access', icon: 'external', onClick: () => act(() => window.ignite.openExternal('tiktok_access')) }),
        button({ label: 'Open Stream Control', icon: 'stream', onClick: async () => { await saveSetting({ setup_done: true }); ctx.go('stream'); } })),
      h('div', { class: 'muted small' }, 'Opening TikTok’s page does not grant access by itself. TikTok decides who may stream from a computer.'))),
    card('Test before you go live', h('div', { class: 'stack' },
      h('div', { class: 'muted small' }, 'Sample alerts and viewers appear on your overlays. Nothing here counts in reports or points.'),
      h('div', { class: 'row wrap' },
        button({ label: 'Send test alert', onClick: async () => {
          await act(() => window.ignite.command('simulate', { kind: 'gift', user: 'Test viewer', gift: 'Rose', count: 5, diamonds: 1 }));
          await act(() => window.ignite.command('simulate', { kind: 'follow', user: 'Another viewer' }));
        } }),
        button({ label: 'What viewers will see', onClick: () => act(() => window.ignite.call('test_points')) })))),
    card('Overlays', h('div', { class: 'row between' }, h('div', null, 'Add chat, alerts and music to your scene.'),
      button({ label: 'Get overlay links', icon: 'overlays', onClick: async () => { await saveSetting({ setup_done: true }); ctx.go('overlays'); } }))),
    card('One last look', h('div', { class: 'row between' }, h('div', null, 'Ignite can check everything over before you go live.'),
      button({ label: 'Run the check', icon: 'check', onClick: () => ctx.go('overview') }))),
  ];
}

