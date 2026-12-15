// What the overlays' visualizer moves to: Ignite's own sound (the song in its player), heard here and handed to the
// player page, which sends it on to the overlays. Only this window's sound is captured (main/main.js), never the
// rest of the computer. A report is BANDS levels from 0 to 255, low notes first, and a beat from 0 to 1.

export const BANDS = 48;
const EVERY_MS = 33; // About 30 reports a second.
const LOWEST_HZ = 40;
const HIGHEST_HZ = 12000;
const QUIET = 6; // A band under this is silence.

/** The analyser bins each band covers, [from, to), spaced like hearing (logarithmically), at least one bin each. */
export function bandEdges(sampleRate, fftSize, bands = BANDS) {
  const binHz = sampleRate / fftSize;
  const bins = fftSize / 2;
  const edges = [];
  let from = Math.max(1, Math.floor(LOWEST_HZ / binHz));
  for (let i = 0; i < bands; i += 1) {
    const hz = LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** ((i + 1) / bands);
    const to = Math.min(bins, Math.max(from + 1, Math.round(hz / binHz)));
    edges.push([from, to]);
    from = Math.min(bins - 1, to);
  }
  return edges;
}

/** Each band's loudest bin. */
export function bandLevels(data, edges) {
  return edges.map(([from, to]) => {
    let peak = 0;
    for (let i = from; i < to; i += 1) if (data[i] > peak) peak = data[i];
    return peak;
  });
}

/**
 * Follows the bass and says when it hits: a hit is bass well over its own recent average. Returns a function that
 * takes the levels and the time and gives the beat, 1 on a hit and falling away after.
 */
export function beatFollower() {
  let average = 0;
  let beat = 0;
  let lastHit = -Infinity;
  return (levels, now) => {
    const bass = (levels[0] + levels[1] + levels[2] + levels[3] + levels[4] + levels[5]) / (6 * 255);
    const hit = bass > 0.35 && bass > average * 1.25 && now - lastHit > 240;
    average = average * 0.92 + bass * 0.08;
    if (hit) lastHit = now;
    beat = hit ? 1 : beat * 0.82;
    return beat < 0.01 ? 0 : Math.round(beat * 100) / 100;
  };
}

let started = false;

/** Starts hearing this window once and hands each report to `send`. Without permission it gives up quietly. */
export async function startLevels(send) {
  if (started || !navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return;
  started = true;
  let stream;
  try {
    // A window's own sound only comes with its picture: the picture is stopped at once.
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  } catch (error) {
    console.warn('The visualizer cannot hear Ignite:', error && error.message);
    return;
  }
  for (const track of stream.getVideoTracks()) track.stop();
  const audio = stream.getAudioTracks()[0];
  if (!audio) return;
  let context;
  try {
    context = new AudioContext({ sinkId: { type: 'none' } }); // It only listens: no speakers of its own.
  } catch {
    context = new AudioContext();
  }
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.55;
  analyser.minDecibels = -85;
  analyser.maxDecibels = -22;
  context.createMediaStreamSource(new MediaStream([audio])).connect(analyser); // Not to the speakers: it is heard already.
  const data = new Uint8Array(analyser.frequencyBinCount);
  const edges = bandEdges(context.sampleRate, analyser.fftSize);
  const beat = beatFollower();
  let quietSince = 0;
  let lastSent = 0;
  setInterval(() => {
    analyser.getByteFrequencyData(data);
    const levels = bandLevels(data, edges);
    const now = performance.now();
    const quiet = levels.every((level) => level < QUIET);
    if (!quiet) quietSince = 0;
    else if (!quietSince) quietSince = now;
    // In a long silence, one report a second is enough to say so.
    if (quiet && now - quietSince > 1000 && now - lastSent < 1000) return;
    lastSent = now;
    send({ type: 'levels', bins: levels, beat: beat(levels, now) });
  }, EVERY_MS);
}
