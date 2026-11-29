import { h } from '../dom.js';
import { act, ask, badge, button, card, copyButton, field, liveView, saveSetting, seg, select, toast } from '../ui.js';
import { dialog, footer } from '../forms.js';
import { DESCRIPTIONS, OPTIONS, TESTABLE, rich } from '../overlay-info.js';

const SAMPLE = {
  chat: () => window.ignite.command('simulate', { kind: 'comment', user: 'Sample viewer', text: 'This is what chat looks like!' }),
  alerts: () => window.ignite.command('simulate', { kind: 'gift', user: 'Sample viewer', gift: 'Rose', count: 3, diamonds: 1 }),
};

export default function overlays(ctx) {
  const el = h('div', { class: 'page' });
  const local = { page: 'nowplaying', theme: '', urls: {}, preview: false };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const links = Object.entries(s.links || {});
    const hosted = links.some(([, l]) => l.kind === 'hosted');
    const open = new Set(s.open_pages || []);
    if (links.length && !(s.links || {})[local.page]) local.page = links[0][0];
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Overlays'),
        h('p', null, 'Add these links to OBS as browser sources. They update by themselves while you stream.'))),
      h('div', { class: 'row wrap' }, field('Look', select(Object.entries(s.themes || {}), s.overlay_theme, (v) => act(() => window.ignite.command('set_overlay_theme', { theme: v })), 'Overlay look')),
        button({ label: 'Add to OBS', icon: 'overlays', off: s.obs && s.obs.connected ? '' : 'Connect OBS first',
          onClick: () => openAddToObs(s, null) }),
        button({ label: 'Add all to OBS', off: s.obs && s.obs.connected ? '' : 'Connect OBS first', onClick: () => openAddToObs(s, links.map(([k]) => k)) }),
        button({ label: 'Reload in OBS', icon: 'refresh', title: 'Reload every Ignite overlay in OBS (F5)', onClick: () => act(() => window.ignite.command('refresh_overlays')) }),
        button({ label: 'Browse themes', icon: 'themes', onClick: () => ctx.go('themes') })),
      lookCard(s),
      h('div', { class: 'note' }, hosted
        ? 'These links work from anywhere and keep working when this PC is busy. If they cannot be reached, Ignite switches OBS to the copies on this PC and back again by itself.'
        : 'These links work on this PC only. Sign in to your Ignite account to get links that work anywhere.'),
      h('div', { class: 'grid cols-2' },
        card('Links', h('div', { class: 'list' }, links.map(([page, l]) => linkRow(page, l, open.has(page), local, redraw)))),
        detailsCard(ctx, s, local, redraw, open)),
      overlayAppearanceCard(s),
    ];
  });
  // Which overlays are open in OBS has no event of its own: look again while this page is open.
  const poll = setInterval(async () => {
    try {
      const fresh = await window.ignite.state();
      ctx.store.apply({ t: 'patch', k: 'open_pages', d: fresh.open_pages || [] });
    } catch {
      /* the next look tries again */
    }
  }, 4000);
  return { el, watch: ['links', 'themes', 'overlay_theme', 'obs', 'open_pages', 'settings', 'catalog'], update: redraw, destroy() { clearInterval(poll); } };
}

function linkRow(page, l, isOpen, local, redraw) {
  return h('div', { class: 'list-row link-row' },
    h('div', { class: 'link-title' },
      h('div', { class: 'link-name' }, l.title, badge(l.kind === 'hosted' ? 'Hosted' : 'This PC', l.kind === 'hosted' ? 'purple' : ''),
        badge(isOpen ? 'Open in OBS' : 'Not open', isOpen ? 'blue' : '')),
      h('div', { class: 'muted small mono ellipsis' }, mask(l.url))),
    h('div', { class: 'link-actions' },
      button({ label: 'Details', small: true, onClick: () => { local.page = page; local.preview = false; redraw(); } }),
      button({ label: 'Add to OBS', small: true, onClick: () => act(() => window.ignite.call('add_overlay_to_obs', { page }), { ok: 'Asked OBS to add it.' }) }),
      copyButton(() => l.url),
      button({ small: true, icon: 'external', label: '', title: 'Open in your browser', onClick: () => act(() => window.ignite.openExternal({ overlay: page })) })));
}

