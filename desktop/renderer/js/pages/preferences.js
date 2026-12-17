import { h, replace } from '../dom.js';
import { label } from '../format.js';
import { dialog, footer, text as textField } from '../forms.js';
import { act, ask, button, card, empty, field, liveView, saveSetting, select, settingText, settingToggle, tabs, toast } from '../ui.js';
import { confirm } from '../confirm.js';

// Settings that have their own page or belong to this computer's windows: not listed in the generic lists.
const HIDDEN = /^(bg_|chat_popout|chat_text_size|window_|tab_|closed_|setup_done|custom_themes|theme_|overlay_|action_rules|goals$|points$|games$|presence$|discord_|tiktok_username|twitch_channel|youtube_channel|obs_url|stream_target|music_in_app|ui_theme|sidebar_collapsed|hosted_|texts$|command_names$|minecraft_url|tuning_|auto_update|blocked_|mod_|panic_|tts_|command_prefix|close_to_tray)/;
const MUSIC = /^(volume|request_role|skip_role|user_cooldown_s|max_|music_|refuse_|auto_ban|banned_video)/;
const GENERAL = /^(twitch_stats|experimental_relaunch|obs_)/;
const ROLE = [['everyone', 'Everyone'], ['followers', 'Followers'], ['mods', 'Moderators']];
const MODE = [['mask', 'Cover blocked words with ***'], ['hide', 'Leave the message out']];
const TITLES = {
  max_minutes: 'Longest song (minutes)', user_cooldown_s: 'Wait between requests (seconds)',
  max_queue: 'Longest the queue can get', max_per_user: 'Songs one viewer can have waiting',
  obs_screenshot_dir: 'Screenshot folder', refuse_unknown_length: 'Refuse songs with an unknown length',
  music_radio: 'Keep playing when the queue is empty', music_radio_start: 'Start autoplay from',
  banned_video_ids: 'Banned songs (YouTube video IDs)',
};
const TABS = [
  ['general', 'General'], ['commands', 'Commands'], ['messages', 'Messages'], ['music', 'Music & requests'],
  ['speech', 'Text to speech'], ['moderation', 'Moderation'], ['panic', 'Panic button'], ['points', 'Points'],
  ['profiles', 'Profiles'], ['advanced', 'Advanced'], ['about', 'About'],
];
const BASIC_TABS = ['general', 'commands', 'music', 'speech', 'moderation', 'about']; // The rest show with advanced settings.

/** Which tab a setting belongs to; anything unclaimed goes to Advanced. */
export function groupOf(key) {
  if (MUSIC.test(key)) return 'music';
  if (GENERAL.test(key)) return 'general';
  if (/^tts_/.test(key)) return 'speech';
  if (/^(mod_|blocked_)/.test(key)) return 'moderation';
  if (/^panic_/.test(key)) return 'panic';
  return 'advanced';
}

export function listed(settings, pattern = null) {
  return Object.keys(settings).filter((key) => !HIDDEN.test(key) && isSimple(settings[key]) && (!pattern || pattern.test(key)));
}

function isSimple(value) {
  return typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string'
    || (Array.isArray(value) && value.every((v) => typeof v === 'string'));
}

