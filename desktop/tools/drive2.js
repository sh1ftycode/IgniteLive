'use strict';
// Developer tool: drives the chat pop-out and the Themes page's new cards in the real app.
//   npx electron tools/drive2.js [screenshot folder]

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1';
const shots = process.argv[2];
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-drive2-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'), JSON.stringify({ overlay_port: 17989, setup_done: true }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));
if (shots) fs.mkdirSync(shots, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;

function check(what, got, want) {
  const ok = String(got) === String(want);
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`}`);
}

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') { failures += 1; console.log(`FAIL renderer error (${win.getTitle()}): ${e.message}`); }
  });
  win.webContents.once('did-finish-load', async () => {
    if (win.getTitle() !== 'Ignite') return; // Only drive the main window; the pop-out is driven once it opens.
    const run = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name, target = win) => {
      if (!shots) return;
      await wait(400);
      fs.writeFileSync(path.join(shots, `${name}.png`), (await target.webContents.capturePage()).toPNG());
    };
    try {
      await wait(5000);

      // The chat pop-out.
      await run("location.hash = 'chat'"); await wait(900);
      await run("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Pop-out chat')).click()");
      await wait(1500);
      let pop = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Ignite Chat');
      check('pop-out window opened', !!pop, 'true');
      if (pop) {
        await shot('popout', pop);
        check('pop-out shows the chat list', await pop.webContents.executeJavaScript("!!document.querySelector('.popout-list')"), 'true');
        await pop.webContents.executeJavaScript("document.querySelector('.popout-lock').click()");
        await wait(500);
        check('pop-out locked', await pop.webContents.executeJavaScript("document.getElementById('popout').classList.contains('locked')"), 'true');
        await pop.webContents.executeJavaScript("document.querySelector('.popout-lock').click()"); // Unlock so Close is clickable again.
        await wait(300);
        await pop.webContents.executeJavaScript("document.querySelector('.popout-icon-btn[aria-label=\"Close\"]').click()");
        await wait(500);
        check('pop-out window closed', BrowserWindow.getAllWindows().some((w) => w.getTitle() === 'Ignite Chat'), 'false');
      }

      // Themes: overlay appearance override + dashboard background.
      await run("location.hash = 'themes'"); await wait(900);
      await run("(() => { const i = [...document.querySelectorAll('input[type=color]')][0]; i.value = '#ff00ff'; i.dispatchEvent(new Event('change')); })()");
      await wait(900);
      check('overlay accent override saved', await run("document.body.textContent.includes('Reset')"), 'true');
      await shot('themes-appearance');
      await run("[...document.querySelectorAll('.bg-swatch')][1].click()"); // Sunset preset.
      await wait(900);
      check('background became active', await run("document.body.classList.contains('has-background')"), 'true');
      check('dashboard-bg has an image', await run("getComputedStyle(document.getElementById('dashboard-bg')).backgroundImage !== 'none'"), 'true');
      await shot('themes-background');
      await run("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Turn off the background'))?.click()");
      await wait(700);
      check('background removed', await run("document.body.classList.contains('has-background')"), 'false');
    } catch (error) {
      failures += 1;
      console.log('FAIL exception:', error.stack || error.message);
    }
    console.log(failures ? `\n${failures} problem(s)` : '\nall good');
    app.exit(failures ? 1 : 0);
  });
});

require('../main/main.js');
