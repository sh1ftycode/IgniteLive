import { h } from '../dom.js';

import { choice, colour, dialog, footer, slider, text } from '../forms.js';
import { act, ask, badge, button, card, empty, field, liveView, saveSetting, seg, settingToggle } from '../ui.js';
import { THEMES, applyTheme } from '../theme.js';
import { confirm } from '../confirm.js';
import { PRESET_NAMES, presetBackground } from '../background.js';

export default function themes(ctx) {
  const el = h('div', { class: 'page' });
  const local = { theme: document.documentElement.dataset.theme || 'violet', strength: 1 };
  window.ignite.getPref('glass_strength').then((v) => { if (typeof v === 'number') local.strength = v; });

  const pick = (id) => {
    local.theme = id;
    applyTheme(id, local.strength);
    window.ignite.setPref('theme', id);
    redraw();
  };
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const look = document.documentElement.dataset.look || 'classic';
    const list = s.overlay_themes || [];
    const mine = list.filter((t) => !t.builtin);
    const builtin = list.filter((t) => t.builtin);
    const active = s.settings.theme_active;
    const seasonal = s.overlay_theme === 'seasonal';
    const strength = h('input', { type: 'range', min: '30', max: '100', value: String(Math.round(local.strength * 100)),
      'aria-label': 'How much colour shows behind the glass', style: { width: '200px' } });
    strength.addEventListener('input', () => { local.strength = Number(strength.value) / 100; applyTheme(local.theme, local.strength); });
    strength.addEventListener('change', () => window.ignite.setPref('glass_strength', local.strength));
    const glass = look === 'glass';
    strength.disabled = !glass;
    strength.style.opacity = glass ? '' : '.45';
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Themes'),
        h('p', null, 'Colours for Ignite itself, and the look of your overlays in OBS.'))),
      card('Ignite’s colours', h('div', { class: 'swatches' }, THEMES.map((t) =>
        h('button', { class: 'swatch', type: 'button', 'aria-pressed': String(t.id === local.theme), onClick: () => pick(t.id) },
          h('span', { class: 'chips' }, h('i', { style: { background: t.accent } }), h('i', { style: { background: t.light } }), h('i', { style: { background: t.second } })),
          h('span', null, t.name))))),
      card('Window', h('div', { class: 'stack' },
        h('div', { class: 'row between' }, h('div', null, h('div', null, 'Look'),
          h('div', { class: 'muted small' }, 'Glass lets your desktop show through the window. Classic is solid.')),
        seg([['glass', 'Glass'], ['classic', 'Classic']], look, (v) => {
          document.documentElement.dataset.look = v;
          window.ignite.setPref('look', v);
          window.ignite.setLook(v);
          redraw();
        })),
        h('div', { class: 'row between' }, h('div', null, h('div', null, 'Colour behind the glass'),
          h('div', { class: 'muted small' }, glass ? 'How much of the moving colour shows.' : 'Only in Glass. Pick Glass to change it.')), strength))),
      card('Overlay look', h('div', { class: 'stack' },
        h('div', { class: 'muted' }, 'The theme every overlay in OBS wears. It changes right away.'),
        settingToggle({ settings: s.settings }, 'theme_match_overlays', 'Match my overlays: overlays wear the dashboard theme too'),
        h('div', { class: 'row between' }, h('div', null, h('div', null, 'Follow the season'),
          h('div', { class: 'muted small' }, 'Changes by itself at the seasons and around the holidays.')),
        h('label', { class: 'switch' }, seasonSwitch(seasonal), h('i'))),
        h('div', { class: 'swatches' }, builtin.map((t) => themeTile(t, !active && !seasonal && t.key === s.overlay_theme))))),
      card('Your themes', mine.length ? h('div', { class: 'swatches' }, mine.map((t) => themeTile(t, t.key === active, s)))
        : empty('None yet', 'Start from any overlay theme and change its colours, corners and font.'),
      h('div', { class: 'row' },
        button({ label: 'Import', icon: 'upload', small: true, onClick: () => openImport() }),
        button({ label: 'New theme', icon: 'plus', variant: 'primary', small: true,
          onClick: () => act(() => window.ignite.call('new_theme', { key: s.theme_active || s.overlay_theme }), { ok: 'Made a copy you can edit.' }) }))),
      overlayAppearanceCard(s),
      backgroundCard(s),
    ];
  });
  return { el, watch: ['themes', 'overlay_theme', 'overlay_themes', 'settings'], update: redraw };

  function seasonSwitch(on) {
    const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Follow the season' });
    input.checked = on;
    input.addEventListener('change', () => act(() => window.ignite.call('apply_theme', { key: input.checked ? 'seasonal' : 'minimal' })));
    return input;
  }

  function themeTile(t, current, state) {
    const preview = h('span', { class: 'theme-preview', style: { background: t.bg, borderRadius: `${Math.min(14, t.radius || 12)}px` } },
      h('i', { style: { background: t.panel } }), h('i', { style: { background: t.accent } }), h('i', { style: { background: t.accent2 } }));
    const warn = Object.values(t.checks || {}).some((c) => !c.ok);
    return h('div', { class: 'theme-tile', 'aria-current': current ? 'true' : null },
      h('button', { class: 'theme-pick', type: 'button', onClick: () => act(() => window.ignite.call('apply_theme', { key: t.key })) },
        preview, h('span', { class: 'row between', style: { width: '100%' } }, h('span', { class: 'ellipsis' }, t.name),
          current ? badge('On', 'ok') : warn ? badge('Hard to read', 'warn') : null)),
      t.builtin ? null : h('div', { class: 'row', style: { gap: '2px' } },
        button({ icon: 'settings', label: '', title: `Edit ${t.name}`, small: true, variant: 'ghost', onClick: () => openEditor(state, t) }),
        button({ icon: 'copy2', label: '', title: 'Duplicate', small: true, variant: 'ghost',
          onClick: () => act(() => window.ignite.call('new_theme', { key: t.key, name: `${t.name} copy` })) }),
        button({ icon: 'download', label: '', title: 'Export', small: true, variant: 'ghost', onClick: () => exportTheme(t) }),
        button({ icon: 'trash', label: '', title: 'Delete', small: true, variant: 'ghost', onClick: async () => {
          if (await confirm(`Delete “${t.name}”?`, 'Export it first if you want to keep a copy.')) {
            await act(() => window.ignite.call('delete_theme', { key: t.key }), { ok: 'Theme deleted.' });
          }
        } })));
  }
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

