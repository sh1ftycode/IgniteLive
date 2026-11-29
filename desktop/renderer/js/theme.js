// App themes: a handful of colour sets. Choosing one only changes colours (CSS variables); layout and behaviour stay the same.
// `surface` is the dark base of the window: background, sidebar, panels, borders.

export const THEMES = [
  { id: 'violet', name: 'Ignite Violet', accent: '#6d3df0', light: '#a78bfa', second: '#60a5fa', blobs: ['#7c5cf0', '#3b82f6', '#c084fc'],
    surface: { bg: '#0f0b1f', sidebar: '#130e27', panel: '#171230', border: '#2b2250', hover: '#1f1840' } },
  { id: 'ocean', name: 'Ocean', accent: '#0284c7', light: '#7dd3fc', second: '#2dd4bf', blobs: ['#0ea5e9', '#14b8a6', '#6366f1'],
    surface: { bg: '#080f1a', sidebar: '#0b1422', panel: '#0f1a2b', border: '#1e3350', hover: '#14233a' } },
  { id: 'ember', name: 'Ember', accent: '#ea580c', light: '#fdba74', second: '#f43f5e', blobs: ['#f97316', '#e11d48', '#f59e0b'],
    surface: { bg: '#130c0a', sidebar: '#180f0c', panel: '#1e1410', border: '#3a2418', hover: '#2a1b14' } },
  { id: 'emerald', name: 'Emerald', accent: '#059669', light: '#6ee7b7', second: '#38bdf8', blobs: ['#10b981', '#0ea5e9', '#84cc16'],
    surface: { bg: '#07110e', sidebar: '#0a1612', panel: '#0e1d18', border: '#1b3a2e', hover: '#13281f' } },
  { id: 'rose', name: 'Rose', accent: '#db2777', light: '#f9a8d4', second: '#a78bfa', blobs: ['#ec4899', '#8b5cf6', '#fb7185'],
    surface: { bg: '#12080e', sidebar: '#170b12', panel: '#1d0f18', border: '#3a1b2c', hover: '#291421' } },
  { id: 'graphite', name: 'Graphite', accent: '#52525b', light: '#d4d4d8', second: '#93c5fd', blobs: ['#71717a', '#52525b', '#a1a1aa'],
    surface: { bg: '#0b0d12', sidebar: '#10131b', panel: '#171b26', border: '#272d3a', hover: '#1e2331' } },
];

export function themeById(id) {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Writes the theme's colours onto the page. `strength` (0.3 to 1) is how visible the moving colour behind the glass is. */
export function applyTheme(id, strength = 1, root = document.documentElement) {
  const t = themeById(id);
  const set = (k, v) => root.style.setProperty(k, v);
  set('--accent', t.accent);
  set('--purple', t.light);
  set('--blue', t.second);
  set('--purple-dim', rgba(t.accent, 0.28));
  set('--bg', t.surface.bg);
  set('--sidebar', t.surface.sidebar);
  set('--panel', t.surface.panel);
  set('--panel-2', t.surface.hover);
  set('--border', t.surface.border);
  t.blobs.forEach((c, i) => set(`--blob${i + 1}`, c));
  set('--blob-strength', String(Math.min(1, Math.max(0.3, strength))));
  root.dataset.theme = t.id;
}