export default function preferences(ctx) {
  const shownTabs = ctx.advanced ? TABS : TABS.filter(([key]) => BASIC_TABS.includes(key));
  const local = { tab: 'general', query: '', focus: sessionStorage.getItem('focusSetting') };
  if (local.focus) {
    sessionStorage.removeItem('focusSetting');
    local.query = label(local.focus);
  }
  // The search box and tabs stay put; only the part below them is redrawn, so typing is never interrupted.
  const search = h('input', { class: 'input', placeholder: 'Search settings', value: local.query, style: { maxWidth: '280px' }, 'aria-label': 'Search settings' });
  const tabBar = h('div');
  const body = h('div');
  const drawTabs = () => { tabBar.hidden = !!local.query.trim(); };
  tabBar.append(tabs(shownTabs, local.tab, (t) => { local.tab = t; redraw(); }));

  const redraw = liveView(body, () => {
    const s = ctx.store.state;
    const q = local.query.trim().toLowerCase();
    if (q) return searchResults(s, q, local);
    const section = {
      general: () => general(s),
      commands: () => commands(s),
      messages: () => messages(s),
      music: () => generic(s, MUSIC, local),
      speech: () => speech(s),
      moderation: () => moderation(s),
      panic: () => panic(s),
      points: () => points(s),
      profiles: () => profilesSection(),
      advanced: () => advanced(s, local),
      about: () => aboutSection(ctx, s),
    }[local.tab];
    return section ? section() : null;
  });
  search.addEventListener('input', () => { local.query = search.value; drawTabs(); redraw(); });

  const el = h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Preferences'), h('p', null, 'Changes save as soon as you make them.')), search),
    tabBar, body);
  drawTabs();
  return {
    el, watch: ['settings', 'sounds', 'catalog'],
    update() {
      redraw();
      if (local.focus) { const t = el.querySelector('[data-focus="true"]'); if (t) t.scrollIntoView({ block: 'center' }); local.focus = null; }
    },
  };
}

function searchResults(s, q, local) {
  const keys = listed(s.settings).filter((k) => (TITLES[k] || label(k)).toLowerCase().includes(q));
  return card(null, keys.length ? h('div', { class: 'list' }, keys.map((k) => row(s.settings, k, local.focus === k)))
    : empty('Nothing matches', 'Try a different word, or look under the tabs.'));
}

function generic(s, pattern, local) {
  const keys = listed(s.settings, pattern);
  return card(null, keys.length ? h('div', { class: 'list' }, keys.map((k) => row(s.settings, k, local.focus === k)))
    : empty('Nothing here'));
}

function advanced(s, local) {
  const keys = listed(s.settings).filter((k) => groupOf(k) === 'advanced');
  return [h('div', { class: 'note' }, 'Advanced settings are for people who know what they are changing.'),
    card(null, keys.length ? h('div', { class: 'list' }, keys.map((k) => row(s.settings, k, local.focus === k))) : empty('Nothing here'))];
}

function general(s) {
  return [
    card('Ignite', h('div', { class: 'list' },
      settingToggle(s, 'close_to_tray', 'Keep running in the tray when the window is closed'),
      settingToggle(s, 'auto_update', 'Check for updates and install them when Ignite closes'),
      settingToggle(s, 'twitch_stats', 'Show Twitch viewer and follower counts',
        'These come from a public service (decapi.me), which is sent your channel name.'))),
    card('OBS', h('div', { class: 'list' },
      settingToggle(s, 'obs_record_while_live', 'Start recording when the stream starts'),
      settingToggle(s, 'obs_replay_while_live', 'Keep the replay buffer on while live'),
      settingToggle(s, 'obs_chat_clip', 'Moderators can save a clip with !clip'),
      settingToggle(s, 'obs_chat_scene', 'Moderators can switch scenes with !scene'),
      h('div', { class: 'list-row' }, h('div', { style: { flex: 1 } }, settingText(s, 'obs_live_scene', 'Switch to this scene when the stream starts'))),
      h('div', { class: 'list-row' }, h('div', { style: { flex: 1 } }, settingText(s, 'obs_screenshot_dir', 'Screenshot folder', { hint: 'Empty: your Pictures folder.' }))))),
    card('Experimental', h('div', { class: 'list' },
      settingToggle(s, 'experimental_relaunch', 'Change the title or category while live',
        'Ignite restarts the LIVE with a new key. It can drop your stream for a moment.'))),
  ];
}