/** The picture behind the dashboard (never the overlays, which stay transparent for OBS). */
function backgroundCard(s) {
  const presets = Object.keys(PRESET_NAMES);
  const current = s.settings.bg_source || '';
  const [kind, name] = current.split(':');
  return card('Dashboard background', h('div', { class: 'stack' },
    h('div', { class: 'muted' }, 'A picture behind this app, on this PC only. Never shown on your overlays in OBS.'),
    h('div', { class: 'bg-swatches' },
      presets.map((id) => h('button', { class: 'bg-swatch', type: 'button', style: { backgroundImage: presetBackground(id) },
        'aria-pressed': String(kind === 'preset' && name === id), onClick: () => saveSetting({ bg_source: `preset:${id}` }) },
        h('span', null, PRESET_NAMES[id]))),
      h('button', { class: 'bg-upload', type: 'button', onClick: pickBackground }, 'Upload a picture…')),
    kind === 'file' ? h('div', { class: 'bg-current', style: { backgroundImage: `url('ignite-image://bg/?v=${current}')` } }) : null,
    current ? h('div', { class: 'row' }, button({ label: 'Turn off the background', small: true, variant: 'ghost', onClick: () => act(() => window.ignite.call('clear_background_file')) })) : null,
    current ? h('div', { class: 'grid cols-3' },
      sliderRow(s, 'bg_hue', 'Hue', 0, 359, '°'), sliderRow(s, 'bg_blur', 'Blur', 0, 24, 'px'), sliderRow(s, 'bg_dim', 'Dim', 0, 90, '%')) : null,
    current ? h('div', { class: 'row between' },
      field('How much shows', seg([['full', 'Full'], ['subtle', 'Subtle'], ['off', 'Off']], s.settings.bg_mode || 'subtle',
        (v) => saveSetting({ bg_mode: v }))),
      field('Use on the dashboard', (() => {
        const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Use on the dashboard' });
        input.checked = !!s.settings.bg_dashboard;
        input.addEventListener('change', () => saveSetting({ bg_dashboard: input.checked }));
        return h('label', { class: 'switch' }, input, h('i'));
      })())) : null));

  function pickBackground() {
    window.ignite.pickBackground().catch(() => {});
  }

  function sliderRow(state, key, label, min, max, unit) {
    const el = h('input', { type: 'range', min: String(min), max: String(max), value: String(state.settings[key] ?? 0), 'aria-label': label });
    const out = h('span', { class: 'muted small' }, `${state.settings[key] ?? 0}${unit}`);
    el.addEventListener('input', () => { out.textContent = `${el.value}${unit}`; });
    el.addEventListener('change', () => saveSetting({ [key]: Number(el.value) }));
    return field(label, h('div', { class: 'row' }, el, out));
  }
}

