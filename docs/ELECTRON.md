# The Electron interface

Ignite's new desktop interface is an Electron app (`desktop/`) in front of the same Python core the PyQt app uses.
This page is the design record: what runs where, what was reused, what is not done yet, and how to work on it.

## Status

The Electron interface runs end to end: it starts the core, shows live state, controls OBS, connects chats, makes stream
keys, serves and previews overlays, and packages for Windows (built and launched here), macOS and Linux (configured,
built only by CI, not yet run). **The PyQt interface is still in the repository and is still what the released
installers ship**, on purpose: several PyQt pages have no Electron page yet (below), and the in-app updater, installers
and Flatpak all still belong to the PyQt build. PyQt is removed when those are replaced, not before.

## Architecture

```
Electron main  ──spawn──▶  ignite-host (Python, no window)  ◀── Qt event loop + asyncio loop (unchanged Controller)
   │  loopback HTTP + Server-Sent Events, secret per run        │
   │                                                            └── OBS, chats, overlays, Discord, TTS, keychain, files
   ├── IPC (validated) ──▶ preload (a short, frozen API) ──▶ renderer (the whole interface)
   └── window, tray, menu, single instance, notifications, external links
```

- **Core** (`src/ignite_live/bridge/`). `host.py` is the windowless entry point (`python -m ignite_live.bridge`, or the
  packed `ignite-host`). It builds the existing `Controller` on a `QCoreApplication` and opens `server.py`, a small
  aiohttp API on `127.0.0.1` on a free port. It prints `IGNITE_BRIDGE_READY <port>`; it quits when Electron closes its
  input, so a crash of the interface cannot leave it running. One Ignite at a time: it uses the same single-instance
  socket as the PyQt app, so the two interfaces can never run together and fight over the overlay port.
- **Bridge API** (`server.py`): `GET /state` (everything the interface shows, plus a `catalog` of the lists its editors
  are built from), `GET /events` (Server-Sent Events: state, patches, chat, notices: nothing is polled), `POST /command`
  (only the local API's existing command list, run by `Controller._run_command`), `POST /settings` (validated by
  `Settings.apply`; secrets and addresses refused), `POST /call` (a fixed list: sign-in, stream key, OBS, themes,
  profiles, goals, points, moderation, secrets), `POST /query` (things too big or slow for the state: viewers, voices,
  a stream report, profiles, a theme's export, the pre-stream check, OBS tuning), `GET /image` (pictures cached on disk
  by `core/image_store.py`, only real PNG/JPEG/GIF/WebP), `GET /bg-file` (your own dashboard background picture, kept
  in `<Ignite folder>/backgrounds`). Every request needs the secret, must come from loopback and must not come from a
  web page (`Origin`).
- **Main process** (`desktop/main/`). `backend.js` owns the core's life (start, restart with back-off up to five times,
  clean stop, "already running" handling). `bridge-client.js` is the only code that talks to the core, so the secret
  never reaches the renderer. `validate.js` checks every message from the renderer. `security.js` decides what may be
  opened and what a page may load. Chat is batched to the window (60 ms), not sent one message at a time.
- **Preload** (`desktop/preload/preload.js`): `window.ignite` with `state`, `command`, `call`, `saveSettings`, `copy`,
  `openExternal(name)`, `getPref/setPref`, `info`, `retryCore`, `onEvents`. Nothing else. The renderer cannot give an
  address to open: it can only name one (`tiktok_access`) or an overlay page.
- **Renderer** (`desktop/renderer/`): plain ES modules, no framework and no build step (so no dependency to keep patched).
  One store (`store.js`) mirrors what the core sends; pages watch only the keys they use; each page loads when first
  opened and is destroyed when you leave it. Text is only ever inserted as text. Chat uses a virtual list.
- Security settings: `contextIsolation`, no Node in the renderer, `sandbox: true`, a content policy of `script-src 'self'`
  and no network from pages (`connect-src 'none'`), navigation and new windows blocked, every permission request denied.

## Rules this implements

- **The Ignite server is invisible.** The interface has no server page, status, URL or health. The core's connection to it
  is hidden from the status list (`bridge/scrub.py` `HIDDEN_SOURCES`), and wording that names it is rewritten before it
  reaches the interface ("Ignite server" → "your Ignite account", addresses → "a link"). Failures read like "Unable to
  synchronize your account right now. Your local settings are still available."; detail stays in the log. The core already
  retries with back-off, keeps working offline and falls back from hosted overlay links to this PC's and back.
