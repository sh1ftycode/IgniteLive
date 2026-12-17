import { h } from '../dom.js';
import { number } from '../format.js';
import { act, button, card, empty, field, liveView, saveSetting, settingText, toggle } from '../ui.js';

const clock = (s) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '');

export default function music(ctx) {
  const el = h('div', { class: 'page' });
  const draft = { song: '', playlist: '', shuffle: true };
  const run = (name, args) => () => act(() => window.ignite.command(name, args));
  const redraw = liveView(el, () => {
    const s = ctx.store.state;
    const q = s.queue || { current: null, upcoming: [] };
    const song = h('input', { class: 'input', placeholder: 'Song and artist, or a YouTube link', value: draft.song, 'aria-label': 'Request a song' });
    song.addEventListener('input', () => { draft.song = song.value; });
    const add = async () => {
      if (draft.song.trim() && await act(() => window.ignite.command('request_song', { text: draft.song }))) { draft.song = ''; song.value = ''; }
    };
    song.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    const list = h('input', { class: 'input', placeholder: 'Spotify or YouTube playlist link', value: draft.playlist, 'aria-label': 'Background playlist' });
    list.addEventListener('input', () => { draft.playlist = list.value; });
    const vol = h('input', { type: 'range', min: '0', max: '100', value: String(s.settings.volume), 'aria-label': 'Volume', style: { width: '160px' } });
    vol.addEventListener('change', () => {
      ctx.store.state.settings.volume = Number(vol.value); // Kept if the page repaints before the core answers.
      act(() => window.ignite.command('set_volume', { volume: Number(vol.value) }));
    });
    const cover = q.current && q.current.image
      ? h('img', { class: 'avatar', style: { width: '56px', height: '56px', borderRadius: '8px' }, alt: '', src: `ignite-image://img/?kind=cover&url=${encodeURIComponent(q.current.image)}` })
      : null;
    const slot = h('div', { class: 'player-slot' }, h('div', { class: 'muted small', style: { padding: '12px' } }, 'The player appears here.'));
    ctx.playerSlot = slot;
    requestAnimationFrame(ctx.resyncPlayer);
    return [
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Music'), h('p', null, 'Song requests from chat, and a background playlist for when nobody has asked.'))),
      card('Player', h('div', { class: 'stack' },
        h('div', { class: 'muted small' }, 'Songs play in Ignite, on this PC. The Now Playing overlay in OBS shows the cover, title and length.'),
        slot)),
      card('Now playing', h('div', { class: 'stack' },
        q.current ? h('div', { class: 'row' }, cover,
          h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'ellipsis' }, h('b', null, q.current.title)),
            h('div', { class: 'muted small ellipsis' }, `${q.current.channel} · requested by ${q.current.requested_by} · ${clock(q.current.duration_s)}`)),
          button({ label: 'Back', onClick: run('previous_song') }), button({ label: 'Pause or play', onClick: run('pause_music') }), button({ label: 'Skip', onClick: run('skip_song') }))
          : empty('Nothing playing', 'Request a song below, or set a background playlist.'),
        h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Volume'), vol))),
      card('Song requests', h('div', { class: 'row between' },
        h('div', null, h('div', null, 'Let chat request songs'),
          h('div', { class: 'muted small' }, s.settings.music_requests !== false ? 'On: viewers can add songs from chat.' : 'Off: request commands do nothing. You can still add songs here.')),
        toggle(s.settings.music_requests !== false, (on) => saveSetting({ music_requests: on }), 'Let chat request songs'))),
      card('Autoplay', h('div', { class: 'stack' },
        h('div', { class: 'row between' }, h('div', null, h('div', null, 'Keep playing when the queue is empty'),
          h('div', { class: 'muted small' }, 'Plays songs like the ones chat asked for, once nothing is requested.')),
        toggle(!!s.settings.music_radio, (on) => saveSetting({ music_radio: on }), 'Keep playing when the queue is empty')),
        settingText(s, 'music_radio_start', 'Start from a song or artist (optional)', { placeholder: 'Used until chat requests something' }),
        h('div', { class: 'muted small', 'aria-live': 'polite' }, s.radio || (s.settings.music_radio ? 'Waiting for the first request.' : 'Off.')))),
      h('div', { class: 'grid cols-2' },
        card(`Up next (${q.upcoming.length})`, h('div', { class: 'stack' },
          q.upcoming.length ? h('div', { class: 'list' }, q.upcoming.map((i) => h('div', { class: 'list-row' },
            h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'ellipsis' }, i.title), h('div', { class: 'muted small' }, `${i.requested_by} · ${clock(i.duration_s)}`)),
            button({ label: 'Remove', small: true, onClick: run('remove_song', { item_id: i.id }) }))))
            : empty('The queue is empty'),
          q.upcoming.length ? button({ label: 'Clear the queue', small: true, onClick: run('clear_queue') }) : null)),
        card('Add', h('div', { class: 'stack' },
          h('div', { class: 'row' }, song, button({ label: 'Request', variant: 'primary', onClick: add })),
          h('div', { class: 'divider' }),
          field('Background playlist', list, s.playlist ? `Playing: ${s.playlist.title || 'a playlist'}` : 'Plays when the queue is empty.'),
          h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Shuffle'), toggle(draft.shuffle, (on) => { draft.shuffle = on; return true; }, 'Shuffle'),
            button({ label: 'Start playlist', small: true, onClick: () => act(() => window.ignite.call('load_playlist', { link: draft.playlist, shuffle: draft.shuffle })) }),
            s.playlist ? button({ label: 'Stop', small: true, onClick: run('stop_playlist') }) : null)))),
      card('Chat commands', h('div', { class: 'stack' },
        (s.music_commands || []).length ? h('div', { class: 'list' }, s.music_commands.map((r) => h('div', { class: 'list-row' },
          h('span', { class: 'mono', style: { minWidth: '180px' } }, r.command), h('span', { class: 'muted small' }, r.meaning))))
          : empty('No commands are on', 'Turn them on in Settings › Preferences › Commands.'),
        h('div', { class: 'muted small' }, 'Rename commands in Settings › Preferences. Who may request, cooldowns and limits are in Music & requests there. They work on TikTok, Twitch and YouTube.'))),
      h('div', { class: 'note' }, `Who may request and how many are set in Settings › Preferences › Music & requests. Up to ${number(s.settings.max_queue)} songs can wait at once.`),
    ];
  });
  return { el, watch: ['queue', 'playlist', 'settings', 'radio', 'music_commands'], update: redraw };
}