function commands(s) {
  const defaults = (s.catalog && s.catalog.commands) || {};
  const names = s.settings.command_names || {};
  const prefix = s.settings.command_prefix || '!';
  return [
    card('Prefix', settingText(s, 'command_prefix', 'Commands start with',
      { hint: 'Usually ! — then viewers type !sr to request a song.' })),
    card('Names', h('div', { class: 'stack' },
      h('div', { class: 'muted' }, 'Rename any command, or give it more than one name by separating them with commas.'),
      h('div', { class: 'list' }, Object.entries(defaults).map(([kind, fallback]) => {
        const input = h('input', { class: 'input', placeholder: fallback, 'aria-label': label(kind), maxlength: '80' });
        input.value = names[kind] || '';
        let saved = input.value;
        const shown = h('div', { class: 'muted small mono' }, preview(input.value || fallback, prefix));
        input.addEventListener('change', async () => {
          if (input.value === saved) return;
          if (await saveSetting({ command_names: { ...names, [kind]: input.value.trim() } })) {
            saved = input.value;
            shown.textContent = preview(input.value || fallback, prefix);
          } else {
            input.value = saved;
          }
        });
        return h('div', { class: 'list-row' }, h('div', { style: { flex: 1 } }, h('div', null, label(kind)), shown),
          h('div', { style: { width: '260px' } }, input));
      })))),
  ];
}

function preview(names, prefix) {
  return names.split(',').map((n) => prefix + n.trim()).filter((n) => n.length > prefix.length).join('   ');
}

function messages(s) {
  const all = (s.catalog && s.catalog.texts) || [];
  const overrides = s.settings.texts || {};
  const groups = [...new Set(all.map((t) => t.group))];
  const save = (template, value) => {
    const next = { ...overrides };
    if (value.trim() && value.trim() !== template.default) next[template.key] = value.trim();
    else delete next[template.key];
    return saveSetting({ texts: next });
  };
  return [
    h('div', { class: 'note' }, 'What Ignite says in chat and on the overlays. Leave one empty to use Ignite’s own wording.'),
    ...groups.map((group) => card(group, h('div', { class: 'list' }, all.filter((t) => t.group === group).map((t) => {
      const input = h('input', { class: 'input', placeholder: t.default, 'aria-label': t.label, maxlength: '300' });
      input.value = overrides[t.key] || '';
      let saved = input.value;
      input.addEventListener('change', async () => {
        if (input.value === saved) return;
        if (await save(t, input.value)) saved = input.value; else input.value = saved;
      });
      return h('div', { class: 'stack', style: { gap: '4px', padding: '10px 0' } },
        h('div', { class: 'row between' }, h('div', null, t.label),
          t.placeholders.length ? h('div', { class: 'muted small mono' }, t.placeholders.map((p) => `{${p}}`).join(' ')) : null),
        input);
    })))),
  ];
}

function speech(s) {
  // TikTok's own voices need a browser cookie, so they are not offered here; an old choice falls back to Edge.
  const provider = s.settings.tts_provider === 'system' ? 'system' : 'edge';
  const providers = Object.entries((s.catalog && s.catalog.tts_providers) || {}).filter(([key]) => key !== 'tiktok');
  const voiceKey = provider === 'edge' ? 'tts_edge_voice' : 'tts_voice';
  const picker = h('div', { class: 'field' }, h('label', null, 'Voice'), h('div', { class: 'skeleton', style: { height: '30px' } }));
  loadVoices(provider, s, voiceKey, picker);
  return [
    card('Reading chat aloud', h('div', { class: 'list' },
      settingToggle(s, 'tts_enabled', 'Read messages aloud'),
      settingToggle(s, 'tts_comments', 'Comments'),
      settingToggle(s, 'tts_gifts', 'Gifts'),
      settingToggle(s, 'tts_follows', 'New followers'),
      settingToggle(s, 'tts_skip_commands', 'Skip chat commands'),
      settingToggle(s, 'tts_skip_links', 'Skip links'))),
    card('Voice', h('div', { class: 'stack' },
      field('Where the voice comes from', select(providers, provider, (v) => saveSetting({ tts_provider: v }), 'Voice provider')),
      picker,
      h('div', { class: 'grid cols-3' },
        settingText(s, 'tts_rate', 'Speed (-100 to 100)', { type: 'number' }),
        settingText(s, 'tts_pitch', 'Pitch (-100 to 100)', { type: 'number' }),
        settingText(s, 'tts_volume', 'Volume (0 to 100)', { type: 'number' })),
      h('div', { class: 'row' },
        button({ label: 'Try the voice', variant: 'primary', onClick: () => act(() => window.ignite.call('test_tts', { text: 'This is how Ignite will read your chat.' })) }),
        button({ label: 'Stop', onClick: () => act(() => window.ignite.call('skip_tts')) })),
      null)),
    card('Limits', h('div', { class: 'stack' },
      h('div', { class: 'grid cols-2' },
        field('Who gets read out', select(ROLE, s.settings.tts_role, (v) => saveSetting({ tts_role: v }), 'Who gets read out')),
        settingText(s, 'tts_command', 'Only read messages starting with',
          { hint: 'For example tts, so only !tts messages are read. Empty reads every comment.' })),
      h('div', { class: 'grid cols-3' },
        settingText(s, 'tts_max_chars', 'Longest message', { type: 'number' }),
        settingText(s, 'tts_user_cooldown_s', 'Wait per viewer (seconds)', { type: 'number' }),
        settingText(s, 'tts_max_queue', 'Most waiting at once', { type: 'number' })))),
  ];
}

