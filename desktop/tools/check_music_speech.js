'use strict';
// Developer tool: checks the Music page player box and the voice path in the real window.
// Starts Ignite with its own temporary settings, waits for the core, prints the player box against its slot,
// then asks the core to "Try the voice" and reports what the window's speech engine received.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1';
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-check-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'),
  JSON.stringify({ overlay_port: 17986, setup_done: true, music_in_app: true, tts_enabled: true, tts_provider: process.env.CHECK_PROVIDER || 'system' }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, message) => {
    if (/speech|voice|player/i.test(message)) console.log('[renderer]', message);
  });
  win.webContents.once('did-finish-load', async () => {
    const run = (code) => win.webContents.executeJavaScript(code);
    try {
      // Core ready: the nav is painted and the state has arrived.
      for (let i = 0; i < 60; i++) {
        if (await run("document.querySelectorAll('.nav a').length > 0 && !!window.ignite")) break;
        await wait(500);
      }
      await wait(4000);
      await run(`window.__spoken = []; const orig = speechSynthesis.speak.bind(speechSynthesis);
        speechSynthesis.speak = (u) => { window.__spoken.push(u.text); return orig(u); };
        window.__media = []; const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () { const p = play.call(this); window.__media.push('play:' + this.src.slice(0, 20));
          this.addEventListener('ended', () => window.__media.push('ended')); this.addEventListener('error', () => window.__media.push('error ' + (this.error && this.error.code)));
          return p.then(() => window.__media.push('started'), (e) => { window.__media.push('rejected ' + e.name); throw e; }); }; null;`);
      console.log('voices in window:', await run('speechSynthesis.getVoices().length'));
      const result = await run(`window.ignite.call('test_tts', { text: 'Speech check.' }).then(() => 'sent', (e) => 'failed: ' + e.message)`);
      console.log('test_tts:', result);
      await wait(4000);
      const logFile = path.join(process.env.IGNITE_CONFIG_DIR, 'logs', 'ignite.log');
      const lines = fs.readFileSync(logFile, 'utf8').split(/\r?\n/).filter((l) => /voice|speech|tts|Speaking|fail/i.test(l));
      console.log('core log tail:', lines.slice(-6).join(' | '));
      console.log('spoken in window:', await run('JSON.stringify(window.__spoken)'));
      console.log('media:', await run('JSON.stringify(window.__media)'));
      console.log('speaking now:', await run('speechSynthesis.speaking'));

      await run("location.hash = 'music'");
      await wait(2000);
      const box = await run(`(() => {
        const b = document.getElementById('player');
        const s = document.querySelector('.player-slot');
        const r = (el) => el ? el.getBoundingClientRect() : null;
        const f = (x) => x ? { x: Math.round(x.left), y: Math.round(x.top), w: Math.round(x.width), h: Math.round(x.height) } : null;
        return JSON.stringify({ box: f(r(b)), boxHidden: b && b.hidden, slot: f(r(s)), iframe: b && !!b.querySelector('iframe'),
          src: b && b.querySelector('iframe') ? b.querySelector('iframe').src : '' });
      })()`);
      console.log('music page player:', box);
      await wait(3000);
      const shot = await win.webContents.capturePage();
      fs.writeFileSync(path.join(process.env.CHECK_SHOT || os.tmpdir(), 'music-page.png'), shot.toPNG());
    } catch (error) {
      console.log('check failed:', error.message);
    } finally {
      app.exit(0);
    }
  });
});

require('../main/main.js');
