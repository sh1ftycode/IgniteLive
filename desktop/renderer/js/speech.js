// Ignite's voice, played on this PC. The core sends each message as a job ("speak" event):
// - kind "system": read by this browser's speech engine (the computer's own voices).
// - kind "audio": an MP3 from Edge or TikTok, played as sound.
// A job ends with speech_done, so the core can start the next one. {op: "stop"} cuts the current job off.

const reported = new Set();
let audio = null;
let audioUrl = '';

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

function done(id) {
  if (!id || reported.has(id)) return;
  reported.add(id);
  if (reported.size > 500) reported.clear();
  window.ignite.command('speech_done', { id }).catch(() => {});
}

function stopAudio() {
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio = null;
  }
  if (audioUrl) {
    URL.revokeObjectURL(audioUrl);
    audioUrl = '';
  }
}

function speakSystem(job) {
  if (!('speechSynthesis' in window)) {
    done(job.id);
    return;
  }
  const utterance = new SpeechSynthesisUtterance(job.text || '');
  const voice = speechSynthesis.getVoices().find((v) => v.name === job.voice);
  if (voice) utterance.voice = voice;
  // The core sends speed and pitch from -1 to 1 (0 is normal). The browser wants 0.1-10 and 0-2 (1 is normal).
  utterance.rate = clamp(job.rate >= 0 ? 1 + job.rate : 1 + job.rate * 0.9, 0.1, 2);
  utterance.pitch = clamp(1 + (job.pitch || 0), 0, 2);
  utterance.volume = clamp(Number(job.volume) || 0, 0, 1);
  utterance.onend = () => done(job.id);
  utterance.onerror = () => done(job.id);
  speechSynthesis.speak(utterance);
}

function playAudio(job) {
  let bytes;
  try {
    const binary = atob(job.audio || '');
    bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    done(job.id);
    return;
  }
  stopAudio();
  audioUrl = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  audio = new Audio(audioUrl);
  audio.volume = clamp(Number(job.volume) || 0, 0, 1);
  audio.playbackRate = clamp(Number(job.rate) || 1, 0.25, 4);
  const end = () => done(job.id);
  audio.onended = end;
  audio.onerror = end;
  audio.play().catch(end);
}

/** Handles one speech message from the core. */
export function handleSpeech(job) {
  if (!job || typeof job !== 'object') return;
  if (job.op === 'stop') {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    stopAudio();
    return;
  }
  if (job.kind === 'system') speakSystem(job);
  else if (job.kind === 'audio') playAudio(job);
  else done(job.id);
}

/** Tells the core which voices this computer has. Called once the browser has loaded its list. */
export function reportVoices() {
  if (!('speechSynthesis' in window)) return;
  const names = speechSynthesis.getVoices().map((v) => v.name);
  window.ignite.command('speech_voices', { voices: names }).catch(() => {});
}

if ('speechSynthesis' in window) speechSynthesis.addEventListener('voiceschanged', reportVoices);
