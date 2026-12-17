'use strict';
// Developer tool, not part of the app: runs the real app, visits every page and saves a screenshot of each.
//   npx electron tools/capture.js <output folder>
// Needs the Python core to start (it uses the repository's own virtual environment).

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1'; // Never sign in as the real user, and never sync anything from a test run.

const out = process.argv[2];
if (!out) throw new Error('Give an output folder.');
fs.mkdirSync(out, { recursive: true });
process.env.IGNITE_CONFIG_DIR = process.env.IGNITE_CONFIG_DIR || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ignite-capture-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'), JSON.stringify({ overlay_port: 17999, music_in_app: true }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));
if (process.env.NARROW) {
  fs.mkdirSync(path.join(process.env.IGNITE_CONFIG_DIR, 'electron'), { recursive: true });
  fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'electron', 'window.json'), JSON.stringify({ width: 927, height: 1035 }));
}
// Screenshots of a see-through window come out garbled, so they are taken with the solid look unless GLASS=1.
if (!process.env.GLASS) {
  fs.mkdirSync(path.join(process.env.IGNITE_CONFIG_DIR, 'electron'), { recursive: true });
  fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'electron', 'prefs.json'), JSON.stringify({ look: 'classic' }));
}

const pages = ['setup', 'home', 'chat', 'viewers', 'music', 'overlays', 'alerts', 'alerts-editor', 'themes', 'integrations', 'preferences', 'account', 'games', 'analytics'];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.on('browser-window-created', (_event, win) => {
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error' || e.level === 'warning') console.log(`[renderer ${e.level}] ${e.message} (${e.sourceId}:${e.lineNumber})`);
  });
  win.webContents.once('did-finish-load', async () => {
    try {
      await wait(4000); // The core takes a few seconds to start.
      for (const page of pages) {
        if (page === 'chat') {
          for (let i = 1; i <= 6; i += 1) {
            await win.webContents.executeJavaScript(`window.ignite.command('simulate', { kind: 'comment', user: 'Viewer ${i}', text: 'Hello from viewer ${i}, this is a test message.', platform: ['tiktok', 'twitch', 'youtube'][${i} % 3] })`);
          }
          await win.webContents.executeJavaScript(`window.ignite.command('simulate', { kind: 'gift', user: 'Big Fan', gift: 'Rose', count: 5, diamonds: 1 })`);
          for (const [count, streaking] of [[7, true], [10, true], [24, false]]) { // A combo: one line that counts up.
            await win.webContents.executeJavaScript(`window.ignite.command('simulate', { kind: 'gift', user: 'Swiper', gift: 'GOAT', count: ${count}, diamonds: 1, streaking: ${streaking} })`);
          }
        }
        if (page === 'alerts-editor') {
          const opened = await win.webContents.executeJavaScript("(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('New rule')); if (b) { b.click(); return 'ok'; } return [...document.querySelectorAll('button')].map((x) => x.textContent).join(' | '); })()");
          if (opened !== 'ok') console.log('no New rule button; buttons were:', opened);
        } else {
          await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(page)}`);
        }
        await wait(1200);
        win.webContents.invalidate();
        await win.webContents.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
        await wait(400);
        const image = await win.webContents.capturePage();
        fs.writeFileSync(path.join(out, `${page}.png`), image.toPNG());
        if (page === 'alerts-editor') {
          await win.webContents.executeJavaScript("(() => { const b = [...document.querySelectorAll('.dialog button')].find((x) => /Create rule|Save rule/.test(x.textContent)); if (b) b.click(); })()");
          await wait(800);
          console.log('rules after save:', await win.webContents.executeJavaScript('document.querySelectorAll(".list-row").length'));
        }
        console.log('captured', page, await win.webContents.executeJavaScript("location.hash + ' | ' + (document.querySelector('#main h1')||{}).textContent"));
      }
    } catch (error) {
      console.log('capture failed', error);
    }
    app.quit();
  });
});

require('../main/main.js');
