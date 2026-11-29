'use strict';
// Developer tool: opens the real app and works the editors the way a person would, then reports what happened.
//   npx electron tools/drive.js [screenshot folder]

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

process.env.IGNITE_NO_ACCOUNT = '1'; // Never sign in as the real user, and never sync anything from a test run.

const shots = process.argv[2];
process.env.IGNITE_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ignite-drive-'));
fs.writeFileSync(path.join(process.env.IGNITE_CONFIG_DIR, 'settings.json'), JSON.stringify({ overlay_port: 17991, setup_done: true }));
app.setPath('userData', path.join(process.env.IGNITE_CONFIG_DIR, 'electron'));
if (shots) fs.mkdirSync(shots, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;

app.on('browser-window-created', (_e, win) => {
  const run = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    if (!shots) return;
    await wait(500);
    fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  };
  const click = (text, scope = 'body') => run(
    `(() => { const b = [...document.querySelectorAll('${scope} button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); `
    + `if (!b) return 'missing'; b.click(); return 'ok'; })()`);
  const check = async (what, got, want) => {
    const ok = String(got) === String(want);
    if (!ok) failures += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: got ${got}, wanted ${want}`}`);
  };

  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') { failures += 1; console.log(`FAIL renderer error: ${e.message}`); }
  });

  win.webContents.once('did-finish-load', async () => {
    try {
      await wait(5000);

      // A gift rule with two actions, made the way a person would.
      await run("location.hash = 'alerts'"); await wait(900);
      await check('new rule opens', await click('New rule'), 'ok');
      await wait(400);
      await run("(() => { const s = document.querySelector('.dialog select'); s.value = 'gift'; s.dispatchEvent(new Event('change')); })()");
      await wait(400);
      await check('gift trigger shows its own fields',
        await run("!!document.querySelector('.dialog .chips-edit')"), 'true');
      await check('add an action', await click('Add an action', '.dialog'), 'ok');
      await wait(300);
      await check('two actions now', await run("document.querySelectorAll('.dialog .action-card').length"), '2');
      await run("(() => { const s = document.querySelectorAll('.dialog .action-card select')[1]; s.value = 'sound'; s.dispatchEvent(new Event('change')); })()");
      await wait(300);
      await run("(() => { const t = document.querySelector('.dialog textarea'); t.value = 'Thanks {user} for the {gift}!'; t.dispatchEvent(new Event('input')); })()");
      await shot('rule-editor');
      await check('create the rule', await click('Create rule', '.dialog'), 'ok');
      await wait(900);
      await check('the rule is listed', await run("document.querySelectorAll('.list-row').length >= 1"), 'true');
      await check('it describes itself',
        await run("(document.body.textContent.match(/Show alert/) || []).length"), '1');

      // A goal.
      await check('new goal opens', await click('New goal'), 'ok');
      await wait(400);
      await check('create the goal', await click('Create goal', '.dialog'), 'ok');
      await wait(900);
      await check('the goal is listed', await run("document.body.textContent.includes('Likes goal')"), 'true');
      await shot('alerts-after');

      // Game settings.
      await run("location.hash = 'games'"); await wait(900);
      await check('game settings open', await click('Settings'), 'ok');
      await wait(400);
      await run("(() => { const i = document.querySelector('.dialog input'); i.value = 'Fire'; i.dispatchEvent(new Event('input')); })()");
      await shot('game-settings');
      await check('save the game', await click('Save', '.dialog'), 'ok');
      await wait(900);
      await check('the new side name shows', await run("document.body.textContent.includes('Fire against')"), 'true');

      // A theme of my own.
      await run("location.hash = 'themes'"); await wait(900);
      await check('make a theme', await click('New theme'), 'ok');
      await wait(1200);
      await check('it is listed under Your themes', await run("document.querySelectorAll('.theme-tile').length > 15"), 'true');
      await run("(() => { const b = [...document.querySelectorAll('.theme-tile button')].find((x) => /^Edit /.test(x.title || '')); b.click(); })()");
      await wait(500);
      await check('the editor shows a preview', await run("!!document.querySelector('.theme-demo')"), 'true');
      await shot('theme-editor');
      await check('save the theme', await click('Save', '.dialog'), 'ok');
      await wait(900);

      // Preferences: every tab draws.
      await run("location.hash = 'preferences'"); await wait(900);
      for (const tab of ['Commands', 'Messages', 'Text to speech', 'Moderation', 'Panic button', 'Points', 'Profiles', 'Advanced']) {
        await check(`preferences: ${tab}`, await click(tab), 'ok');
        await wait(450);
        await check(`${tab} drew something`, await run("document.querySelectorAll('.card').length > 0"), 'true');
        if (tab === 'Text to speech') await shot('prefs-speech');
        if (tab === 'Messages') await shot('prefs-messages');
      }

      // Viewers: the other two tabs ask the core for their data.
      await run("location.hash = 'viewers'"); await wait(900);
      await check('viewers: everyone', await click('Everyone'), 'ok');
      await wait(1200);
      await check('viewers: leaderboards', await click('Leaderboards'), 'ok');
      await wait(700);
      await shot('viewers-boards');
    } catch (error) {
      failures += 1;
      console.log('FAIL exception:', error.message);
    }
    console.log(failures ? `\n${failures} problem(s)` : '\nall good');
    app.exit(failures ? 1 : 0);
  });
});

require('../main/main.js');