/** Links carry a private key: show where they go without printing the key on screen. */
/** One look and one size for every overlay. OBS picks them up when its overlays reload. */
function lookCard(s) {
  const change = async (key, value) => {
    if (await saveSetting({ [key]: value }) && s.obs && s.obs.connected) {
      await act(() => window.ignite.command('refresh_overlays'), { ok: 'Overlays in OBS are updated.' });
    }
  };
  return card('Look for every overlay', h('div', { class: 'stack' },
    h('div', { class: 'muted small' }, 'Pick once. Every overlay in OBS wears it, and updates when it reloads.'),
    h('div', { class: 'row wrap' },
      field('Style', seg([['classic', 'Classic'], ['pill', 'Pill'], ['neon', 'Neon']], s.settings.overlay_look || 'classic',
        (v) => change('overlay_look', v))),
      field('Size', seg([['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']], s.settings.overlay_size || 'normal',
        (v) => change('overlay_size', v))))));
}

export function mask(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    const here = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(u.host);
    return `${here ? 'This PC' : 'Ignite'} › …/${parts[parts.length - 1] || ''}`;
  } catch {
    return '';
  }
}

/** The selected overlay: what it does, its link (for a theme of your choice), its options, and its preview and tests. */
function detailsCard(ctx, s, local, redraw, open) {
  const page = local.page;
  const l = (s.links || {})[page];
  if (!l) return card('Overlay', h('div', { class: 'muted' }, 'Pick an overlay.'));
  const key = `${page}|${local.theme}`;
  if (!(key in local.urls)) {
    local.urls[key] = null; // Asked for; the answer redraws the card.
    ask('overlay_link', { page, theme: local.theme }, 'Ignite could not load that link.').then((result) => {
      if (result && result.data) { local.urls[key] = result.data; redraw(); }
    });
  }
  const urls = local.urls[key] || { url: l.url, local: l.local || l.url };
  const themes = [['', 'Follow app setting'], ...Object.entries(s.themes || {})];
  const testable = TESTABLE.includes(page);
  const description = DESCRIPTIONS[page] || '';
  const options = OPTIONS[page] || [];
  const isOpen = open.has(page);

  return card(l.title, h('div', { class: 'stack' },
    h('div', { class: 'row wrap' }, badge(isOpen ? 'Open in OBS' : 'Not open in OBS', isOpen ? 'blue' : '')),
    h('p', { class: 'muted small' }, ...rich(description).map((part) => (typeof part === 'string' ? part : h('b', null, part.bold)))),
    field('Theme for this URL', select(themes, local.theme, (v) => { local.theme = v; redraw(); }, 'Theme for this URL')),
    h('div', { class: 'field' }, h('label', null, 'Browser Source URL'),
      h('div', { class: 'row' }, h('span', { class: 'mono ellipsis' }, mask(urls.url)), copyButton(() => urls.url, 'Copy URL'))),
    h('div', { class: 'field' }, h('label', null, 'Backup on this PC'),
      h('div', { class: 'row' }, h('span', { class: 'mono ellipsis muted' }, mask(urls.local)), copyButton(() => urls.local, 'Copy'))),
    h('div', { class: 'row wrap' },
      button({ label: 'Add to OBS', variant: 'primary', small: true, onClick: () => openAddToObs(s, [page]) }),
      button({ label: 'Preview with sample data', icon: 'eye', small: true, onClick: () => { local.preview = !local.preview; redraw(); } }),
      button({ label: 'Open in browser', icon: 'external', small: true, onClick: () => act(() => window.ignite.openExternal({ overlay: page })) }),
      testable ? button({ label: 'Send test', small: true, title: "Send a sample event to this overlay in OBS (it doesn't count anywhere)", onClick: () => sendTest(page) }) : null),
    local.preview ? previewBox(`${urls.local}${urls.local.includes('?') ? '&' : '?'}demo=1`, l) : null,
    h('div', { class: 'muted small' }, options.length
      ? h('div', null, 'Add to the end of the URL:', h('div', { class: 'stack', style: { marginTop: '6px' } },
        options.map(([opt, text]) => h('div', { class: 'row' }, h('code', { class: 'mono' }, `&${opt}`), h('span', null, text)))))
      : 'No options for this overlay.'),
    h('div', { class: 'muted small' }, 'Any overlay: ', h('code', { class: 'mono' }, '&theme=neon'), ' pins its theme. ',
      h('code', { class: 'mono' }, '&demo=1'), " fills it with sample data for previews; don't use that one in OBS.")));
}

/** The overlay drawn at its real size, scaled to the card's width: it follows the window. */
function previewBox(address, l) {
  const frame = h('iframe', { src: address, title: `${l.title} preview`, sandbox: 'allow-scripts allow-same-origin',
    loading: 'lazy', style: { position: 'absolute', left: '0', top: '0', border: '0', width: `${l.width}px`, height: `${l.height}px`, transformOrigin: 'top left' } });
  const box = h('div', { class: 'preview', style: { position: 'relative', width: '100%', overflow: 'hidden' } }, frame);
  const fit = () => {
    if (!box.isConnected) { sizer.disconnect(); return; } // Redrawn elsewhere: stop watching it.
    const scale = Math.min(1, box.clientWidth / l.width);
    frame.style.transform = `scale(${scale})`;
    box.style.height = `${Math.round(l.height * scale)}px`;
  };
  const sizer = new ResizeObserver(fit);
  sizer.observe(box);
  queueMicrotask(fit);
  return box;
}