- **Accounts are Ignite's own.** Account → Sign in / Create account sends a username and password to the Ignite account
  backend (`/v1/auth/login`, `/v1/auth/register`, added in `web/`); the token goes to the OS keychain. The browser
  device sign-in is kept as an alternative. Streamlabs is only ever used to make a TikTok stream key and is shown
  separately (API & Integrations, Stream Control). **Password recovery and email verification do not exist** because
  accounts have no email address; the Account page says so instead of showing buttons that cannot work.
- **TikTok access.** "Check Streamlabs Access" (API & Integrations, Stream Control, setup guide) opens the exact page
  `https://tiktok.com/falcon/live_g/live_access_pc_apply/result/index.html?id=GL6399433079641606942&lang=en-US` in the
  system browser, with text that it does not grant access and is not a sign-in. Tested in `desktop/test/main.test.mjs`.
- **Discord Rich Presence application.** Already a setting plus a server-provided default (`live/presence.py`
  `app_for`): the interface shows only an "Advanced" override, never the IDs.
- **Experimental TikTok server mode** (`tiktok_via_server`): Live Chat → Experimental, off by default, labelled, explained.

## What was reused

| Area | Decision |
|---|---|
| Controller, chats (TikTok, Twitch, YouTube), OBS, overlay server and pages, local API, Discord, TTS, music, actions, games, moderation, viewers, analytics, themes data, settings, keychain, profile pictures cache | Reused without changes (headless host) |
| Local API command list and the dashboard's settings list | Reused through an adapter (`bridge/server.py`) |
| `Controller` | Small additions: `listeners` (the bridge hears everything the web dashboard hears), `sign_in_with_password` |
| `core/logsetup.py` | Moved out of `app.py` so both entry points log the same way |
| `integrations/backend.py` | Password sign-in added; user-facing messages no longer say "server" |
| `web/` (account backend) | `POST /v1/auth/register`, `POST /v1/auth/login` (rate limited, hashed, tested). **Not deployed.** |
| PyQt pages, `ui/`, splash, single-instance (reused by the host) | Kept until Electron has an equivalent (see below) |
| `server_health.py` display | Obsolete in the new interface (kept running inside the core) |

## What the interface covers