function openEditor(state, theme) {
  const draft = { ...theme };
  const fonts = ((state && state.catalog && state.catalog.fonts) || ['']).map((f) => [f, f || 'The overlay’s own font']);
  const view = dialog(`Edit ${theme.name}`, (close) => [
    text(draft, 'name', 'Name', { max: 40 }),
    h('div', { class: 'grid cols-2' }, colour(draft, 'bg', 'Background'), colour(draft, 'panel', 'Panels')),
    h('div', { class: 'grid cols-2' }, colour(draft, 'accent', 'Accent'), colour(draft, 'accent2', 'Second accent')),
    colour(draft, 'text', 'Text'),
    slider(draft, 'radius', 'Rounded corners', { max: (state && state.catalog && state.catalog.max_radius) || 28, format: (v) => `${v}px` }),
    choice(draft, 'font', 'Font', fonts),
    preview(draft),
    h('div', { class: 'note' }, 'Ignite checks that text stays readable on your colours and warns on the tile if it does not.'),
    footer(close, async () => {
      const saved = await act(() => window.ignite.call('save_theme', { ...draft, key: theme.key, keep_order: true }), { ok: 'Theme saved.' });
      if (saved) close();
    }),
  ], { wide: true });
  return view;
}

function preview(d) {
  return h('div', { class: 'theme-demo', style: { background: d.bg, color: d.text, borderRadius: `${d.radius}px`, fontFamily: d.font || 'inherit' } },
    h('div', { class: 'theme-demo-panel', style: { background: d.panel, borderRadius: `${Math.max(4, d.radius - 4)}px` } },
      h('b', null, 'Now playing'), h('div', null, 'A song your chat asked for'),
      h('div', { class: 'row', style: { marginTop: '8px' } },
        h('span', { class: 'theme-pill', style: { background: d.accent, color: d.bg } }, 'Accent'),
        h('span', { class: 'theme-pill', style: { background: d.accent2, color: d.bg } }, 'Second'))));
}

async function exportTheme(theme) {
  const result = await ask('theme_export', { key: theme.key }, 'That theme could not be exported.');
  if (!result || !result.ok) return;
  await act(() => window.ignite.copy(result.data), { ok: 'Theme copied. Paste it into a file to keep or share it.' });
}

function openImport() {
  const draft = { text: '' };
  const view = dialog('Import a theme', (close) => [
    h('p', { class: 'muted' }, 'Paste a theme someone shared with you.'),
    (() => {
      const el = h('textarea', { class: 'input mono', rows: '8', 'aria-label': 'Theme', spellcheck: 'false' });
      el.addEventListener('input', () => { draft.text = el.value; });
      return el;
    })(),
    footer(close, async () => {
      const done = await act(() => window.ignite.call('import_theme', { text: draft.text }), { ok: 'Theme added.' });
      if (done) close();
    }, 'Add theme'),
  ]);
  return view;
}

