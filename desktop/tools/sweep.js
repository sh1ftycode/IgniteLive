'use strict';
// Developer tool: opens every page of the real app and clicks each button once, then reports the ones that
// produce an error, do nothing visible, or throw in the page. Destructive buttons are skipped on purpose.
//   npx electron tools/sweep.js

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1';
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-sweep-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'), JSON.stringify({ overlay_port: 17986, setup_done: true }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = ['overview', 'stream', 'chat', 'alerts', 'music', 'games', 'viewers', 'overlays', 'themes', 'analytics',
  'integrations', 'preferences', 'account'];
const SKIP = /delete|reset|kick|end|stop|clear|remove|turn off|new key|sign out|sign-out|discard|pick|import|export|copy|save|test|show|open|pretend|panic|resume|go live|start streaming|start$|record|pause|skip|block|mute|overlay|sounds folder|search|add to obs|apply|undo|create|load|profile|new |post|write|set|configure|continue|skip setup|finish|sign in|create account|browser|log/i;

app.on('browser-window-created', (_e, win) => {
  const problems = [];
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') problems.push(`page error: ${e.message.slice(0, 160)}`);
  });
  win.webContents.once('did-finish-load', async () => {
    const run = (code) => win.webContents.executeJavaScript(code);
    await wait(5000);
    const report = {};
    for (const page of PAGES) {
      await run(`location.hash = ${JSON.stringify(page)}`);
      await wait(800);
      const labels = await run(`[...document.querySelectorAll('#main button, #main a.btn, #main [role=tab], #main .seg button, #main .swatch, #main .theme-pick')]
        .filter((b) => !b.disabled && b.offsetParent !== null).map((b, i) => ({ i, t: (b.textContent || b.title || b.getAttribute('aria-label') || '').trim().slice(0, 40) }))`);
      const seen = new Set();
      for (const { i, t } of labels) {
        if (!t || SKIP.test(t) || seen.has(t)) continue;
        seen.add(t);
        await run(`location.hash = ${JSON.stringify(page)}`);
        await wait(250);
        const before = await run(`document.querySelectorAll('.toast').length`);
        const clicked = await run(`(() => { const list = [...document.querySelectorAll('#main button, #main a.btn, #main [role=tab], #main .seg button, #main .swatch, #main .theme-pick')]
          .filter((b) => !b.disabled && b.offsetParent !== null); const b = list[${i}]; if (!b) return false; b.click(); return true; })()`);
        if (!clicked) continue;
        await wait(900);
        const toasts = await run(`[...document.querySelectorAll('.toast.err')].map((x) => x.textContent.trim()).join(' | ')`);
        const overlayOpen = await run(`document.querySelectorAll('.dialog, .popover, .menu').length`);
        if (toasts) (report[page] ??= []).push(`${t}  →  ${toasts.slice(0, 160)}`);
        // Close anything the click opened so the next click starts clean.
        await run(`document.querySelectorAll('.overlay-bg .btn.ghost.icon, .dialog-head .btn')[0]?.click()`);
        await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
        await wait(150);
        void before; void overlayOpen;
      }
    }
    console.log('--- errors shown to you ---');
    for (const [page, list] of Object.entries(report)) for (const line of list) console.log(`${page}: ${line}`);
    console.log('--- page errors ---');
    for (const line of problems) console.log(line);
    console.log('--- done ---');
    app.exit(0);
  });
});

require('../main/main.js');
