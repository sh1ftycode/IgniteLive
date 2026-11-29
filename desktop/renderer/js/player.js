// Ignite's own music player: the Now Playing overlay page, loaded here as the "app" copy, so songs play on this PC.
// The core makes this copy the one that plays and tells any OBS copy to only show the cover (overlay/server.py, host=app).
// YouTube requires its player to stay visible, so it always sits over a visible place: the Music page's slot, or
// the sidebar box. The frame is loaded once and never moved in the DOM (moving an iframe would reload the song);
// only its position follows its place, every frame, so it can't drift when the sidebar or the page moves.

import { h } from './dom.js';

let frame = null;
let box = null;
let loaded = '';
let target = null;
let loop = 0;
let lastRect = '';

export function playerUrl(state) {
  const link = state.links && state.links.nowplaying;
  const base = link && (link.local || link.url); // Always this PC's copy.
  return base ? `${base}&host=app` : '';
}

function ensure() {
  if (box) return box;
  frame = h('iframe', { title: 'Ignite music player', allow: 'autoplay', sandbox: 'allow-scripts allow-same-origin' });
  box = h('div', { id: 'player', hidden: true }, frame);
  document.body.append(box);
  return box;
}

function place() {
  loop = 0;
  if (!box) return;
  if (!target || !target.isConnected) { box.hidden = true; return; }
  const r = target.getBoundingClientRect();
  const rect = r.width < 1 || r.height < 1 ? '' : `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
  if (rect !== lastRect) {
    lastRect = rect;
    if (rect) {
      Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      box.hidden = false;
    } else {
      box.hidden = true; // Its place is off screen or collapsed: keep playing, just don't show it.
    }
  }
  loop = requestAnimationFrame(tick);
}

function tick() {
  place();
}

/** `slot` is the element the player should sit over right now; null hides it (the song keeps playing). */
export function syncPlayer(state, slot) {
  const on = !!(state.settings && state.settings.music_in_app) && !!playerUrl(state);
  if (!on) {
    if (box) { frame.src = 'about:blank'; loaded = ''; box.hidden = true; }
    target = null;
    return;
  }
  ensure();
  const url = playerUrl(state);
  if (url !== loaded) { loaded = url; frame.src = url; } // Never reload for no reason: it would cut the song off.
  target = slot || null;
  if (!target) {
    box.hidden = true;
    lastRect = '';
    return;
  }
  lastRect = '';
  box.hidden = false;
  if (!loop) loop = requestAnimationFrame(tick);
}