async function loadVoices(provider, s, voiceKey, host) {
  const result = await ask('voices', { provider, engine: s.settings.tts_engine || '' }, 'The voices could not be loaded.');
  const voices = result && result.ok ? result.data : [];
  if (!host.isConnected) return;
  if (!voices.length) {
    replace(host, h('label', null, 'Voice'), h('div', { class: 'muted small' },
      provider === 'edge' ? 'Ignite could not reach the online voices. Check your connection.' : 'No voices were found on this computer.'));
    return;
  }
  const options = voices.map((v) => [v.id, v.group ? `${v.name} · ${v.group}` : v.name]);
  replace(host, h('label', null, 'Voice'), select(options, s.settings[voiceKey], (id) => saveSetting({ [voiceKey]: id }), 'Voice'));
}

function moderation(s) {
  return [
    card('Blocked words', h('div', { class: 'stack' },
      h('div', { class: 'muted' }, 'One per line. Ignite hides them in chat and never reads, shows or forwards them.'),
      listBox(s, 'blocked_words', 'Blocked words'),
      field('In the chat panel', select(MODE, s.settings.mod_chat_mode, (v) => saveSetting({ mod_chat_mode: v }), 'Blocked words in chat')))),
    card('Where the filter applies', h('div', { class: 'list' },
      settingToggle(s, 'mod_hide_links', 'Hide links'),
      settingToggle(s, 'mod_filter_tts', 'Text to speech'),
      settingToggle(s, 'mod_filter_overlay', 'Overlays'),
      settingToggle(s, 'mod_filter_songs', 'Song requests'),
      settingToggle(s, 'mod_filter_rules', 'Alert rules'))),
    card('Blocked viewers', h('div', { class: 'stack' },
      h('div', { class: 'muted' }, 'One per line, as a name or platform:id. Ignite ignores them everywhere. You can also block someone from the Viewers page.'),
      listBox(s, 'blocked_users', 'Blocked viewers'))),
  ];
}

function panic(s) {
  return [
    h('div', { class: 'note' }, 'The Panic button at the top of the window. Resume puts back only what panic changed.'),
    card('What panic does', h('div', { class: 'list' },
      settingToggle(s, 'panic_tts', 'Mute text to speech'),
      settingToggle(s, 'panic_alerts', 'Clear and stop alerts'),
      settingToggle(s, 'panic_music', 'Pause the music'),
      settingToggle(s, 'panic_rules', 'Pause every rule and stop the game'),
      settingToggle(s, 'panic_chat_command', 'Moderators can type !panic'),
      h('div', { class: 'list-row' }, h('div', { style: { flex: 1 } },
        settingText(s, 'panic_scene', 'Switch to this OBS scene', { hint: 'Empty: stay on the scene you are on.' }))))),
    card('Mute these OBS inputs', h('div', { class: 'stack' },
      h('div', { class: 'muted' }, 'One per line, named exactly as in OBS. For example your microphone.'),
      listBox(s, 'panic_mute_inputs', 'Inputs to mute'))),
  ];
}

