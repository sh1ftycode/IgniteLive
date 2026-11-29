// What each overlay does and the options you can add to its link (the same text the PyQt Overlays page showed).
// <b>…</b> is the only markup used here; overlay-info's rich() turns it into bold text, never HTML.

export const DESCRIPTIONS = {
  nowplaying: 'Shows the song requests: the cover, title, requester, progress, what\'s next, and replies to viewers. '
    + 'With <b>Play music in Ignite</b> on (Live Chat → Song Requests) Ignite plays the songs itself and this '
    + 'overlay only shows the cover. Otherwise it plays them: songs come from YouTube Music and play in the cover '
    + 'square (YouTube\'s rules say it must stay visible, at least 200×200), and in OBS you tick <b>Control audio '
    + 'via OBS</b> on this source. Added in more than one scene, only one copy plays the sound.',
  queue: 'The next songs and who requested them.',
  visualizer: 'Bars that move while a song plays and settle when it stops. YouTube doesn\'t let pages read its audio, '
    + 'so they\'re animated rather than audio-reactive. For bars that follow the real audio, add an OBS '
    + 'audio-visualizer plugin to the Now Playing overlay\'s audio.',
  chat: 'Chat from TikTok, Twitch and YouTube on stream: comments, gifts, follows and joins. Lines fade out after a while.',
  alerts: 'A pop-up for each gift and new follower, one at a time, plus the alerts and sounds of your action rules '
    + '(Alerts). In OBS, tick <b>Control audio via OBS</b> so the sounds reach your stream.',
  goals: 'Progress bars for the goals below (likes, coins, follows, shares, or one gift).',
  leaderboard: 'Top gifters, likers or chatters this stream or all time, or the most loyalty points. When first place '
    + 'changes it shows a callout, and “New #1” rules (Alerts) run.',
  game: 'Whichever viewer game is running (Games tab): tug-of-war, boss fight, or poll, then the winner. '
    + 'Hides itself when no game runs.',
  commands: 'Every chat command viewers can use, as you\'ve set them up: song requests, points (with their '
    + 'price), text to speech and your action rules, plus how to play while a game runs. A long list scrolls slowly.',
  requests: 'What happened to each song request: added (and where in the queue), refused (and why) or skipped, as cards '
    + 'that stay up long enough to read. Your viewers\' answer, on stream. The words are your Messages '
    + '(Preferences → Messages).',
};

// Looks every overlay takes (overlay/static/themes.css): a pill or a neon outline, and a slim or large size.
const LOOK_OPTIONS = [
  ['style=pill', 'rounded capsules'],
  ['style=neon', 'a glowing outline in the accent colour'],
  ['bar=slim', 'a little smaller'],
  ['bar=large', 'a little bigger'],
];

export const OPTIONS = {
  nowplaying: [
  ],
  queue: [['rows=8', 'how many songs to list (1–15, default 5)']],
  visualizer: [
    ['bars=64', 'number of bars (8–128, default 48)'],
    ['style=mirror', 'bars grow from the middle'],
    ['speed=1.5', 'animation speed (0.5–2)'],
  ],
  chat: [
    ['max=12', 'lines on screen (1–30, default 8)'],
    ['fade=0', 'seconds before a line disappears; 0 keeps them (default 45)'],
    ['eventfade=10', 'seconds for gift and joined lines, which flood in and fade sooner (default 6)'],
    ['gifts=0', 'hide gifts'],
    ['follows=0', 'hide follows'],
    ['joins=0', 'hide “joined” lines'],
    ['platforms=all', 'platform badge on every line (default: Twitch and YouTube only); 0 hides them'],
    ['size=1.5', 'text bigger (or smaller, e.g. 0.8): it follows the Browser Source\'s width, so a small source still has sharp text'],
  ],
  alerts: [
    ['seconds=8', 'how long each alert shows (2–15, default 5)'],
    ['min=100', 'only gifts worth at least this many diamonds'],
    ['follows=0', 'no follow alerts'],
    ['sound=0', 'don\'t play sounds (for a second copy, e.g. on the vertical canvas)'],
  ],
  goals: [['goal=<id>', 'show only one goal (Copy URL in the Goals box adds this)']],
  leaderboard: [
    ['board=gifters', 'gifters (default), likers, chatters, or points'],
    ['period=alltime', 'all time instead of this stream (points are always all time)'],
    ['rows=3', 'how many places (1–10, default 5)'],
    ['callout=0', 'no “new #1” callout'],
    ['size=1.5', 'text bigger (or smaller, e.g. 0.8): it follows the Browser Source\'s width, so a small source still has sharp text'],
  ],
  game: [],
  commands: [
    ['mods=1', 'also list the moderator-only commands'],
    ['group=Music', 'show one group only: Music, Points, Text to speech, Moderators or More'],
    ['aliases=0', 'hide other names for the same command'],
    ['speed=40', 'how fast a long list scrolls, in pixels a second (5–200, default 30)'],
  ],
  requests: [
    ['seconds=20', 'how long each card stays (4–60 s, default 12)'],
    ['max=3', 'how many cards at once (1–8, default 4)'],
    ['from=bottom', 'new cards at the bottom, older ones above'],
    ['platform=0', 'hide the platform (TikTok, Twitch, YouTube)'],
  ],
};
// Every overlay takes the looks as well.
for (const key of Object.keys(OPTIONS)) OPTIONS[key] = [...OPTIONS[key], ...LOOK_OPTIONS];

/** Overlays with a Send Test button; the others have Preview with Sample Data. */
export const TESTABLE = ['alerts', 'chat', 'goals', 'leaderboard', 'game'];

/** Splits "a <b>bold</b> b" into text and bold parts: the only markup the descriptions use. */
export function rich(text) {
  return text.split(/(<b>.*?<\/b>)/).filter(Boolean).map((part) => (part.startsWith('<b>')
    ? { bold: part.slice(3, -4) } : part));
}
