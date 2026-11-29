// The dashboard background: a picture (one of a few built-in ones, or your own) behind the main content area,
// with hue, blur and dim. Never shown on overlays: those stay transparent in OBS on purpose.
// Mirrors ui/background.py, but the colour work (hue/blur/dim) is a CSS filter instead of per-pixel Python.

import { h } from './dom.js';

// Each preset drawn as CSS gradient layers, close to the Python version's painted picture.
const PRESET_CSS = {
  sunset: 'radial-gradient(ellipse at 50% 78%, rgba(255,220,150,.85) 0%, rgba(255,120,80,0) 55%), '
    + 'linear-gradient(to bottom, #1a0f3a 0%, #6b2a9c 45%, #d63a8e 70%, #ffb347 100%)',
  forest: 'radial-gradient(circle at 30% 25%, rgba(120,255,170,.35) 0%, rgba(120,255,170,0) 55%), '
    + 'linear-gradient(to right, #0b1f1a 0%, #1f6f4a 50%, #0d3b2e 100%)',
  ocean: 'radial-gradient(circle at 62% 42%, #8fdcff 0%, #2a78b8 45%, rgba(10,37,64,0) 80%), #0a2540',
  aurora: 'linear-gradient(to top right, #2b1f7a 0%, #7a2cc0 40%, #ff4fd8 75%, #4fc3ff 100%)',
};
export const PRESET_NAMES = { aurora: 'Aurora', sunset: 'Sunset', forest: 'Forest', ocean: 'Ocean' };
const OPACITY = { full: 1, subtle: 0.45 };
const CARD_ALPHA_PCT = { full: 80, subtle: 92 };

let node = null;

function ensure() {
  if (node) return node;
  node = h('div', { id: 'dashboard-bg', 'aria-hidden': 'true' });
  const content = document.querySelector('.content');
  if (content) content.prepend(node);
  return node;
}

export function presetBackground(id) {
  return PRESET_CSS[id] || PRESET_CSS.aurora;
}

/** Applies the current settings to the page; called whenever settings change. */
export function syncBackground(state) {
  const s = state.settings || {};
  const el = ensure();
  const active = s.bg_dashboard && s.bg_source && s.bg_mode !== 'off';
  document.body.classList.toggle('has-background', !!active);
  if (!active) {
    el.style.backgroundImage = '';
    return;
  }
  const [kind, name] = String(s.bg_source).split(':');
  el.style.backgroundImage = kind === 'preset' ? presetBackground(name) : `url('ignite-image://bg/?v=${s.bg_source}')`;
  el.style.backgroundSize = 'cover';
  el.style.backgroundPosition = 'center';
  const dim = Math.min(90, Math.max(0, Number(s.bg_dim) || 0));
  const blur = Math.max(0, Number(s.bg_blur) || 0);
  const hue = ((Number(s.bg_hue) || 0) % 360 + 360) % 360;
  el.style.filter = `hue-rotate(${hue}deg) blur(${blur}px) brightness(${(1 - (dim / 100) * 0.9).toFixed(2)})`;
  el.style.opacity = String(OPACITY[s.bg_mode] ?? 1);
  document.documentElement.style.setProperty('--card-alpha-pct', `${CARD_ALPHA_PCT[s.bg_mode] ?? 100}%`);
}