function points(s) {
  const p = s.settings.points || {};
  const set = (change) => saveSetting({ points: { ...p, ...change } });
  const num = (key, title, hint) => {
    const el = h('input', { class: 'input', type: 'number', min: '0', 'aria-label': title });
    el.value = String(p[key] ?? 0);
    el.addEventListener('change', () => set({ [key]: Math.max(0, Number(el.value) || 0) }));
    return field(title, el, hint);
  };
  const name = h('input', { class: 'input', maxlength: '30', 'aria-label': 'What points are called' });
  name.value = p.currency || 'points';
  name.addEventListener('change', () => set({ currency: name.value.trim() || 'points' }));
  const on = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Loyalty points' });
  on.checked = !!p.enabled;
  on.addEventListener('change', () => set({ enabled: on.checked }));
  return [
    card('Loyalty points', h('div', { class: 'stack' },
      h('div', { class: 'list-row' }, h('div', { style: { flex: 1 } }, h('div', null, 'Give viewers points'),
        h('div', { class: 'muted small' }, 'They earn points for watching and taking part, and can spend them on requests and sounds.')),
      h('label', { class: 'switch' }, on, h('i'))),
      field('What they are called', name))),
    card('Earning', h('div', { class: 'grid cols-3' },
      num('active', 'Per minute watching'), num('chat', 'Per message'), num('per_coin', 'Per coin of a gift'),
      num('follow', 'For following'), num('share', 'For sharing'))),
    card('Spending', h('div', { class: 'grid cols-2' },
      num('cost_request', 'A song request', '0 means free.'), num('cost_bump', 'Jumping the queue'),
      num('cost_say', 'Having Ignite say something'), num('cost_sound', 'Playing a sound'))),
  ];
}

/** Version, what Ignite is, the folders it keeps its files in, and the places to get help. The same as the PyQt About. */
function aboutSection(ctx, s) {
  const folders = s.folders || {};
  const version = h('h2', null, 'Ignite');
  window.ignite.info().then((info) => { version.textContent = `Ignite ${info.version}`; }).catch(() => {});
  return card(null, h('div', { class: 'stack' }, version,
    h('p', { class: 'muted' }, 'Stream keys, OBS control, TikTok, Twitch and YouTube chat, song requests, and text to speech in one app.'),
    h('div', { class: 'row wrap' },
      button({ label: 'Setup guide', onClick: () => ctx.go('setup') }),
      button({ label: 'Check for updates', onClick: () => act(() => window.ignite.update('check')) }),
      button({ label: 'Open log folder', onClick: () => act(() => window.ignite.openLogs()) }),
      button({ label: 'Open Ignite folder', icon: 'external', onClick: () => act(() => window.ignite.call('open_folder', { which: 'ignite' })) })),
    h('div', { class: 'muted small mono ellipsis' }, `Settings: ${folders.settings || ''}`),
    h('div', { class: 'muted small mono ellipsis' }, `Log: ${folders.logs ? `${folders.logs}/ignite.log` : ''}`)));
}

