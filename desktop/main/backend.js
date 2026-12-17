'use strict';
// Starts Ignite's core (Python) once, keeps it running, and stops it when the app quits.

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const READY = /^IGNITE_BRIDGE_READY (\d+)\s*$/;
const SHOW = 'IGNITE_SHOW';
const ALREADY_RUNNING = 3; // The core's exit code when another Ignite is already running.
const MAX_RESTARTS = 5; // In a row without a clean minute between.
const STABLE_MS = 60_000;
const STOP_WAIT_MS = 8000;

/** How to launch the core: the one packed with the app, or Python from the repository when developing. */
function launchCommand({ packaged, resourcesPath, repoRoot, env = process.env, platform = process.platform }) {
  if (env.IGNITE_HOST) return { command: env.IGNITE_HOST, args: [], cwd: undefined, extraEnv: {} };
  if (packaged) {
    const exe = path.join(resourcesPath, 'backend', platform === 'win32' ? 'ignite-host.exe' : 'ignite-host');
    return { command: exe, args: [], cwd: path.dirname(exe), extraEnv: {} };
  }
  const candidates = [
    env.IGNITE_PYTHON,
    ...(platform === 'win32' // A Windows venv in the same checkout must not run elsewhere (through Wine, say).
      ? [path.join(repoRoot, '.venv-win', 'Scripts', 'python.exe'), path.join(repoRoot, '.venv', 'Scripts', 'python.exe')]
      : [path.join(repoRoot, '.venv', 'bin', 'python')]),
  ].filter(Boolean);
  const python = candidates.find((p) => fs.existsSync(p)) || (platform === 'win32' ? 'python' : 'python3');
  return {
    command: python,
    args: ['-m', 'ignite_live.bridge'],
    cwd: repoRoot,
    extraEnv: { PYTHONPATH: path.join(repoRoot, 'src'), PYTHONUTF8: '1', ...mainServer(repoRoot, env) },
  };
}

/**
 * Running from the repository there is no packaged config, so the account server comes from the same file the build
 * uses (packaging/bundled_config.json, kept out of git). Without it, Ignite simply has no account features.
 */
function mainServer(repoRoot, env) {
  // The developer tools set IGNITE_NO_ACCOUNT so a test run never signs in as you and never syncs test data.
  if (env.IGNITE_MAIN_SERVER || env.IGNITE_NO_ACCOUNT) return {};
  try {
    const url = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packaging', 'bundled_config.json'), 'utf8')).main_server;
    return typeof url === 'string' && url ? { IGNITE_MAIN_SERVER: url } : {};
  } catch {
    return {}; // No file: developing without the account server.
  }
}

class Backend extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.token = crypto.randomBytes(32).toString('base64url');
    this.child = null;
    this.port = 0;
    this.stopping = false;
    this.restarts = 0;
    this.startedAt = 0;
    this.tail = [];
  }

  start() {
    const { command, args, cwd, extraEnv } = launchCommand({ ...this.options, env: process.env }); // options.env is the services' env.
    const serviceEnv = this.options.env ? this.options.env() : {}; // Services in this app the core uses (TikTok chat).
    this.emit('state', { state: this.restarts ? 'restarting' : 'starting' });
    let child;
    try {
      child = spawn(command, args, {
        cwd,
        env: { ...process.env, ...extraEnv, ...serviceEnv, IGNITE_BRIDGE_TOKEN: this.token },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      this.emit('state', { state: 'failed', reason: 'start' });
      this.emit('log', `could not start the core: ${error.message}`);
      return;
    }
    this.child = child;
    this.port = 0;
    this.startedAt = Date.now();
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        if (line === SHOW) this.emit('show');
        const ready = READY.exec(line);
        if (ready && !this.port) {
          this.port = Number(ready[1]);
          this.emit('ready', { port: this.port, token: this.token });
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      this.tail = [...this.tail, ...chunk.split(/\r?\n/).filter(Boolean)].slice(-30);
    });
    child.on('error', (error) => {
      this.emit('log', `core error: ${error.message}`);
    });
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      this.child = null;
      this.port = 0;
      if (this.stopping) {
        this.emit('state', { state: 'stopped' });
        return;
      }
      if (code === ALREADY_RUNNING) {
        this.emit('already-running');
        return;
      }
      this.emit('log', `core exited (code ${code}, signal ${signal})\n${this.tail.join('\n')}`);
      this.afterCrash();
    });
  }

  afterCrash() {
    if (Date.now() - this.startedAt > STABLE_MS) this.restarts = 0;
    if (this.restarts >= MAX_RESTARTS) {
      this.emit('state', { state: 'failed', reason: 'crashed' });
      return;
    }
    const wait = Math.min(15_000, 500 * 2 ** this.restarts);
    this.restarts += 1;
    this.emit('state', { state: 'restarting', inMs: wait });
    this.timer = setTimeout(() => {
      if (!this.stopping) this.start();
    }, wait);
  }

  /** Try again by hand after it gave up. */
  retry() {
    if (this.child || this.stopping) return;
    this.restarts = 0;
    this.start();
  }

  /** Close its input (its cue to quit cleanly); kill it only if it hasn't gone after a while. */
  async stop() {
    this.stopping = true;
    clearTimeout(this.timer);
    const child = this.child;
    if (!child) return;
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill();
        resolve();
      }, STOP_WAIT_MS);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        child.stdin.end();
      } catch {
        child.kill();
      }
    });
  }
}

module.exports = { Backend, launchCommand };
