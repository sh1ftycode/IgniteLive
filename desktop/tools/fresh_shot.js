'use strict';
// Developer tool: starts Ignite the way a fresh install does (no settings, no account) and saves a screenshot.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1';
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-fresh-'));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const out = path.join(process.env.CHECK_SHOT || os.tmpdir(), process.env.CHECK_NAME || 'fresh-install.png');

app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      for (let i = 0; i < 80; i++) {
        if (await win.webContents.executeJavaScript("document.querySelectorAll('.nav a').length > 0")) break;
        await wait(500);
      }
      await wait(5000);
      const image = await win.webContents.capturePage();
      fs.writeFileSync(out, image.toPNG());
      console.log('saved', out);
    } catch (error) {
      console.log('capture failed:', error.message);
    } finally {
      app.exit(0);
    }
  });
});

require('../main/main.js');
