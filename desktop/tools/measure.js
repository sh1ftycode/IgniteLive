'use strict';
// Developer tool: measures the running app instead of assuming. Prints start-up time, memory, how many page elements a
// long chat costs, and whether moving between pages leaks.   npx electron tools/measure.js

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1'; // Never sign in as the real user, and never sync anything from a test run.

const started = Date.now();
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-measure-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'), JSON.stringify({ overlay_port: 17998, setup_done: true }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function memory() {
  const metrics = app.getAppMetrics();
  const mb = (kb) => Math.round(kb / 1024);
  return {
    total_mb: mb(metrics.reduce((sum, m) => sum + m.memory.workingSetSize, 0)),
    by_process: Object.fromEntries(metrics.map((m) => [`${m.type}-${m.pid}`, mb(m.memory.workingSetSize)])),
  };
}

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    const run = (code) => win.webContents.executeJavaScript(code);
    try {
      await run('new Promise((r) => { const t = setInterval(() => { if (document.querySelector(".nav")) { clearInterval(t); r(); } }, 50); })');
      console.log(`interface drawn after ${Date.now() - started} ms`);
      await wait(4000);
      console.log('idle memory', JSON.stringify(memory()));

      await run("location.hash = 'chat'");
      await wait(800);
      const N = 1500;
      const t0 = Date.now();
      await run(`(async () => { for (let i = 0; i < ${N}; i++) await window.ignite.command('simulate', { kind: 'comment', user: 'Viewer ' + (i % 50), text: 'Message number ' + i }); })()`);
      await wait(1500);
      console.log(`sent ${N} chat messages in ${Date.now() - t0} ms`);
      const stats = await run('({ rows: document.querySelectorAll(".chat-row").length, nodes: document.querySelectorAll("*").length, kept: document.querySelector(".vlist .spacer").style.height })');
      console.log('chat page after the flood', JSON.stringify(stats));

      const pages = ['overview', 'stream', 'chat', 'alerts', 'overlays', 'analytics', 'integrations', 'preferences', 'account'];
      await run("location.hash = 'overview'");
      await wait(500);
      const before = await run('({ nodes: document.querySelectorAll("*").length, heap: performance.memory.usedJSHeapSize })');
      for (let round = 0; round < 8; round += 1) {
        for (const page of pages) { await run(`location.hash = ${JSON.stringify(page)}`); await wait(120); }
      }
      await run("location.hash = 'overview'");
      await wait(800);
      const after = await run('({ nodes: document.querySelectorAll("*").length, heap: performance.memory.usedJSHeapSize })');
      console.log(`after ${8 * pages.length} page changes: elements ${before.nodes} -> ${after.nodes}, JS heap ${Math.round(before.heap / 1024)} -> ${Math.round(after.heap / 1024)} KB`);
      console.log('final memory', JSON.stringify(memory()));
    } catch (error) {
      console.log('measure failed', error);
    }
    app.quit();
  });
});

require('../main/main.js');
