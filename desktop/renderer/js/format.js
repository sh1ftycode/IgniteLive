// Plain-language formatting, no dependencies.

export function number(n) {
  return Number.isFinite(n) ? new Intl.NumberFormat().format(n) : '–';
}

export function duration(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '–';
  const m = Math.round(minutes);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function clock(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** "Feedback_Requests" / "obs_live_scene" → "Feedback Requests" / "Obs Live Scene". Known words keep their case. */
const WORDS = { obs: 'OBS', tts: 'TTS', ui: 'UI', url: 'URL', api: 'API', id: 'ID', tiktok: 'TikTok', youtube: 'YouTube', css: 'CSS', ytmusic: 'YouTube Music' };
const SMALL = new Set(['to', 'of', 'in', 'on', 'for', 'a', 'the', 'and', 'or', 'while']);
export function label(key) {
  return String(key)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w, i) => WORDS[w.toLowerCase()] || (i > 0 && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}