function profilesSection() {
  const host = h('div');
  const reload = async () => {
    const result = await ask('profiles', {}, 'The profiles could not be loaded.');
    const items = result && result.ok ? result.data : [];
    if (!host.isConnected) return;
    replace(host, items.length ? h('div', { class: 'list' }, items.map((p) => h('div', { class: 'list-row' },
      h('div', { style: { flex: 1 } }, p.name, h('div', { class: 'muted small' }, p.file)),
      button({ label: 'Load', small: true, onClick: () => openLoad(p.name, reload) }),
      button({ label: 'Where is it?', small: true, variant: 'ghost', onClick: () => act(() => window.ignite.call('export_profile', { name: p.name })) }),
      button({ icon: 'trash', label: '', title: `Delete ${p.name}`, small: true, variant: 'ghost', onClick: async () => {
        if (await confirm(`Delete the profile “${p.name}”?`, 'The file is removed from your Ignite folder.')) {
          await act(() => window.ignite.call('delete_profile', { name: p.name }));
          reload();
        }
      } })))) : empty('No saved profiles', 'A profile keeps your rules, goals, messages, overlays and sounds in one file.'));
  };
  reload();
  return card('Profiles', h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'Save everything you have set up, so you can move it to another computer or go back to it later.'),
    host,
    h('div', { class: 'row' }, button({ label: 'Save what I have now', icon: 'download', variant: 'primary', onClick: () => openSave(reload) }))));
}

function openSave(reload) {
  const draft = { name: '' };
  return dialog('Save a profile', (close) => [
    textField(draft, 'name', 'Name', { placeholder: 'My setup', max: 60 }),
    h('div', { class: 'muted small' }, 'It is written to your Ignite folder with your rules, goals, messages, overlay look and the sounds they use.'),
    footer(close, async () => {
      if (!draft.name.trim()) { toast('Give the profile a name.', 'error'); return; }
      if (await act(() => window.ignite.call('save_profile', { name: draft.name }))) { close(); reload(); }
    }),
  ]);
}

function openLoad(name, reload) {
  const draft = { add_rules: false, overwrite_sounds: false };
  return dialog(`Load ${name}`, (close) => [
    h('p', { class: 'muted' }, 'This replaces your rules, goals, messages and overlay look with the ones in the profile.'),
    tick(draft, 'add_rules', 'Keep my current rules as well', 'Off: the profile’s rules replace mine.'),
    tick(draft, 'overwrite_sounds', 'Replace sounds that have the same name'),
    footer(close, async () => {
      if (await act(() => window.ignite.call('import_profile', { name, ...draft }))) { close(); reload(); }
    }, 'Load profile'),
  ]);
}

function tick(draft, key, title, hint) {
  const el = h('input', { type: 'checkbox', 'aria-label': title });
  el.addEventListener('change', () => { draft[key] = el.checked; });
  return h('label', { class: 'tick stack-tick' }, el, h('span', null, h('div', null, title), hint ? h('div', { class: 'muted small' }, hint) : null));
}

function listBox(s, key, title) {
  const el = h('textarea', { class: 'input', rows: '5', spellcheck: 'false', 'aria-label': title });
  el.value = (s.settings[key] || []).join('\n');
  el.addEventListener('change', () => saveSetting({ [key]: el.value.split('\n').map((v) => v.trim()).filter(Boolean) }));
  return el;
}

function row(settings, key, focused) {
  const title = TITLES[key] || label(key);
  const value = settings[key];
  let control;
  if (typeof value === 'boolean') return withMark(settingToggle({ settings }, key, title), focused);
  if (key.endsWith('_role')) control = select(ROLE, value, (v) => saveSetting({ [key]: v }), title);
  else if (Array.isArray(value)) {
    const area = h('textarea', { class: 'input', rows: '3', 'aria-label': title, spellcheck: 'false' });
    area.value = value.join('\n');
    area.addEventListener('change', () => saveSetting({ [key]: area.value.split('\n').map((v) => v.trim()).filter(Boolean) }));
    control = area;
  } else {
    return withMark(h('div', { class: 'list-row' }, h('div', { style: { flex: 1 } },
      settingText({ settings }, key, title, { type: typeof value === 'number' ? 'number' : 'text' }))), focused);
  }
  return withMark(h('div', { class: 'list-row' }, h('div', { style: { flex: 1 } }, field(title, control))), focused);
}

function withMark(node, focused) {
  if (focused) node.dataset.focus = 'true';
  return node;
}
