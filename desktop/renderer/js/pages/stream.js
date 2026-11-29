import { h } from '../dom.js';
import { accessText, act, badge, button, card, copyButton, dot, field, liveView, platformName, select, statusKind, toast } from '../ui.js';
import { confirm } from '../confirm.js';
import { checkedGoLive, openChecklist } from '../golive.js';

export default function stream(ctx) {
  const el = h('div', { class: 'page' });
  const local = { revealed: null, title: null, category: '' };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Stream Control'),
        h('p', null, 'Connect your channels and OBS, then go live.'))),
      goLive(s),
      h('div', { class: 'grid cols-2' }, obsCard(s), channelsCard(s)),
      keyCard(ctx, s, local, redraw),
    ];
  });
  return { el, watch: ['live', 'obs', 'status', 'platforms', 'settings', 'key', 'streamlabs', 'targets', 'busy', 'categories'], update: redraw };
}

/** "3 h" or "40 min", as the stream key's time left (the same words the PyQt app used). */
export function hoursLeft(expiresAt, now = Date.now() / 1000) {
  const remaining = Math.max(0, expiresAt - now);
  return remaining >= 3600 ? `${Math.round(remaining / 3600)} h` : `${Math.max(1, Math.floor(remaining / 60))} min`;
}

function goLive(s) {
  const obsUp = s.obs && s.obs.connected;
  const stop = async () => {
    const yes = await confirm('Stop streaming', "Stop OBS's output? Your viewers will see the stream end. The key stays valid, so you can go live again.", 'Stop');
    if (yes) await act(() => window.ignite.command('stop_stream'));
  };
  return h('div', { class: 'card row between' },
    h('div', { class: 'row' }, dot(s.live ? 'live' : '', s.live ? 'pulse' : ''), h('div', null,
      h('h2', null, s.live ? 'You are live' : 'Ready when you are'),
      h('div', { class: 'muted' }, obsUp ? (s.live ? 'OBS is streaming.' : 'OBS is connected and idle.') : 'Connect OBS to start streaming from here.'))),
    button({ label: s.live ? 'Stop streaming' : 'Start streaming', icon: s.live ? 'stop' : 'play', variant: s.live ? 'danger' : 'primary',
      off: obsUp ? '' : 'Connect OBS first', onClick: s.live ? stop : () => checkedGoLive() }),
    s.live ? null : button({ label: 'Check first', icon: 'check', small: true, onClick: openChecklist }));
}

function obsCard(s) {
  const obs = s.obs || {};
  const status = s.status.obs || { state: 'offline', detail: '' };
  const run = (name) => () => act(() => window.ignite.command(name));
  const scenes = (obs.scenes || []).map((name) => h('button', { class: `btn small ${name === obs.scene ? 'primary' : ''}`, type: 'button',
    onClick: () => act(() => window.ignite.command('switch_scene', { name })) }, name));
  const targets = obs.connected && s.targets && s.targets.length
    ? h('div', { class: 'row' },
      field('Send the stream key to', select(s.targets.map((t) => [t.id, t.label]), s.settings.stream_target, (v) => act(() => window.ignite.call('set_stream_target', { target_id: v })), 'Output')),
      button({ icon: 'refresh', label: '', title: "Reload OBS's outputs", small: true, variant: 'ghost', onClick: () => act(() => window.ignite.call('refresh_targets')) }))
    : null;
  return card('OBS', h('div', { class: 'stack' },
    h('div', { class: 'row' }, dot(statusKind(status.state)), h('span', null, obs.connected ? 'Connected' : status.detail || 'Not connected')),
    obs.connected ? h('div', { class: 'row wrap' }, scenes.length ? scenes : h('span', { class: 'muted' }, 'No scenes found.')) : null,
    obs.connected ? h('div', { class: 'row wrap' },
      button({ label: obs.recording ? 'Stop recording' : 'Record', icon: 'record', small: true, onClick: run('toggle_record') }),
      obs.recording ? button({ label: obs.record_paused ? 'Resume' : 'Pause', small: true, onClick: run('pause_record') }) : null,
      button({ label: obs.replay ? 'Stop the replay buffer' : 'Start the replay buffer', small: true, onClick: run('toggle_replay') }),
      button({ label: 'Save a clip', small: true, off: obs.replay ? '' : 'Turn on the replay buffer first', onClick: run('save_replay') }),
      button({ label: 'Virtual camera', small: true, onClick: run('toggle_virtualcam') }),
      button({ label: 'Screenshot', small: true, onClick: run('screenshot') })) : null,
    obs.connected && obs.vertical ? h('div', { class: 'row wrap' },
      h('span', { class: 'muted small' }, 'Vertical canvas'),
      button({ label: 'Record', small: true, onClick: run('toggle_vertical_record') }),
      button({ label: 'Backtrack', small: true, onClick: run('toggle_vertical_backtrack') }),
      button({ label: 'Save a vertical clip', small: true, onClick: run('save_vertical_clip') })) : null,
    targets,
    h('div', { class: 'row' }, button({ label: 'Reconnect', icon: 'refresh', small: true, onClick: () => act(() => window.ignite.call('reconnect_obs')) }),
      h('span', { class: 'muted small' }, 'Address and password are in API & Integrations.'))));
}

