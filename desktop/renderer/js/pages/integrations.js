import { h } from '../dom.js';
import { accessText, act, badge, button, card, dot, field, liveView, saveSetting, settingText, settingToggle, statusKind, toast } from '../ui.js';
import { confirm } from '../confirm.js';

export default function integrations(ctx) {
  const el = h('div', { class: 'page' });
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'API & Integrations'),
        h('p', null, 'Everything Ignite connects to, in one place.'))),
      h('div', { class: 'grid cols-2' }, obs(s), tiktok(s)),
      h('div', { class: 'grid cols-2' }, discord(s), presence(s)),
      h('div', { class: 'grid cols-2' }, minecraft(s)),
    ];
  });
  return { el, watch: ['status', 'settings', 'secrets', 'streamlabs', 'obs', 'presence'], update: redraw };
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

function tiktok(s) {
  const sl = s.streamlabs;
  return card('TikTok & Streamlabs', h('div', { class: 'stack' },
    h('div', { class: 'row' }, dot(sl ? (sl.can_be_live ? 'ok' : 'warn') : ''),
      h('span', null, sl ? `Streamlabs: ${sl.username}` : 'Streamlabs: not signed in')),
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
    h('div', { class: 'muted' }, 'Post chat, gifts and new followers to a Discord channel.'),
    settingToggle(st, 'discord_enabled', 'Send chat to Discord'),
    secretField('discord_webhook', 'Webhook link', s.secrets && s.secrets.discord_webhook, { hint: 'In Discord: channel settings › Integrations › Webhooks. Kept in your system keychain.' }),
    settingToggle(st, 'discord_comments', 'Comments'), settingToggle(st, 'discord_gifts', 'Gifts'), settingToggle(st, 'discord_follows', 'New followers'),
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
