'use strict';

// Automatic updates from Ignite's GitHub releases, through electron-updater. Ignite checks shortly after it starts and
// then every six hours. With "Check for updates and install them when Ignite closes" on, a new version downloads in the
// background and installs when Ignite quits, or at once from "Restart and update". Off, it only says that one is out.
// Nothing restarts on its own, so an update never interrupts a stream.

const FIRST_CHECK_MS = 30 * 1000; // After the window is up and chat has had time to connect.
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const BUSY = new Set(['checking', 'downloading']);

/**
 * @param {object} deps
 * @param {object} deps.autoUpdater electron-updater's autoUpdater (a stand-in in tests)
 * @param {string} deps.currentVersion this copy's version
 * @param {() => boolean} deps.autoEnabled the auto_update setting
 * @param {(state: object) => void} deps.onState called with the whole update state after each change
 * @param {(level: string, text: string) => void} deps.notify says a line to the user (manual checks, ready, available)
 * @param {(message: string) => void} deps.log
 */
function createUpdater({ autoUpdater, currentVersion, autoEnabled, onState, notify, log }) {
  let state = { state: 'idle', version: '', percent: -1, message: '', notes: '' };
  let manual = false;
  let timers = [];

  function set(patch) {
    state = { ...state, ...patch };
    onState(state);
  }

  function tell(level) {
    // A check the user asked for always says what happened. Background checks only speak up about a version.
    if (manual || state.state === 'ready' || state.state === 'available') notify(level, state.message);
    manual = false;
  }

  autoUpdater.autoInstallOnAppQuit = false; // Ignite installs it itself, once the core has stopped (installOnQuit).
  autoUpdater.logger = { info: log, warn: log, error: log, debug: () => {} };

  autoUpdater.on('checking-for-update', () => set({ state: 'checking', message: 'Checking for updates…' }));
  autoUpdater.on('update-available', (info) => {
    set({ state: 'available', version: info.version, percent: -1, notes: notesText(info.releaseNotes),
      message: `Ignite ${info.version} is out.` });
    tell('info');
  });
  autoUpdater.on('update-not-available', () => {
    set({ state: 'current', message: `Ignite ${currentVersion} is the latest version.` });
    tell('info');
  });
  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.round(progress.percent);
    if (state.state === 'downloading' && percent === state.percent) return; // Only whole percents reach the window.
    set({ state: 'downloading', percent, message: `Downloading Ignite ${state.version}…` });
  });
  autoUpdater.on('update-downloaded', (info) => {
    set({ state: 'ready', version: info.version, percent: -1,
      message: `Ignite ${info.version} is ready. It installs when you quit Ignite.` });
    tell('info');
  });
  autoUpdater.on('error', (error) => {
    log(`Update failed: ${error && error.message}`);
    const downloading = state.state === 'downloading';
    set({ state: downloading ? 'available' : 'error', percent: -1,
      message: downloading ? `Ignite ${state.version} is out, but the download failed. Ignite tries again later.`
        : "Couldn't check for updates right now." });
    tell('error');
  });

  function check(isManual = false) {
    if (BUSY.has(state.state)) return;
    manual = isManual;
    autoUpdater.autoDownload = autoEnabled(); // Off: the Update button downloads it when clicked.
    autoUpdater.checkForUpdates().catch((error) => log(`Update check failed: ${error && error.message}`));
  }

  /** The Update button, when a version is out and was not downloaded yet. */
  function download() {
    if (state.state !== 'available') return;
    manual = true;
    autoUpdater.downloadUpdate().catch((error) => log(`Update download failed: ${error && error.message}`));
  }

  /** Marks the update as being installed. The caller stops the core, then calls quitAndInstall. */
  function installNow() {
    if (state.state !== 'ready') return false;
    set({ state: 'installing', message: `Installing Ignite ${state.version}…` });
    return true;
  }

  /** Ignite is quitting: put a downloaded update in place, but only when updates are on. */
  function installOnQuit() {
    return autoEnabled() && installNow();
  }

  function start() {
    timers.push(setTimeout(() => { if (autoEnabled()) check(false); }, FIRST_CHECK_MS));
    timers.push(setInterval(() => { if (autoEnabled()) check(false); }, CHECK_EVERY_MS));
  }

  function stop() {
    for (const timer of timers) {
      clearTimeout(timer);
      clearInterval(timer);
    }
    timers = [];
  }

  return { start, stop, check, download, installNow, installOnQuit, get state() { return state; } };
}

/** The release's notes as plain text. electron-updater gives the GitHub release body, which may be a string or a list. */
function notesText(notes) {
  if (Array.isArray(notes)) return notes.map((n) => (n && n.note) || '').join('\n\n').trim();
  return typeof notes === 'string' ? notes.replace(/<[^>]*>/g, '').trim() : '';
}

module.exports = { createUpdater, notesText, FIRST_CHECK_MS, CHECK_EVERY_MS };
