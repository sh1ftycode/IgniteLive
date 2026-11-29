'use strict';
// Developer tool: screenshots the public site (index.html at the repo root) at desktop and phone widths.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const out = process.env.CHECK_SHOT || require('node:os').tmpdir();
const file = process.env.CHECK_PAGE || path.resolve(__dirname, '..', '..', 'index.html');
const url = process.env.CHECK_PAGE ? 'file:///' + file.split(path.sep).join('/') : encodeURI('file:///' + file.split(path.sep).join('/'));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 900, show: false, webPreferences: { sandbox: true } });
  for (const [width, height, name] of [[1280, 900, 'site-desktop.png'], [390, 844, 'site-phone.png']]) {
    win.setSize(width, height);
    await win.loadURL(url);
    await new Promise((resolve) => setTimeout(resolve, 800));
    const overflow = await win.webContents.executeJavaScript('document.documentElement.scrollWidth > window.innerWidth');
    console.log(name, 'horizontal overflow:', overflow);
    fs.writeFileSync(path.join(out, name), (await win.webContents.capturePage()).toPNG());
  }
  win.destroy();
  app.exit(0);
});
