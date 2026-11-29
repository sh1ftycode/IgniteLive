import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createUpdater, notesText } = require('../main/updater.js');

function fakeAutoUpdater() {
  const updater = new EventEmitter();
  updater.calls = [];
  updater.checkForUpdates = () => {
    updater.calls.push('check');
    return Promise.resolve();
  };
  updater.downloadUpdate = () => {
    updater.calls.push('download');
    return Promise.resolve();
  };
  return updater;
}

function setup({ auto = true } = {}) {
  const autoUpdater = fakeAutoUpdater();
  const states = [];
  const notices = [];
  const logs = [];
  const updater = createUpdater({
    autoUpdater,
    currentVersion: '1.9.4',
    autoEnabled: () => auto,
    onState: (state) => states.push(state),
    notify: (level, text) => notices.push([level, text]),
    log: (message) => logs.push(message),
  });
  return { autoUpdater, updater, states, notices, logs };
}

test('the updater never installs on its own when quitting (Ignite does it after the core stops)', () => {
  const { autoUpdater } = setup();
  assert.equal(autoUpdater.autoInstallOnAppQuit, false);
});

test('a background check that finds nothing says nothing', () => {
  const { autoUpdater, updater, notices } = setup();
  updater.check(false);
  assert.deepEqual(autoUpdater.calls, ['check']);
  assert.equal(autoUpdater.autoDownload, true);
  autoUpdater.emit('checking-for-update');
  autoUpdater.emit('update-not-available');
  assert.equal(updater.state.state, 'current');
  assert.deepEqual(notices, []);
});

test('a check the user asked for always reports the outcome', () => {
  const { autoUpdater, updater, notices } = setup();
  updater.check(true);
  autoUpdater.emit('update-not-available');
  assert.deepEqual(notices, [['info', 'Ignite 1.9.4 is the latest version.']]);
});

test('with updates off, a new version is announced and waits for the Update button', () => {
  const { autoUpdater, updater, notices } = setup({ auto: false });
  updater.check(false);
  assert.equal(autoUpdater.autoDownload, false);
  autoUpdater.emit('update-available', { version: '1.9.5', releaseNotes: '<p>Better overlays</p>' });
  assert.equal(updater.state.state, 'available');
  assert.equal(updater.state.notes, 'Better overlays');
  assert.deepEqual(notices, [['info', 'Ignite 1.9.5 is out.']]);
  updater.download();
  assert.deepEqual(autoUpdater.calls, ['check', 'download']);
});

test('download progress reaches the window only when the whole percent changes', () => {
  const { autoUpdater, updater, states } = setup();
  autoUpdater.emit('update-available', { version: '1.9.5' });
  autoUpdater.emit('download-progress', { percent: 10.2 });
  autoUpdater.emit('download-progress', { percent: 10.4 });
  autoUpdater.emit('download-progress', { percent: 11.1 });
  const downloading = states.filter((s) => s.state === 'downloading');
  assert.deepEqual(downloading.map((s) => s.percent), [10, 11]);
  assert.equal(updater.state.message, 'Downloading Ignite 1.9.5…');
});

test('a ready update installs on quit only when updates are on', () => {
  const on = setup({ auto: true });
  on.autoUpdater.emit('update-downloaded', { version: '1.9.5' });
  assert.equal(on.updater.state.message, 'Ignite 1.9.5 is ready. It installs when you quit Ignite.');
  assert.equal(on.updater.installOnQuit(), true);
  assert.equal(on.updater.state.state, 'installing');

  const off = setup({ auto: false });
  off.autoUpdater.emit('update-downloaded', { version: '1.9.5' });
  assert.equal(off.updater.installOnQuit(), false);
  assert.equal(off.updater.state.state, 'ready');
  assert.equal(off.updater.installNow(), true);
});

test('nothing installs before a download is ready', () => {
  const { updater } = setup();
  assert.equal(updater.installNow(), false);
  assert.equal(updater.installOnQuit(), false);
});

test('a failed download goes back to available, with plain words', () => {
  const { autoUpdater, updater, notices, logs } = setup({ auto: false });
  autoUpdater.emit('update-available', { version: '1.9.5' });
  updater.download();
  autoUpdater.emit('download-progress', { percent: 40 });
  autoUpdater.emit('error', new Error('getaddrinfo ENOTFOUND internal.example'));
  assert.equal(updater.state.state, 'available');
  assert.equal(updater.state.message, 'Ignite 1.9.5 is out, but the download failed. Ignite tries again later.');
  assert.ok(!notices.at(-1)[1].includes('ENOTFOUND'), 'the window never shows the raw error');
  assert.ok(logs.some((line) => line.includes('ENOTFOUND')), 'the log keeps the detail');
});

test('a failed check says so without the raw error', () => {
  const { autoUpdater, updater, notices } = setup();
  updater.check(true);
  autoUpdater.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  assert.equal(updater.state.state, 'error');
  assert.equal(updater.state.message, "Couldn't check for updates right now.");
  assert.deepEqual(notices, [['error', "Couldn't check for updates right now."]]);
});

test('a check is ignored while one is running or a download is going', () => {
  const { autoUpdater, updater } = setup();
  updater.check(true);
  autoUpdater.emit('checking-for-update');
  updater.check(true);
  assert.deepEqual(autoUpdater.calls, ['check']);
  autoUpdater.emit('update-available', { version: '1.9.5' });
  autoUpdater.emit('download-progress', { percent: 5 });
  updater.check(true);
  assert.deepEqual(autoUpdater.calls, ['check']);
});

test('the Update button only downloads a version that is out', () => {
  const { autoUpdater, updater } = setup();
  updater.download();
  assert.deepEqual(autoUpdater.calls, []);
});

test('release notes become plain text', () => {
  assert.equal(notesText('<h2>1.9.5</h2><p>Fixed</p>'), '1.9.5Fixed');
  assert.equal(notesText([{ version: '1.9.5', note: 'A' }, { version: '1.9.4', note: 'B' }]), 'A\n\nB');
  assert.equal(notesText(null), '');
});
