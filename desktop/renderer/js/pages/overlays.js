import { h } from '../dom.js';
import { act, badge, button, card, copyButton, field, liveView, select, toast } from '../ui.js';
import { dialog, footer } from '../forms.js';

const SAMPLE = {
  chat: () => window.ignite.command('simulate', { kind: 'comment', user: 'Sample viewer', text: 'This is what chat looks like!' }),
  alerts: () => window.ignite.command('simulate', { kind: 'gift', user: 'Sample viewer', gift: 'Rose', count: 3, diamonds: 1 }),
  goals: () => window.ignite.command('simulate', { kind: 'follow', user: 'Sample viewer' }),
};

export default function overlays(ctx) {
  const el = h('div', { class: 'page' });
  const local = { preview: 'chat' };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const links = Object.entries(s.links || {});
    const hosted = links.some(([, l]) => l.kind === 'hosted');
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Overlays'),
        h('p', null, 'Add these links to OBS as browser sources. They update by themselves while you stream.')),
      h('div', { class: 'row' }, field('Look', select(Object.entries(s.themes || {}), s.overlay_theme, (v) => act(() => window.ignite.command('set_overlay_theme', { theme: v })), 'Overlay look')),
        button({ label: 'Add to OBS', icon: 'overlays', off: s.obs && s.obs.connected ? '' : 'Connect OBS first',
          onClick: () => openAddToObs(s) }),
        button({ label: 'Reload', icon: 'refresh', onClick: () => act(() => window.ignite.command('refresh_overlays')) }))),
      h('div', { class: 'note' }, hosted
        ? 'These links work from anywhere and keep working when this PC is busy. If they cannot be reached, Ignite switches OBS to the copies on this PC and back again by itself.'
        : 'These links work on this PC only. Sign in to your Ignite account to get links that work anywhere.'),
      h('div', { class: 'grid cols-2' },
        card('Links', h('div', { class: 'list' }, links.map(([page, l]) => linkRow(page, l, local, redraw)))),
        previewCard(s, local, redraw)),
    ];
  });
  return { el, watch: ['links', 'themes', 'overlay_theme', 'obs'], update: redraw };
}

function linkRow(page, l, local, redraw) {
  return h('div', { class: 'list-row link-row' },
    h('div', { class: 'link-title' },
      h('div', { class: 'link-name' }, l.title, badge(l.kind === 'hosted' ? 'Hosted' : 'This PC', l.kind === 'hosted' ? 'purple' : '')),
      h('div', { class: 'muted small mono ellipsis' }, mask(l.url))),
    h('div', { class: 'link-actions' },
      button({ label: 'Preview', small: true, onClick: () => { local.preview = page; redraw(); } }),
      button({ label: 'Add to OBS', small: true, onClick: () => act(() => window.ignite.call('add_overlay_to_obs', { page }), { ok: 'Asked OBS to add it.' }) }),
      copyButton(() => l.url), l.local ? copyButton(() => l.local, 'Copy backup') : null,
      button({ small: true, icon: 'external', label: '', title: 'Open in your browser', onClick: () => act(() => window.ignite.openExternal({ overlay: page })) })));
}

/** Links carry a private key: show where they go without printing the key on screen. */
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

function previewCard(s, local, redraw) {
  const l = (s.links || {})[local.preview];
  if (!l) return card('Preview', h('div', { class: 'muted' }, 'Pick an overlay to preview.'));
  const address = l.local || l.url; // Always the copy on this PC: previews never depend on the internet.
  const frame = h('iframe', { src: address, title: `${l.title} preview`, sandbox: 'allow-scripts allow-same-origin',
    width: l.width, height: l.height, loading: 'lazy', style: { position: 'absolute', left: '0', top: '0', border: '0',
      width: `${l.width}px`, height: `${l.height}px`, transformOrigin: 'top left' } });
  // The overlay is drawn at its real size, then scaled to whatever width the card has: it follows the window.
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
  const sample = SAMPLE[local.preview] || SAMPLE.chat;
  return card(`Preview: ${l.title}`, h('div', { class: 'stack' }, box,
    h('div', { class: 'row wrap' }, button({ label: 'Send sample data', small: true, onClick: () => act(sample, { ok: 'Sent a sample event.' }) }),
      h('span', { class: 'muted small' }, 'Sample events are marked as tests and are not counted.'))));
}

/** Pick which overlays to add, and which scene they go in. Ignite then creates the browser sources in OBS. */
function openAddToObs(s) {
  const scenes = (s.obs && s.obs.scenes) || [];
  const pages = Object.entries(s.links || {});
  const draft = { scene: (s.obs && s.obs.scene) || scenes[0] || '', chosen: new Set(pages.map(([k]) => k)) };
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
