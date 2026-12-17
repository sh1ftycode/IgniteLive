import { h } from '../dom.js';
import { accessText, act, ask, badge, button, card, copyButton, dot, field, liveView, saveSetting, select, settingText, settingToggle, statusKind, toast } from '../ui.js';
import { confirm } from '../confirm.js';
import { mask } from './overlays.js';

export default function integrations(ctx) {
  const el = h('div', { class: 'page' });
  const local = { page: 'nowplaying', api: null, revealed: null, tiktokBrowser: false };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Connections'),
        h('p', null, 'Everything Ignite connects to, in one place.'))),
      h('div', { class: 'grid cols-2' }, obs(s), tiktok(s, local, redraw)),
      // Rich Presence, Minecraft and the local API are for few people: they show with advanced settings.
      h('div', { class: 'grid cols-2' }, discord(s), ctx.advanced ? presence(s) : null),
      ctx.advanced ? h('div', { class: 'grid cols-2' }, minecraft(s)) : null,
      h('div', { class: 'page-head' }, h('div', null, h('h2', null, ctx.advanced ? 'Widgets and API' : 'Overlay links'))),
      h('div', { class: 'grid cols-2' }, hostedCard(s, local, redraw), ctx.advanced ? localCard(s, local, redraw) : null),
    ];
  });
  window.ignite.tiktokBrowser('status').then((signedIn) => { local.tiktokBrowser = signedIn === true; redraw(); }, () => {});
  // The addresses carry keys, so they are asked for once here rather than kept in the state.
  if (ctx.advanced) {
    ask('api_addresses', {}, 'The API addresses could not be loaded.').then((result) => {
      if (result && result.data) { local.api = result.data; redraw(); }
    });
  }
  return { el, watch: ['status', 'settings', 'secrets', 'streamlabs', 'obs', 'presence', 'links', 'ignite_account', 'tiktok_account'], update: redraw };
}

/** The overlay links from your Ignite account (they work from any PC) and what goes with them. */
function hostedCard(s, local, redraw) {
  const on = !!(s.settings.hosted_widgets && s.settings.hosted_base);
  const signedIn = !!s.ignite_account;
  const links = s.links || {};
  const link = on && links[local.page] ? links[local.page].url : '';
  const state = on ? 'Active: these links work from any PC.'
    : signedIn ? 'Getting your links…' : 'Sign in to your Ignite account to get your overlay links.';
  return card('Overlay links', h('div', { class: 'stack' },
    h('div', { class: 'row between wrap' }, h('span', null, state),
      signedIn ? null : button({ label: 'Sign in', variant: 'primary', small: true, onClick: () => act(() => window.ignite.call('account_browser_sign_in')) })),
    h('div', { class: 'muted small' }, signedIn ? `Signed in as ${s.ignite_account.username}` : 'Not signed in'),
    field('Widget', select(Object.entries(links).map(([k, l]) => [k, l.title]), local.page, (v) => { local.page = v; redraw(); }, 'Widget')),
    on && link ? h('div', { class: 'field' }, h('label', null, 'Browser Source URL'),
      h('div', { class: 'row' }, h('span', { class: 'mono ellipsis' }, mask(link)), copyButton(() => link, 'Copy URL'))) : null,
    on ? h('div', { class: 'row wrap' },
      copyButton(() => `<script src="${s.settings.hosted_base}/ignite.js"></script>`, 'Copy custom widget script'),
      s.settings.hosted_api ? copyButton(() => s.settings.hosted_api, 'Copy API address') : null) : null,
    h('div', { class: 'row wrap' },
      button({ label: 'New links', small: true, onClick: async () => {
        if (await confirm('Replace every hosted link?', 'The old ones stop working right away, so paste the new ones into your streaming apps.', 'Replace')) {
          await act(() => window.ignite.call('new_hosted_links'), { ok: 'New links made. Paste them into OBS.' });
        }
      } }),
      button({ label: 'New control key', small: true, title: 'Widgets using the old key can’t run commands any more', onClick: async () => {
        if (await confirm('Make a new control key for hosted widgets?', 'Widgets using the old one can’t run commands any more.', 'Make key')) {
          await act(() => window.ignite.call('new_hosted_control_key'), { ok: 'New control key made.' });
        }
      } }),
      button({ label: 'My account', small: true, title: 'Opens your Ignite account in your browser, signed in', onClick: () => act(() => window.ignite.call('account_open_page')) }))));
}

