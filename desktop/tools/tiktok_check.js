'use strict';
// Developer tool: starts the app with a TikTok username and reports what the TikTok connection says.
//   npx electron tools/tiktok_check.js <username>

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1';
const username = process.argv[2] || 'tiktok';
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-tt-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'),
  JSON.stringify({ overlay_port: 17988, setup_done: true, tiktok_username: username }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    await wait(40000);
    const log = fs.readFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'logs', 'ignite.log'), 'utf8');
    console.log(log.split('\n').filter((l) => /tiktok|TikTok/i.test(l)).slice(-12).join('\n'));
    app.exit(0);
  });
});

require('../main/main.js');