async function sendTest(page) {
  if (page === 'goals') return act(() => window.ignite.call('test_goal', {}));
  if (page === 'leaderboard') return act(() => window.ignite.call('test_leaderboard'));
  if (page === 'game') return act(() => window.ignite.call('test_game', { kind: 'tug' }));
  const sample = SAMPLE[page];
  return sample ? act(sample, { ok: 'Sent a sample event.' }) : null;
}

/** Pick which overlays to add, and which scene they go in. Ignite then creates the browser sources in OBS. */
function openAddToObs(s, preselect) {
  const scenes = (s.obs && s.obs.scenes) || [];
  const pages = Object.entries(s.links || {});
  const draft = { scene: (s.obs && s.obs.scene) || scenes[0] || '', chosen: new Set(preselect || pages.map(([k]) => k)) };
  return dialog('Add overlays to OBS', (close) => [
    field('Scene', select(scenes.length ? scenes.map((n) => [n, n]) : [['', 'The scene showing now']], draft.scene,
      (v) => { draft.scene = v; }, 'Scene')),
    h('div', { class: 'field' }, h('label', null, 'Overlays'), h('div', { class: 'row wrap' }, pages.map(([key, link]) => {
      const input = h('input', { type: 'checkbox', 'aria-label': link.title });
      input.checked = draft.chosen.has(key);
      input.addEventListener('change', () => { if (input.checked) draft.chosen.add(key); else draft.chosen.delete(key); });
      return h('label', { class: 'tick' }, input, link.title);
    }))),
    h('div', { class: 'muted small' }, 'An overlay that is already in that scene is left alone.'),
    footer(close, async () => {
      if (!draft.chosen.size) { toast('Pick at least one overlay.', 'error'); return; }
      const done = await act(() => window.ignite.call('add_overlays', { pages: [...draft.chosen], scene: draft.scene }),
        { ok: 'Asked OBS to add them.' });
      if (done) close();
    }, 'Add to OBS'),
  ]);
}

/** Colours, font and CSS layered on top of whichever overlay theme is active (the old interface's Appearance tab). */
function overlayAppearanceCard(s) {
  const fonts = ((s.catalog && s.catalog.fonts) || ['']).filter(Boolean);
  const fontListId = 'overlay-fonts-list';
  const font = h('input', { class: 'input', value: s.settings.overlay_font || '', placeholder: 'Theme default',
    list: fontListId, 'aria-label': 'Overlay font' });
  font.addEventListener('change', () => saveSetting({ overlay_font: font.value.trim() }));
  const css = h('textarea', { class: 'input', rows: '5', maxlength: '20000', spellcheck: 'false', 'aria-label': 'Custom CSS' });
  css.value = s.settings.overlay_css || '';
  css.addEventListener('change', () => saveSetting({ overlay_css: css.value }));
  return card('Overlay appearance', h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'On top of the overlay theme above: changes reach every overlay in OBS right away. '
      + 'Leave a colour at its default to use the theme’s own.'),
    h('div', { class: 'grid cols-2' },
      overrideColour(s, 'overlay_accent', 'Overlay accent'), overrideColour(s, 'overlay_accent_2', 'Second accent')),
    field('Overlay font', h('div', null, font, h('datalist', { id: fontListId }, fonts.map((f) => h('option', { value: f }))))),
    field('Custom CSS', css, 'Goes on top of everything else, e.g. .card { border-radius: 0; }')));

  function overrideColour(state, key, label) {
    const value = state.settings[key];
    const swatch = h('input', { type: 'color', class: 'colour', 'aria-label': label, value: value || '#000000' });
    const code = h('input', { class: 'input mono', maxlength: '7', 'aria-label': `${label} colour code`, style: { width: '110px' }, value: value || '' });
    const commit = (v) => saveSetting({ [key]: v });
    swatch.addEventListener('change', () => { code.value = swatch.value; commit(swatch.value); });
    code.addEventListener('change', () => {
      const v = code.value.trim().toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(v)) { swatch.value = v; commit(v); } else code.value = value || '';
    });
    return field(label, h('div', { class: 'row' }, swatch, code,
      button({ label: 'Reset', small: true, variant: 'ghost', disabled: !value, onClick: () => { swatch.value = '#000000'; code.value = ''; commit(''); } })),
      value ? '' : 'Using the theme’s own colour.');
  }
}