/** The API on this PC: its events address, its control key (shown only when you ask), and an example command. */
function localCard(s, local, redraw) {
  const api = local.api || {};
  const reveal = async () => {
    if (local.revealed) { local.revealed = null; redraw(); return; }
    const result = await act(() => window.ignite.call('reveal_api_key'));
    if (result && result.key) { local.revealed = result.key; redraw(); }
  };
  const newKey = async () => {
    if (await confirm('Make a new control key for this PC?', 'Apps and buttons using the old one can’t run commands any more. Events keep working.', 'Make key')) {
      local.revealed = null;
      await act(() => window.ignite.call('new_api_key'), { ok: 'New control key made.' });
    }
  };
  return card('On this PC', h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'Other apps on this PC can read Ignite’s events and send it commands.'),
    h('div', { class: 'field' }, h('label', null, 'Events'), h('div', { class: 'row' }, copyButton(() => api.events || '', 'Copy address'))),
    h('div', { class: 'field' }, h('label', null, 'Control key'),
      h('div', { class: 'row' }, h('span', { class: 'mono ellipsis' }, local.revealed || '••••••••'),
        button({ label: local.revealed ? 'Hide' : 'Show', small: true, onClick: reveal }),
        local.revealed ? copyButton(() => local.revealed, 'Copy') : null,
        button({ label: 'New…', small: true, variant: 'ghost', title: 'Whatever has the old key can’t run commands any more', onClick: newKey }))),
    h('div', { class: 'field' }, h('label', null, 'Example command'), h('div', { class: 'row' }, copyButton(() => api.command || '', 'Copy command')))));
}

/** A secret (password, key, link) goes to the system keychain and is never shown again, only whether one is saved. */
export function secretField(name, label, saved, { hint, type = 'password' } = {}) {
  const input = h('input', { class: 'input', type, autocomplete: 'off', spellcheck: 'false', placeholder: saved ? 'Saved. Type to replace it.' : 'Not set', 'aria-label': label });
  const save = button({ label: 'Save', small: true, onClick: async () => {
    const r = await act(() => window.ignite.call('set_secret', { name, value: input.value }), { ok: input.value ? 'Saved.' : 'Removed.' });
    if (r) input.value = '';
  } });
  return field(label, h('div', { class: 'row' }, input, save, saved ? button({ label: 'Remove', small: true, variant: 'ghost',
    onClick: () => act(() => window.ignite.call('set_secret', { name, value: '' }), { ok: 'Removed.' }) }) : null), hint);
}

function obs(s) {
  const st = s.status.obs || { state: 'offline', detail: '' };
  return card('OBS', h('div', { class: 'stack' },
    h('div', { class: 'row' }, dot(statusKind(st.state)), h('span', null, s.obs && s.obs.connected ? 'Connected' : st.detail || 'Not connected'),
      button({ label: 'Reconnect', small: true, icon: 'refresh', onClick: () => act(() => window.ignite.call('reconnect_obs')) })),
    settingText({ settings: s.settings }, 'obs_url', 'OBS address', { hint: 'In OBS: Tools › WebSocket Server Settings. The default usually works.' }),
    secretField('obs_password', 'OBS password', s.secrets && s.secrets.obs_password, { hint: 'Only needed if you set one in OBS.' }),
    settingToggle({ settings: s.settings }, 'obs_record_while_live', 'Record while live'),
    settingToggle({ settings: s.settings }, 'obs_replay_while_live', 'Keep the replay buffer on while live')));
}

/** TikTok is read from TikTok's own LIVE page in a hidden window. Signed in, the page reads, chats and moderates as you. */
function tiktokBrowserChat(s, local, redraw) {
  const signedIn = local.tiktokBrowser;
  const name = signedIn && s.tiktok_account && s.tiktok_account.connected ? s.tiktok_account.username : '';
  const run = async (action, ok) => {
    const result = await act(() => window.ignite.tiktokBrowser(action), { ok });
    if (result !== null) { local.tiktokBrowser = result === true; redraw(); }
  };
  return h('div', { class: 'stack' },
    h('div', { class: 'row wrap' }, dot(signedIn ? 'ok' : ''),
      h('span', null, name ? `Signed in to TikTok as @${name}` : signedIn ? 'Signed in to TikTok' : 'Not signed in to TikTok'),
      signedIn
        ? button({ label: 'Sign out of TikTok', small: true, onClick: () => run('sign-out', 'Signed out of TikTok.') })
        : button({ label: 'Sign in to TikTok', small: true, onClick: () => run('sign-in', (on) => (on ? 'Signed in to TikTok.' : 'Not signed in.')) }),
      button({ label: 'Show TikTok page', small: true, onClick: () => act(() => window.ignite.tiktokBrowser('show'), { ok: (shown) => (shown ? 'Closing the page hides it again. Ignite keeps reading.' : 'Ignite is not reading TikTok right now. Connect TikTok chat first.') }) })),
    h('div', { class: 'muted small' }, 'Ignite reads your LIVE from TikTok\'s own LIVE page, signed in or not. Signed in, it reads the page as TikTok shows it to you, and you can chat from Ignite. The page stays hidden and its video is not downloaded.'));
}

