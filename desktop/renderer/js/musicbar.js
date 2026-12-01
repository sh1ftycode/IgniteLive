// The music bar: what is playing, and the buttons that control it. It sits in the sidebar, above the in-app player.
// It shows while a song is on.

import { h, replace } from './dom.js';
import { icon } from './icons.js';
import { act } from './ui.js';

const clock = (s) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/** Returns the bar element. Only its info part repaints as the song moves; the volume slider stays put, so it never resets. */
export function musicBar(store) {
  const el = h('div', { class: 'music-bar', hidden: true });
  const info = h('div', { class: 'music-info' });
  const run = (name, args) => () => act(() => window.ignite.command(name, args));
  const control = (label, glyph, onClick, disabled = false) => h('button', {
    class: 'btn ghost icon music-btn', type: 'button', title: label, 'aria-label': label, disabled, onClick,
  }, icon(glyph, 16));

  const volume = h('input', { type: 'range', min: '0', max: '100', class: 'music-volume', 'aria-label': 'Volume' });
  volume.addEventListener('change', () => {
    store.state.settings.volume = Number(volume.value); // Shown at once, and kept if the page repaints before the core answers.
    act(() => window.ignite.command('set_volume', { volume: Number(volume.value) }));
  });
  const volumeRow = h('div', { class: 'music-row' }, icon('volume', 14), volume);

  function paint(state) {
    const playback = state.playback || {};
    const song = playback.current;
    const compact = document.documentElement.dataset.compact === 'true';
    el.hidden = !song || compact;
    if (el.hidden) return;
    if (document.activeElement !== volume) volume.value = String(state.settings.volume ?? 80);
    const duration = playback.duration > 0 ? playback.duration : Number(song.duration_s) || 0;
    const percent = duration > 0 ? Math.min(100, (playback.position / duration) * 100) : 0;
    replace(info,
      h('div', { class: 'music-title ellipsis', title: song.title }, song.title),
      h('div', { class: 'muted small ellipsis' }, `${song.channel || ''} · ${song.requested_by || ''}`),
      h('div', { class: 'music-progress', role: 'progressbar', 'aria-valuenow': String(Math.round(percent)) },
        h('i', { style: { width: `${percent}%` } })),
      h('div', { class: 'music-row' },
        h('span', { class: 'muted small mono' }, `${clock(playback.position)} / ${clock(duration)}`),
        h('div', { class: 'music-controls' },
          control('Previous song', 'previous', run('previous_song'), !playback.has_previous),
          control(playback.paused ? 'Play' : 'Pause', playback.paused ? 'play' : 'pause', run('pause_music')),
          control('Skip', 'next', run('skip_song')))));
  }

  el.append(info, volumeRow);
  paint(store.state);
  store.watch(['playback', 'settings'], (state) => paint(state));
  return el;
}
