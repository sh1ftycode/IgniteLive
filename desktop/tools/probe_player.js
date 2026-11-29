'use strict';
// Developer tool: reports where the music player sits on the Music page and on another page.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1';
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-probe-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'),
  JSON.stringify({ overlay_port: 17985, setup_done: true, music_in_app: true }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    const run = (code) => win.webContents.executeJavaScript(code);
    const report = `(() => {
      const box = document.getElementById('player');
      const dock = document.querySelector('.player-dock');
      const slot = document.querySelector('.player-slot');
      const r = (el) => el ? JSON.stringify(el.getBoundingClientRect()) : 'none';
      return JSON.stringify({ boxes: document.querySelectorAll('#player').length, boxHidden: box && box.hidden,
        box: r(box), dockHidden: dock && dock.hidden, dock: r(dock), slot: r(slot), hash: location.hash });
    })()`;
    await wait(5000);
    await run("location.hash = 'music'"); await wait(1500);
    console.log('music page:', await run(report));
    await run("location.hash = 'overview'"); await wait(1500);
    console.log('overview:', await run(report));
    app.exit(0);
  });
});

require('../main/main.js');