function tiktok(s, local, redraw) {
  const sl = s.streamlabs;
  return card('TikTok & Streamlabs', h('div', { class: 'stack' },
    h('div', { class: 'row' }, dot(sl ? (sl.can_be_live ? 'ok' : 'warn') : ''),
      h('span', null, sl ? `Streamlabs: ${sl.username}` : 'Streamlabs: not signed in')),
    tiktokBrowserChat(s, local, redraw),
    h('div', { class: 'muted' }, 'Ignite asks Streamlabs for a TikTok stream key on your behalf. This is separate from your Ignite account, and Ignite never sees your TikTok password.'),
    sl ? h('div', { class: 'row' }, badge(sl.can_be_live ? 'Can go live' : 'Not confirmed', sl.can_be_live ? 'ok' : 'warn'),
      h('span', { class: 'muted small' }, accessText(sl.status, sl.can_be_live))) : null,
    h('div', { class: 'note warn' }, 'Check your TikTok LIVE access status and apply for access if you\'re eligible. Some streaming features may require additional TikTok approval. Opening the page does not grant access.'),
    h('div', { class: 'row wrap' },
      button({ label: 'Check Streamlabs Access', icon: 'external', variant: 'primary', onClick: () => act(() => window.ignite.openExternal('tiktok_access')) }),
      sl ? button({ label: 'Sign out of Streamlabs', onClick: () => act(() => window.ignite.call('streamlabs_sign_out')) })
        : button({ label: 'Sign in to Streamlabs', onClick: () => act(() => window.ignite.call('streamlabs_sign_in')) }))));
}

function discord(s) {
  const st = { settings: s.settings };
  return card('Discord', h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'Post to a Discord channel when you press Go Live, with a link to your LIVE.'),
    settingToggle(st, 'discord_enabled', 'Post when I go live'),
    secretField('discord_webhook', 'Webhook link', s.secrets && s.secrets.discord_webhook, { hint: 'In Discord: channel settings › Integrations › Webhooks. Kept in your system keychain.' }),
    button({ label: 'Send a test message', small: true, off: s.secrets && s.secrets.discord_webhook ? '' : 'Add a webhook link first', onClick: () => act(() => window.ignite.call('test_discord')) })));
}

function presence(s) {
  const p = s.settings.presence || {};
  const set = (change) => saveSetting({ presence: { ...p, ...change } });
  const override = h('input', { class: 'input', value: p.app_id || '', placeholder: 'Leave empty to use Ignite\'s own', inputmode: 'numeric', 'aria-label': 'Custom Discord application' });
  override.addEventListener('change', async () => {
    const v = override.value.trim();
    if (v && !/^\d{17,20}$/.test(v)) { toast('A Discord application ID is 17 to 20 digits.', 'error'); override.value = p.app_id || ''; return; }
    await set({ app_id: v });
  });
  const advanced = h('details', null, h('summary', { class: 'muted' }, 'Advanced'), h('div', { class: 'stack', style: { marginTop: '8px' } },
    field('Use your own Discord application', override, 'Only for people who made their own Discord application with custom artwork.')));
  return card('Discord Rich Presence', h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'Show on your Discord profile that you are live, with a link to your stream.'),
    h('div', { class: 'list-row' }, h('div', { class: 'grow' }, 'Show my streaming status on Discord'),
      h('label', { class: 'switch' }, (() => { const i = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Rich Presence' }); i.checked = !!p.enabled;
        i.addEventListener('change', async () => { if (!(await set({ enabled: i.checked }))) i.checked = !i.checked; }); return i; })(), h('i'))),
    s.presence ? h('div', { class: 'muted small' }, s.presence) : null, advanced));
}


function minecraft(s) {
  return card('Minecraft', h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'Let gifts and follows run commands on your Minecraft server, through the ServerTap plugin.'),
    settingText({ settings: s.settings }, 'minecraft_url', 'ServerTap address'),
    secretField('minecraft_key', 'ServerTap key', s.secrets && s.secrets.minecraft_key,
      { hint: 'From plugins/ServerTap/config.yml on your server.' }),
    button({ label: 'Test the connection', small: true, off: s.secrets && s.secrets.minecraft_key ? '' : 'Add the ServerTap key first',
      onClick: () => act(() => window.ignite.call('test_minecraft', { url: s.settings.minecraft_url, key: '' })) })));
}
