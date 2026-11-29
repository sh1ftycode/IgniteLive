import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const security = require('../main/security.js');
const validate = require('../main/validate.js');
const { SseParser } = require('../main/sse.js');
const { launchCommand } = require('../main/backend.js');

test('the TikTok access button opens exactly the supplied page', () => {
  assert.equal(
    security.externalUrl('tiktok_access'),
    'https://tiktok.com/falcon/live_g/live_access_pc_apply/result/index.html?id=GL6399433079641606942&lang=en-US',
  );
  assert.ok(security.isOpenableUrl(security.externalUrl('tiktok_access')));
});

test('the renderer can only name links, never supply addresses', () => {
  assert.equal(security.externalUrl('https://evil.example'), null);
  assert.equal(security.externalUrl('__proto__'), null);
  assert.equal(security.externalUrl('constructor'), null);
});

test('only safe addresses are opened in the browser', () => {
  assert.ok(security.isOpenableUrl('https://example.com/a?b=1'));
  assert.ok(security.isOpenableUrl('http://localhost:17845/overlay/chat?token=x'));
  const bad = ['javascript:alert(1)', 'file:///c:/windows/system32', 'http://example.com', 'https://user:pw@example.com',
    'ftp://x', '', null, 5, 'https://' + 'a'.repeat(3000)];
  for (const value of bad) assert.equal(security.isOpenableUrl(value), false, String(value).slice(0, 40));
});

test('navigation is limited to the apps own files', () => {
  const dir = path.resolve('renderer');
  const inside = pathToFileURL(path.join(dir, 'index.html')).href; // Works on every system's path format.
  assert.ok(security.isAppUrl(inside, dir));
  assert.equal(security.isAppUrl('https://example.com', dir), false);
  assert.equal(security.isAppUrl('file:///c:/windows/win.ini', dir), false);
  assert.equal(security.isAppUrl('not a url', dir), false);
});

test('the content policy allows no remote scripts or connections', () => {
  const csp = security.contentSecurityPolicy();
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /connect-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline/);
});

test('requests are validated before anything acts on them', () => {
  assert.deepEqual(validate.request({ name: 'panic', args: {} }), { name: 'panic', args: {} });
  assert.deepEqual(validate.request({ name: 'set_volume' }), { name: 'set_volume', args: {} });
  const bad = [null, 'x', { name: 'Panic' }, { name: '../x' }, { name: 'a'.repeat(80) }, { name: 'ok', args: [] },
    { name: 'ok', args: 'x' }, { name: 'ok', args: { f() {} } }, { name: 'ok', args: { x: 'y'.repeat(70000) } }];
  for (const value of bad) assert.throws(() => validate.request(value), validate.InvalidMessage);
});

test('setting changes need plain data and sane names', () => {
  assert.deepEqual(validate.settingsChange({ values: { volume: 3 } }), { values: { volume: 3 } });
  const bad = [{ values: {} }, { values: [] }, { values: { 'bad key': 1 } }, null, { values: { a: Infinity } }];
  for (const value of bad) assert.throws(() => validate.settingsChange(value), validate.InvalidMessage);
  assert.throws(() => validate.settingsChange(JSON.parse('{"values":{"__proto__":{"a":1}}}')), validate.InvalidMessage);
});

test('only known interface preferences are stored', () => {
  assert.equal(validate.pref('keywords', ['a']).length, 1);
  assert.throws(() => validate.pref('anything_else', 1), validate.InvalidMessage);
  assert.throws(() => validate.prefKey('constructor'), validate.InvalidMessage);
});

test('the event stream parser handles split chunks, comments and bad data', () => {
  const got = [];
  const parser = new SseParser((message) => got.push(message));
  parser.push('data: {"t":"a"}\n\n: keep-alive\n\ndata: {"t"');
  parser.push(':"b"}\n\ndata: not json\n\n');
  parser.push('data: {"t":"c"}\r\n\r\n');
  assert.deepEqual(got, [{ t: 'a' }, { t: 'b' }, { t: 'c' }]);
});

test('the core is launched from the packed folder, or the repository when developing', () => {
  const packed = launchCommand({ packaged: true, resourcesPath: path.join('C:', 'app', 'resources'), repoRoot: 'x', env: {}, platform: 'win32' });
  assert.match(packed.command, /backend[\\/]ignite-host\.exe$/);
  const dev = launchCommand({ packaged: false, resourcesPath: '', repoRoot: path.resolve('..'), env: { IGNITE_PYTHON: process.execPath }, platform: 'win32' });
  assert.equal(dev.command, process.execPath);
  assert.deepEqual(dev.args, ['-m', 'ignite_live.bridge']);
  assert.match(dev.extraEnv.PYTHONPATH, /src$/);
});

test('the page policy lets the window play its voice (blob audio)', () => {
  const policy = security.contentSecurityPolicy();
  assert.match(policy, /media-src blob:/);
  assert.match(policy, /default-src 'none'/);
});
