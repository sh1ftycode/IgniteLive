# Plan: a Node core for Ignite Desktop

Status: TikTok chat done, the rest planned. Written 2026-12-10.

TikTok chat already runs on `tiktok-live-connector` 2.6.0 in Electron's main
process (`desktop/main/tiktok.js`). The Python core reads it over loopback
(`integrations/tiktok_chat.py`). `IgniteLiveAPI` is removed.

## Goal

Ignite Desktop runs today on a Python core (`src/ignite_live`, about 18,000 lines).
Electron starts it as a child process and talks to it over the loopback bridge
(`bridge/server.py`). The goal is to run the core in Node inside Electron, and
then delete the desktop-only Python code.

The hosted server stays in Python: `web/` and `src/ignite_live/server`.

## Blockers to settle first

1. **The license.** `tiktok-live-connector` is AGPL-3.0-only. Ignite Desktop is
   `UNLICENSED` (closed source). Shipping an AGPL library inside a closed app
   requires publishing the app's source under the AGPL. Options:
   - Accept the AGPL for the desktop app.
   - Keep TikTok on our own client: port `IgniteLiveAPI` to Node.
   - Read TikTok through the Euler Stream path the server already uses
     (`integrations/euler.py`).
2. **The version.** Settled: 2.6.0 is published and pinned.
3. **Shared modules.** The hosted server imports these desktop modules:
   `overlay/api.py`, `overlay/server.py`, `overlay/chat.py`, `music/youtube.py`,
   `integrations/relay.py`, `integrations/euler.py`, `core/palettes.py`,
   `core/seasons.py`, `core/events.py`, `core/backoff.py`,
   `core/flatpak_key.py`, `games/base.py`, `actions/rules.py`. They stay in
   Python, or move into the server's own package before the desktop code goes.

## Approach

- Run the core in an Electron `utilityProcess`, not the main process. A busy
  chat then can't freeze the window or the tray.
- Keep the bridge's message shapes (`state`, `patch`, `chat`, `chat_history`,
  `activity`, `notice`, ...). The renderer then needs no change, and each
  part can move over one at a time.
- Port the Python tests with each part, and check them against the Python
  version before switching.

## Order

Each step ships on its own. Python keeps doing the parts not moved yet.

1. Bridge shell in Node: state, events, settings, keychain (Electron
   `safeStorage`), logs.
2. Chat: Twitch IRC, YouTube, then TikTok (per blocker 1). Moderation and
   chat lines.
3. Discord webhook and Rich Presence.
4. OBS websocket, stream keys, Streamlabs, go-live checks.
5. Overlays server and local API (`overlay/`).
6. Actions, goals, games, points, leaderboards, viewers.
7. Music (YouTube, Spotify, queue) and text to speech (edge-tts has no Node
   port yet: check before this step).
8. Analytics and stream reports.
9. Remove the Python core from the desktop build: `packaging/ignite-host.spec`,
   `extraResources` in `desktop/package.json`, `desktop/main/backend.js`, the
   desktop extras in `pyproject.toml`, and the desktop-only modules.