| Page | What it does |
|---|---|
| Overview | Welcome, the five-step stream checklist, stream status, recent activity, platforms, quick actions |
| Stream Control | Go live, OBS scenes and recording (including a vertical canvas), channels, stream key, Streamlabs, manual key |
| Live Chat | Every platform's chat in one virtual list, platform and gift filters, highlight words, experimental TikTok mode |
| Alerts | Full rule editor (every trigger and action), goals editor, test alerts and simulated events |
| Music | Now playing, queue, requests, background playlist, volume, and the in-app player |
| Games | Tug-of-war, boss fight and chat poll, each with its own settings |
| Viewers | Who is here, everyone Ignite has seen, points, blocking, TikTok mute and kick, leaderboards |
| Overlays | Links (hosted and local), previews with sample data, add to OBS with a scene picker, overlay look |
| Themes | Ignite's own colours, glass or solid window, overlay themes, a full custom theme editor, overlay accent/font/CSS overrides, dashboard background |
| Analytics | Stream history, one chart per metric, and a full report per stream with drops, songs, games, clips and CSV |
| API & Integrations | OBS, Streamlabs and TikTok access, Discord and Rich Presence, YouTube, Minecraft |
| Preferences | General, commands, message templates, music, text to speech (Edge and this computer's voices), moderation, panic, points, profiles, advanced |
| Account | Sign in, create an account, browser sign-in, sync state, this computer |
| Setup guide | Five steps including OBS tuning worked out from this computer's hardware |

## Still only in the PyQt interface

Nothing from the feature list above. Every page, and the chat pop-out window, dashboard background pictures, and the
overlay accent/font/custom-CSS overrides, now have an Electron equivalent. **No updater:** Electron builds have no
self-update yet (`electron-updater` needs a publish target decision); the PyQt updater is unaffected. Subscriptions:
none exist.

## The chat pop-out

Live Chat's "Pop-out chat" button opens a second, frameless, see-through `BrowserWindow` (`main/main.js` `openPopout`):
draggable by its own header, resizable from its edges, with Chat/Viewers tabs, a stats strip, music buttons and an
options menu (filters, show/hide stats and music, background opacity, text size). It shares the same preload and the
same event stream as the main window (`send()` now writes to both), so it needs no bridge connection of its own.
Locking it (the padlock button) makes it click-through — `BrowserWindow.setIgnoreMouseEvents(true, {forward:true})`,
set by the main process on the window that asked, found via `BrowserWindow.fromWebContents` — so every click reaches
the game or OBS behind it, except over its header, which stays clickable so the padlock and close buttons always work.
The main process follows the cursor every 16 ms to decide this; the page does not, because its answer comes too late
for a quick click. Its position and size are kept in the interface's own
`popout.json` (not through the core: a native window's bounds are not something to sync to an account). Opacity,
locked state, which rows show, and text size are the same `chat_popout_*` settings the old interface used, so they do
sync. Closing the main window, or quitting, always closes it too.

## Dashboard background and overlay appearance

Themes' "Dashboard background" card picks one of four built-in pictures (drawn as CSS gradients, not Python) or your
own (chosen through the system's file dialog in the main process, sent to the core as a local path, validated and
copied into `<Ignite folder>/backgrounds` by the bridge, served back over `ignite-image://bg/`), with hue, blur and
dim done as a CSS `filter` on a layer behind the main content area only — never the overlays, which stay transparent
for OBS on purpose. "Overlay appearance" exposes the same `overlay_accent`/`overlay_accent_2`/`overlay_font`/
`overlay_css` settings the old Preferences → Appearance tab had: colours and a custom-CSS box that sit on top of
whichever overlay theme is active, reaching every overlay in OBS as soon as they change.

## The in-app music player

With "Play music in Ignite" on (Music), the Now Playing overlay runs inside the window as the copy that plays, and the
core tells any OBS copy to show the cover only (`overlay/server.py`, `host=app`). YouTube requires its player to stay
visible, so the player always has a place: the Music page's slot while you are there, and a corner of the sidebar
otherwise. It is never drawn over a page. Album art comes from Apple's public search or YouTube Music, so `/image`
allows those hosts for covers (`kind=cover`) while chat pictures stay restricted to the platforms' own hosts.

## Look

Two looks, chosen in Themes and kept on this PC: **Classic** (the default: solid violet surfaces) and **Glass** (a
see-through window, acrylic on Windows and vibrancy on macOS, with slowly morphing colour behind frosted panels). Six
colour sets recolour the whole surface, not only the accent. Motion is switched off when the system asks for reduced
motion.

## Data and migration

The Electron interface uses the same settings folder as the PyQt app (`%APPDATA%\Ignite`, `~/Library/Application
Support/Ignite`, `~/.config/ignite`), so profiles, preferences, overlay configuration, sounds, viewers and the keychain
entries are all still there. Before the new interface's first start the core copies `settings.json` to
`settings.before-electron.json` (never overwriting an earlier copy). Settings are still read and cleaned by
`Settings.apply`, so old files and deprecated keys migrate exactly as before. The interface's own few preferences
(chat highlight words) live in Electron's user-data folder.

## Measured (Windows 11, this PC, Electron 45)

From `desktop/tools/measure.js`; the core's own memory is not included.

- Interface drawn 0.18 s after the window opens; the packed core is ready 0.7 s after launch and exits within 0.1 s.
- Idle: about 326 MB across Electron's four processes. **This is not lighter than the PyQt app**: Chromium costs memory.
  The gain is in the interface's responsiveness, not in memory.
- 1,500 chat messages: 21 chat rows and 289 elements in the page (a virtual list). 72 page changes: element count and JS
  heap unchanged (no growth).
- The packed core is 137 MB (no QtWidgets or QtWebEngine); the PyQt build ships both.
- Opening the Overlays page with a preview adds another renderer process while it is open.

## Working on it

```
pip install -e ".[desktop]"            # the core (Python 3.11+)
cd desktop && npm install              # if Electron's binary is missing:  node node_modules/electron/install.js
npm start                              # runs the interface and starts the core from this repository's venv
npm test                               # 20 tests: security, validation, store, virtual list, search, checklist
npm run capture -- <folder>            # screenshots every page from the real app
npx electron tools/measure.js          # start-up, memory, chat flood, page-change leak check
python -m pytest tests/test_bridge.py  # the bridge
```

`IGNITE_PYTHON` points the interface at another Python; `IGNITE_HOST` at a packed core. `IGNITE_CONFIG_DIR` gives the
core a separate settings folder (use it when trying things). Build installers with `python packaging/build_desktop.py`
(`--dir` for just the app folder); `.github/workflows/desktop.yml` builds all three systems by hand and publishes nothing.

## Adding a page

Create `desktop/renderer/js/pages/<key>.js` exporting a function that returns `{ el, watch: ['state keys'], update(state, changed), destroy() }`,
and add the key to `PAGES` in `main.js`. A new command comes from the core's command list (`overlay/api.py`); a new
action that isn't a command goes in `CALLS` in `bridge/server.py`.
