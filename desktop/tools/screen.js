'use strict';
// Developer tool: a real screenshot of the window as the desktop shows it, so system transparency is visible.
//   npx electron tools/screen.js <output.png>   (Windows)

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1'; // Never sign in as the real user, and never sync anything from a test run.

const out = process.argv[2];
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-screen-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'), JSON.stringify({ overlay_port: 17994, setup_done: true, music_in_app: true }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    await new Promise((r) => setTimeout(r, 5000));
    win.focus();
    const b = win.getBounds();
    const script = `Add-Type -AssemblyName System.Drawing; $bmp = New-Object System.Drawing.Bitmap ${b.width}, ${b.height}; `
      + `$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(${b.x}, ${b.y}, 0, 0, $bmp.Size); $bmp.Save('${out}')`;
    execFileSync('powershell', ['-NoProfile', '-Command', script]);
    app.quit();
  });
});

require('../main/main.js');