function channelsCard(s) {
  const rows = Object.entries(s.platforms || {}).map(([key, p]) => {
    const input = h('input', { class: 'input', value: p.channel, placeholder: key === 'youtube' ? '@handle or link' : 'username', spellcheck: 'false', 'aria-label': `${platformName(key)} channel` });
    const status = s.status[key] || { state: 'offline', detail: '' };
    return h('div', { class: 'stack' }, h('div', { class: 'row' }, dot(statusKind(status.state)), h('b', null, platformName(key)),
      p.live ? badge('Live', 'err') : null, h('span', { class: 'muted small ellipsis' }, status.detail)),
    h('div', { class: 'row' }, input, button({ label: p.connected ? 'Reconnect' : 'Connect', small: true, onClick: async () => {
      const name = input.value.trim().replace(/^@/, key === 'youtube' ? '@' : '');
      if (!name) { toast(`Enter your ${platformName(key)} name first.`, 'error'); return; }
      await act(() => window.ignite.call('connect_platform', { platform: key, name }));
    } }), p.connected ? button({ label: 'Disconnect', small: true, onClick: () => act(() => window.ignite.command('disconnect_chat', { platform: key })) }) : null));
  });
  return card('Channels', h('div', { class: 'stack' }, rows));
}

function keyCard(ctx, s, local, redraw) {
  const k = s.key || {};
  const streamlabs = s.streamlabs;
  const busy = (s.busy || []).includes('key');
  const title = h('input', { class: 'input', value: local.title ?? s.settings.stream_title, placeholder: 'Stream title', 'aria-label': 'Stream title', maxlength: '100' });
  title.addEventListener('input', () => { local.title = title.value; });
  const search = h('input', { class: 'input', placeholder: 'Search categories', 'aria-label': 'Category' });
  const categories = h('select', { class: 'select', 'aria-label': 'Category' }, h('option', { value: '' }, 'Other'),
    (s.categories || []).map((c) => h('option', { value: c.id }, c.name)));
  categories.value = local.category;
  categories.addEventListener('change', () => { local.category = categories.value; });
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => window.ignite.call('search_categories', { query: search.value }).catch(() => {}), 350); });
  const server = h('input', { class: 'input', placeholder: 'rtmp://…', 'aria-label': 'Stream URL' });
  const manual = h('input', { class: 'input', type: 'password', placeholder: 'Stream key', 'aria-label': 'Stream key', autocomplete: 'off' });
  const token = h('input', { class: 'input', type: 'password', placeholder: "If browser sign-in doesn't work", 'aria-label': 'Streamlabs token', autocomplete: 'off' });
  const reveal = h('span', { class: 'mono ellipsis' }, local.revealed ? local.revealed.key : k.present ? '••••••••••••••••' : 'No key yet');

  const endLive = async () => {
    const yes = await confirm('End LIVE', "End the TikTok LIVE and retire this key? You'll need a new key to go live again.", 'End LIVE');
    if (yes) await act(() => window.ignite.command('end_live'));
  };
  const relaunch = async () => {
    const category = categories.options[categories.selectedIndex];
    const yes = await confirm('Update while live (experimental)',
      `Restart the LIVE as “${title.value.trim()}” in ${category ? category.text : 'Other'}? Ignite gets a new key, stops your OBS output, ends this LIVE, and starts a new one with the new key. Viewers see the LIVE end and a new one begin, and some may not follow. TikTok chat reconnects by itself once the new LIVE is up.`,
      'Restart LIVE');
    if (yes) await act(() => window.ignite.command('relaunch_live', { title: title.value, category_id: categories.value }));
  };

  return card('Stream key', h('div', { class: 'stack' },
    streamlabs
      ? h('div', { class: 'row between' }, h('div', null, h('b', null, streamlabs.username), h('span', { class: 'muted' }, '  signed in to Streamlabs'),
        streamlabs.can_be_live ? null : h('div', { class: 'muted small' }, accessText(streamlabs.status, false))),
      button({ label: 'Sign out of Streamlabs', small: true, onClick: () => act(() => window.ignite.call('streamlabs_sign_out')) }))
      : h('div', { class: 'note' }, 'Ignite uses your Streamlabs sign-in only to create a TikTok stream key for you. It is separate from your Ignite account. ',
        button({ label: 'Sign in to Streamlabs', small: true, variant: 'primary', onClick: () => act(() => window.ignite.call('streamlabs_sign_in')) })),
    h('div', { class: 'grid cols-3' }, field('Title', title), field('Search a category', search), field('Category', categories)),
    h('div', { class: 'row wrap' },
      button({ label: k.present ? 'Create a new key' : 'Create a key', variant: 'primary', off: streamlabs ? '' : 'Sign in to Streamlabs first', disabled: busy, onClick: () => act(() =>
        window.ignite.call('get_stream_key', { title: title.value, category_id: categories.value, audience: '0', force_new: !!k.present })) }),
      button({ label: 'Put the key in OBS', off: !k.present ? 'Create a stream key first' : (s.obs && s.obs.connected ? '' : 'Connect OBS first'), onClick: () => act(() => window.ignite.command('send_key')) }),
      s.settings.experimental_relaunch ? button({ label: 'Update while live', small: true, off: s.live ? '' : 'Only while you are live', onClick: relaunch }) : null,
      button({ label: 'End the LIVE', variant: 'danger', off: k.present ? '' : 'There is no LIVE to end', onClick: endLive })),
    h('div', { class: 'row' }, reveal, k.present ? button({ label: local.revealed ? 'Hide' : 'Show', small: true, onClick: async () => {
      if (local.revealed) local.revealed = null;
      else { const r = await act(() => window.ignite.call('reveal_stream_key')); if (r) local.revealed = r; }
      redraw();
    } }) : null, k.present ? copyButton(() => local.revealed && local.revealed.key, 'Copy key') : null,
    k.present && k.expires_at ? h('span', { class: 'muted small' }, `Ready, expires in ${hoursLeft(k.expires_at)}`) : null),
    h('div', { class: 'divider' }),
    h('div', { class: 'muted small' }, 'Already have a key from somewhere else?'),
    h('div', { class: 'grid cols-2' }, server, manual),
    button({ label: 'Use this key', small: true, onClick: async () => {
      const ok = await act(() => window.ignite.call('use_manual_key', { server: server.value, key: manual.value }));
      if (ok) manual.value = '';
    } }),
    h('div', { class: 'divider' }),
    h('div', { class: 'muted small' }, 'Streamlabs token, if browser sign-in does not work'),
    h('div', { class: 'row' }, token, button({ label: 'Use token', small: true, onClick: async () => {
      if (!token.value.trim()) return;
      const ok = await act(() => window.ignite.call('use_streamlabs_token', { token: token.value }));
      if (ok) token.value = '';
    } })),
    h('div', { class: 'note' }, 'TikTok decides who may go live from a computer. ',
      button({ label: 'Check Streamlabs Access', small: true, icon: 'external', onClick: () => act(() => window.ignite.openExternal('tiktok_access')) }))));
}
