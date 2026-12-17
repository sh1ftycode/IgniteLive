'use strict';
// The only door between the window and the rest of the computer: a short list of things the interface may ask for.

const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('ignite:events', (_event, batch) => {
  for (const listener of listeners) {
    try {
      listener(batch);
    } catch {
      /* one listener's mistake must not stop the others */
    }
  }
});

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload);

contextBridge.exposeInMainWorld('ignite', Object.freeze({
  /** The whole current state. */
  state: () => invoke('ignite:state'),
  /** One of Ignite's commands (see the local API's list): {name, args}. */
  command: (name, args = {}) => invoke('ignite:command', { name, args }),
  /** A request to the core that isn't a command (sign in, stream key, …): {name, args}. */
  call: (name, args = {}) => invoke('ignite:call', { name, args }),
  /** Ask for something too big or too slow to keep in the state (viewers, voices, a stream report). */
  query: (name, args = {}) => invoke('ignite:query', { name, args }),
  saveSettings: (values) => invoke('ignite:settings', { values }),
  copy: (text) => invoke('ignite:copy', text),
  /** A named link ('tiktok_access') or {overlay: page}: the address itself is chosen in the main process. */
  openExternal: (target) => invoke('ignite:external', target),
  getPref: (key) => invoke('ignite:prefs-get', key),
  setPref: (key, value) => invoke('ignite:prefs-set', { key, value }),
  setLook: (look) => invoke('ignite:look', look),
  /** Opens the system's file picker and, if you choose one, sends the picture to Ignite as the dashboard background. */
  pickBackground: () => invoke('ignite:pick-background'),
  /** The floating chat window: open it from the main window, close or lock it from itself. */
  openPopout: () => invoke('ignite:popout-open'),
  closePopout: () => invoke('ignite:popout-close'),
  setPopoutLocked: (locked) => invoke('ignite:popout-lock', locked),
  info: () => invoke('ignite:info'),
  retryCore: () => invoke('ignite:retry-core'),
  /** TikTok chat from TikTok's own page, signed in as you: 'status', 'sign-in' or 'sign-out'. Resolves to whether you are signed in. */
  tiktokBrowser: (action) => invoke('ignite:tiktok-browser', action),
  /** Updates: 'check', 'download' (the Update button) or 'restart' (install the ready update now). */
  update: (action) => invoke('ignite:update', action),
  openLogs: () => invoke('ignite:open-logs'),
  /** Opens the feedback form on your Ignite account (only when this version has one). */
  openFeedback: () => invoke('ignite:feedback'),
  /** Saves text the user chose a place for (a rules file). Resolves to the file's name, or null when cancelled. */
  saveTextFile: (name, text) => invoke('ignite:save-text', { name, text }),
  /** Reads a file the user chose (at most 2 MB). Resolves to its text, or null when cancelled. */
  openTextFile: () => invoke('ignite:open-text'),
  /** Updates as they happen, in small batches. Returns a function that stops listening. */
  onEvents: (listener) => {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));
