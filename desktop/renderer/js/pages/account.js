import { h } from '../dom.js';
import { act, badge, button, card, copyButton, dot, field, liveView, seg, toast } from '../ui.js';

export default function account(ctx) {
  const el = h('div', { class: 'page' });
  const local = { mode: 'signin' };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const name = s.ignite_account && s.ignite_account.username;
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Account'),
        h('p', null, 'Your Ignite account keeps your settings with you and gives you overlay links that work anywhere.'))),
      name ? signedIn(s, name) : signedOut(s, local, redraw),
      card('Passwords and email', h('div', { class: 'stack' },
        h('div', null, 'Ignite accounts use a username and password. They do not use an email address, so a forgotten password cannot be reset by email and addresses cannot be verified.'),
        h('div', { class: 'muted' }, name ? 'To change your password, open your account page below.' : 'If you are locked out, create a new account: your settings on this PC are not affected.'))),
      h('div', { class: 'note' }, 'This is separate from TikTok and Streamlabs. Those only give Ignite permission to make a stream key, and are in Settings › Connections.'),
    ];
  });
  return { el, watch: ['ignite_account', 'sync', 'device', 'signIn', 'busy', 'keyLink', 'links'], update: redraw };
}

function signedIn(s, name) {
  const sync = s.sync || { state: 'offline', detail: '' };
  const ok = sync.state === 'connected';
  return h('div', { class: 'grid cols-2' },
    card('Signed in', h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('div', { class: 'avatar' }, name.slice(0, 2).toUpperCase()), h('div', null, h('b', null, name), h('div', { class: 'muted small' }, 'Ignite account'))),
      h('div', { class: 'row' }, dot(ok ? 'ok' : sync.state === 'error' ? 'warn' : ''),
        h('span', null, ok ? 'Your settings are in sync.' : 'Unable to synchronize your account right now. Your local settings are still available.')),
      sync.detail && !ok ? h('div', { class: 'muted small' }, sync.detail) : null,
      h('div', { class: 'row wrap' },
        button({ label: 'Sync now', icon: 'refresh', onClick: () => act(() => window.ignite.call('refresh_account'), { ok: 'Checking your account…' }) }),
        button({ label: 'Open my account page', icon: 'external', onClick: () => act(() => window.ignite.call('account_open_page')) }),
        button({ label: 'Sign out', variant: 'danger', onClick: () => act(() => window.ignite.call('account_sign_out')) })))),
    card('This computer', h('div', { class: 'stack' },
      h('div', null, s.device ? s.device.name : 'This PC', ' ', badge(s.device ? s.device.platform : '', '')),
      h('div', { class: 'muted' }, 'Ignite remembers this computer so you stay signed in. Signing out here removes it from your account.'),
      h('div', { class: 'muted small' }, 'Subscriptions: none. Ignite does not charge for anything right now.'))));
}

function signedOut(s, local, redraw) {
  const busy = (s.busy || []).includes('sign-in');
  const waiting = s.signIn && s.signIn.waiting;
  const create = local.mode === 'register';
  const user = h('input', { class: 'input', autocomplete: 'username', 'aria-label': 'Username', maxlength: '32' });
  const pass = h('input', { class: 'input', type: 'password', autocomplete: create ? 'new-password' : 'current-password', 'aria-label': 'Password', maxlength: '200' });
  const again = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', 'aria-label': 'Repeat the password', maxlength: '200' });
  const submit = async () => {
    if (!user.value.trim() || !pass.value) { toast('Enter a username and a password.', 'error'); return; }
    if (create && pass.value !== again.value) { toast('The two passwords do not match.', 'error'); return; }
    const ok = await act(() => window.ignite.call('account_password_sign_in', { username: user.value, password: pass.value, create }));
    if (ok) { pass.value = ''; again.value = ''; }
  };
  return h('div', { class: 'grid cols-2' },
    card(create ? 'Create an account' : 'Sign in', h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); if (!busy) submit(); } },
      seg([['signin', 'Sign in'], ['register', 'Create account']], local.mode, (m) => { local.mode = m; redraw(); }),
      field('Username', user, create ? '3 to 32 letters, numbers, dots, dashes or underscores.' : null),
      field('Password', pass, create ? 'At least 10 characters is a good idea.' : null),
      create ? field('Repeat the password', again) : null,
      h('button', { class: 'btn primary', type: 'submit', disabled: busy }, create ? 'Create account' : 'Sign in'))),
    card('Sign in with your browser', h('div', { class: 'stack' },
      h('div', { class: 'muted' }, 'Prefer to sign in on the website? Ignite opens it, you approve this computer, and you come back signed in.'),
      waiting
        ? h('div', { class: 'stack' }, h('div', null, 'Check this code matches the one on the website: ', h('b', { class: 'mono' }, s.signIn.code)),
          button({ label: 'Cancel', onClick: () => act(() => window.ignite.call('account_cancel_sign_in')) }))
        : button({ label: 'Continue in the browser', icon: 'external', onClick: () => act(() => window.ignite.call('account_browser_sign_in')) }),
      s.keyLink ? h('div', { class: 'note' }, 'Your browser did not open. Copy this link into it: ', copyButton(() => s.keyLink.url, 'Copy link')) : null)));
}
