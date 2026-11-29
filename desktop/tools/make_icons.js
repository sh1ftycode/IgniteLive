'use strict';
// Developer tool: draws the Ignite flame (violet, the same mark as the app's brand) on a dark tile and writes
// the icon files: the web server's PNG icons and the desktop app's icon.png and icon.ico.
// Run: electron tools/make_icons.js   (needs CHECK_ICON_ROOT = the repo root, default: this repo)
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const ROOT = process.env.CHECK_ICON_ROOT || path.resolve(__dirname, '..', '..');
const FLAME = 'M12.5 1c.6 3.6 6 6.3 6 12.3a6.5 6.5 0 0 1-13 0c0-2.3 1.1-4 2.6-5.3.2 2 1 3.2 2.3 3.8C10 7.5 10.6 3.8 12.5 1z';
const HIGHLIGHT = 'M12 14c1.3 1 2.3 2.2 2.3 3.6a2.3 2.3 0 0 1-4.6 0c0-1.4 1-2.6 2.3-3.6z';

// size: the tile's side in pixels. flameScale: how much of the tile the flame fills. round: corner radius share.
function tileSvg({ size, flameScale, round, background }) {
  const pad = (1 - flameScale) / 2;
  const flame = `translate(${size * pad} ${size * pad}) scale(${(size * flameScale) / 24})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<defs><linearGradient id="fl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c4b5fd"/><stop offset="1" stop-color="#6d28d9"/></linearGradient></defs>
${background ? `<rect width="${size}" height="${size}" rx="${size * round}" fill="#130e27"/>` : ''}
<g transform="${flame}"><path fill="url(#fl)" d="${FLAME}"/><path fill="#fff" fill-opacity=".35" d="${HIGHLIGHT}"/></g>
</svg>`;
}

const jobs = [
  { file: 'web/ignite_web/static/icons/apple-touch-icon.png', size: 180, flameScale: 0.7, round: 0.22, background: true },
  { file: 'web/ignite_web/static/icons/icon-192.png', size: 192, flameScale: 0.7, round: 0.22, background: true },
  { file: 'web/ignite_web/static/icons/icon-512.png', size: 512, flameScale: 0.7, round: 0.22, background: true },
  // Maskable: the system may crop the corners, so the flame sits well inside, and the tile is square.
  { file: 'web/ignite_web/static/icons/maskable-512.png', size: 512, flameScale: 0.5, round: 0, background: true },
  { file: 'desktop/build/icon.png', size: 512, flameScale: 0.7, round: 0.22, background: true },
];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 100, height: 100, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<html></html>');
  const render = (svg, size) => win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = ${size}; c.height = ${size};
      c.getContext('2d').drawImage(img, 0, 0, ${size}, ${size}); resolve(c.toDataURL('image/png')); };
    img.onerror = () => reject(new Error('svg did not load'));
    img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
  })`);

  for (const job of jobs) {
    const url = await render(tileSvg(job), job.size);
    fs.writeFileSync(path.join(ROOT, job.file), Buffer.from(url.split(',')[1], 'base64'));
    console.log('wrote', job.file);
  }

  // The .ico: one PNG per size inside a standard icon container.
  const frames = [];
  for (const size of ICO_SIZES) {
    const url = await render(tileSvg({ size, flameScale: 0.7, round: 0.22, background: true }), size);
    frames.push({ size, png: Buffer.from(url.split(',')[1], 'base64') });
  }
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const directory = Buffer.alloc(16 * frames.length);
  let offset = header.length + directory.length;
  frames.forEach((frame, i) => {
    const at = i * 16;
    directory.writeUInt8(frame.size === 256 ? 0 : frame.size, at);
    directory.writeUInt8(frame.size === 256 ? 0 : frame.size, at + 1);
    directory.writeUInt8(0, at + 2);
    directory.writeUInt8(0, at + 3);
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(frame.png.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += frame.png.length;
  });
  fs.writeFileSync(path.join(ROOT, 'desktop/build/icon.ico'), Buffer.concat([header, directory, ...frames.map((f) => f.png)]));
  console.log('wrote desktop/build/icon.ico');
  app.exit(0);
});
