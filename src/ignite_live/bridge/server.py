"""The desktop interface's connection to Ignite: a small API on this PC, for the Electron app only.

Electron starts this process, gives it a random secret (``IGNITE_BRIDGE_TOKEN``) and a free port, and is the only
thing that talks to it. Every request must carry the secret, come from 127.0.0.1, and not come from a web page
(no ``Origin``). The interface is told what changed as it happens (Server-Sent Events), so nothing polls.

Commands reuse what already exists and is already checked: the local API's command list (``overlay/api.py``,
run by ``Controller._run_command``) and the web dashboard's settings list (``integrations/dashboard.py``). The few
other actions are in ``CALLS``. Nothing here hands out secrets: the stream key is only returned when asked for.
"""

from __future__ import annotations

import asyncio
import collections
import dataclasses
import hmac
import json
import logging
import time
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

from aiohttp import web

from ignite_live import __version__
from ignite_live.bridge.scrub import scrub, shown_sources
from ignite_live.actions.goals import GOAL_KINDS, describe_goal, parse_goals
from ignite_live.actions.presets import add_preset, import_rules
from ignite_live.controller import command_config
from ignite_live.music.command_list import command_rows
from ignite_live.actions.rules import ACTIONS, MAX_RULES, PLACEHOLDERS, SOURCE_MODES, TRIGGERS, describe_actions, describe_trigger, parse_rules
from ignite_live.core import keychain, profiles, seasons, themes
from ignite_live.core import settings as settings_store
from ignite_live.core.bundled import main_server
from ignite_live.core.browser import open_url
from ignite_live.core.events import PLATFORMS
from ignite_live.core.http import USER_AGENT, TransportError, urllib_transport
from ignite_live.core.image_store import ImageStore
from ignite_live.core.images import allowed_image_url
from ignite_live.core.settings import COMMAND_DEFAULTS, ROLES, Settings
from ignite_live.core.signals import main as main_thread
from ignite_live.core.templates import PLACEHOLDERS as TEXT_PLACEHOLDERS
from ignite_live.core.templates import SAMPLE, TEMPLATES
from ignite_live.integrations.backend import device_name, device_platform
from ignite_live.integrations.discord_bridge import valid_webhook_url
from ignite_live.games.base import GAMES
from ignite_live.live import analytics
from ignite_live.live.presence import IDLE_MODES, LARGE_IMAGES, MODULES, SMALL_IMAGES
from ignite_live.overlay import api
from ignite_live.overlay.server import EMBED_PAGE, PAGES, THEMES
from ignite_live.speech import voices as voice_list
from ignite_live.viewers.leaderboard import BOARDS

log = logging.getLogger(__name__)

CHAT_KEPT = 300  # Chat lines held for an interface that connects (or reconnects) mid-stream.
INTERFACE_COMMANDS = {"speech_done", "speech_voices"}  # The Electron interface's own replies; not for the API.
ACTIVITY_KEPT = 300  # Follows, gifts and shares held for Alerts > Activity.
STATE_DELAY_S = 0.1  # Several changes at once become one new state.
BODY_MAX = 256 * 1024
IMAGE_MAX = 2 * 1024 * 1024
HEARTBEAT_S = 20
# Settings the interface may not read or write: secrets, addresses, and what only the desktop itself manages.
PRIVATE_SETTINGS = frozenset({
    "api_key", "overlay_token", "overlay_port", "backend_url", "hosted_base", "hosted_api", "server_username",
    "tuning_backup", "window_state", "chat_popout_geometry", "tab_order", "closed_tabs", "tray_hint_shown",
    "music_radio_seeds", "banned_reasons", "remote_control", "tiktok_via_server",
})
# Experimental: allowed to change, but only through its own switch (see ``set_experimental``).
EXPERIMENTAL = {"tiktok_via_server": "Read TikTok chat through Ignite's own connection"}
# Secrets the interface may store (never read back: it only learns whether one is saved).
SECRETS = {"discord_webhook": keychain.DISCORD_WEBHOOK, "obs_password": keychain.OBS_PASSWORD,
           "minecraft_key": keychain.MINECRAFT_KEY}
IMAGE_TYPES = ((b"\x89PNG\r\n\x1a\n", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF8", "image/gif"))
THEME_CALLS = ("apply_theme", "new_theme", "save_theme", "delete_theme", "import_theme")
# The dashboard background (ui/background.py covers the same ground for the old interface; this is the Electron
# path: the picture itself is served as plain bytes and coloured with CSS filters, so nothing here needs a window.
BG_FOLDER = "backgrounds"
BG_LIBRARY_MAX = 12  # Your uploaded backgrounds kept at once; the oldest is removed past this.
BG_MAX_FILE = 25 * 1024 * 1024
BG_PRESETS = {"aurora": "Aurora", "sunset": "Sunset", "forest": "Forest", "ocean": "Ocean"}
# Album art for the music pages. Chat pictures use the stricter list in core/images.py; these hosts are the ones
# Ignite's own song lookup returns (Apple's public search and YouTube Music), never anything a viewer can set.
COVER_HOSTS = ("mzstatic.com", "ggpht.com", "ytimg.com", "googleusercontent.com")  # lh3: YouTube Music art.
# Everything the interface needs to draw its editors: the same lists the old interface's forms were built from.
CATALOG = {
    "triggers": TRIGGERS,
    "actions": ACTIONS,
    "placeholders": PLACEHOLDERS,
    "games": GAMES,
    "goal_kinds": GOAL_KINDS,
    "boards": {key: board[0] for key, board in BOARDS.items()},
    "roles": {role: role.capitalize() if role != "mods" else "Moderators" for role in ROLES},
    "source_modes": list(SOURCE_MODES),
    "commands": COMMAND_DEFAULTS,
    "platforms": PLATFORMS,
    "fonts": list(themes.FONTS),
    "bg_presets": BG_PRESETS,
    "max_radius": themes.MAX_RADIUS,
    "tts_providers": voice_list.PROVIDERS,
    "tiktok_voices": [{"id": v.id, "name": v.name, "group": v.language} for v in voice_list.tiktok_voices()],
    "texts": [{"key": t.key, "group": t.group, "label": t.label, "default": t.default,
               "placeholders": list(t.placeholders)} for t in TEMPLATES],
    "text_placeholders": TEXT_PLACEHOLDERS,
    "text_sample": SAMPLE,
    "presence": {"modules": {k: v[0] for k, v in MODULES.items()}, "idle": list(IDLE_MODES),
                 "large": list(LARGE_IMAGES), "small": list(SMALL_IMAGES)},
}


class CallError(Exception):
    """A request that can't be done; its text is fit to show."""


def public_settings(settings: Settings) -> dict:
    return {name: value for name, value in dataclasses.asdict(settings).items() if name not in PRIVATE_SETTINGS}


def image_kind(data: bytes) -> str:
    """The content type of a picture we are willing to hand to the interface, or "" (SVG and the rest are not)."""
    for magic, kind in IMAGE_TYPES:
        if data.startswith(magic):
            return kind
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return ""


class Bridge:
    def __init__(self, controller, token: str, port: int = 0) -> None:
        self.controller = controller
        self.token = token
        self.port = port
        self.loop: asyncio.AbstractEventLoop = controller.runtime.loop
        self.clients: set[asyncio.Queue] = set()
        self.chat: collections.deque = collections.deque(maxlen=CHAT_KEPT)
        self._chat_id = 0
        self.activity: collections.deque = collections.deque(maxlen=ACTIVITY_KEPT)  # Follows, gifts and shares (Alerts).
        self._activity_id = 0
        self._state_pending = False
        self._recommendation = None  # The last OBS suggestion, so applying it never trusts the interface.
        self.busy: set[str] = set()
        self._runner: web.AppRunner | None = None
        self.images = ImageStore(controller.settings_path.parent / "images")
        self.calls = self._calls()
        controller.listeners.append(self._published)
        self._connect_signals()

    # Starting and stopping (on the loop).

    def make_app(self) -> web.Application:
        app = web.Application(middlewares=[self._guard], client_max_size=BODY_MAX)
        app.router.add_get("/health", self._health)
        app.router.add_get("/state", self._state)
        app.router.add_get("/events", self._events)
        app.router.add_post("/command", self._command)
        app.router.add_post("/call", self._call)
        app.router.add_post("/query", self._query)
        app.router.add_post("/settings", self._settings)
        app.router.add_get("/image", self._image)
        app.router.add_get("/bg-file", self._bg_file)
        return app

    async def start(self) -> int:
        self._runner = web.AppRunner(self.make_app(), access_log=None)
        await self._runner.setup()
        site = web.TCPSite(self._runner, "127.0.0.1", self.port)
        await site.start()
        self.port = site._server.sockets[0].getsockname()[1]  # noqa: SLF001 (the port the system chose)
        return self.port

    async def stop(self) -> None:
        for queue in list(self.clients):
            queue.put_nowait(None)
        if self._runner is not None:
            await self._runner.cleanup()

    # Security: loopback, the secret, and no web pages.

    @web.middleware
    async def _guard(self, request: web.Request, handler):
        host = (request.host or "").rsplit(":", 1)[0].strip("[]")
        if host not in ("127.0.0.1", "localhost") or "Origin" in request.headers:
            raise web.HTTPForbidden()
        sent = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        if not self.token or not hmac.compare_digest(sent.encode(), self.token.encode()):
            raise web.HTTPUnauthorized()
        try:
            return await handler(request)
        except CallError as error:
            return web.json_response({"ok": False, "error": scrub(str(error))}, status=400)
        except web.HTTPException:
            raise
        except Exception as error:  # Never a stack trace for the interface; the log has it.
            log.exception("Bridge request %s failed", request.path)
            return web.json_response({"ok": False, "error": "Something went wrong. Check the log for details."},
                                     status=500) if not isinstance(error, asyncio.CancelledError) else web.Response()

    async def _body(self, request: web.Request) -> dict:
        try:
            body = await request.json()
        except ValueError as error:
            raise CallError("That request wasn't understood.") from error
        if not isinstance(body, dict):
            raise CallError("That request wasn't understood.")
        return body

    # State.

    async def snapshot(self) -> dict:
        c = self.controller
        s = c.settings
        signed_in = await asyncio.to_thread(c.server_account)
        status = shown_sources(c._statuses_payload())  # noqa: SLF001
        for entry in status.values():
            entry["detail"] = scrub(entry["detail"])
        key = c.active_key
        account = c.account
        return {
            "version": __version__,
            "settings": public_settings(s),
            "status": status,
            "live": c.obs_streaming,
            "obs": c._studio_payload(c.studio),  # noqa: SLF001
            "panic": c.panicking,
            "tts_muted": c.tts_muted,
            "queue": c.queue_snapshot,
            "playback": c.playback_state(),
            "player_url": c.backup_link(EMBED_PAGE),
            "radio": c.radio_status,
            "playlist": c.playlist_info,
            "goals": c.goal_snapshot,
            "stats": c.stats_snapshot,
            "audience": c._relay_snapshot()["audience"],  # noqa: SLF001
            "reports": c._reports,  # noqa: SLF001
            "game": c.games.snapshot(),
            "platforms": {key_: {"name": name, "live": c.live.get(key_, False),
                                 "connected": c.chat_connected(key_), "channel": getattr(s, field)}
                          for key_, name in PLATFORMS.items()
                          for field in [{"tiktok": "tiktok_username", "twitch": "twitch_channel",
                                         "youtube": "youtube_channel"}[key_]]},
            "streamlabs": {"username": account.username, "status": account.application_status,
                           "can_be_live": account.can_be_live} if account else None,
            "key": {"present": key is not None, "expires_at": key.expires_at if key else None},
            "targets": [dataclasses.asdict(t) for t in c.targets],
            "ignite_account": signed_in,
            "sync": {"state": c.statuses["backend"].state.value, "detail": scrub(c.statuses["backend"].detail)},
            "device": {"name": device_name(), "platform": device_platform()},
            "links": self._links(),
            "themes": {**THEMES, "seasonal": "Seasonal"},
            "overlay_theme": s.overlay_theme,
            "busy": sorted(self.busy),
            "presence": scrub(c.presence_status),
            "tiktok_account": c.tiktok_account,
            "experimental": [{"key": name, "title": title, "on": getattr(s, name)}
                             for name, title in EXPERIMENTAL.items()],
            "secrets": {name: bool(await asyncio.to_thread(keychain.load, stored)) for name, stored in SECRETS.items()},
            "rules": self._rules(),
            "goal_defs": self._goal_defs(),
            "leaderboards": c.leaderboards.snapshot(),
            "sounds": c._sound_names(),  # noqa: SLF001
            "overlay_themes": self._theme_list(),
            "catalog": CATALOG,
            "now": time.time(),
            "activity": list(self.activity),
            "music_commands": self._music_commands(),
            "open_pages": sorted(self.controller.overlay.open_pages()),
            "folders": {"settings": str(c.settings_path.parent), "logs": str(settings_store.log_dir(c.settings_path))},
        }

    def _music_commands(self) -> list[dict]:
        s = self.controller.settings
        return [{"command": cmd, "meaning": text} for cmd, text in command_rows(s.command_prefix or "!", command_config(s).aliases)]

    def _rules(self) -> list[dict]:
        """Every action rule, with a line of plain English about what it does."""
        c = self.controller
        prefix = c.settings.command_prefix or "!"
        names = {g.id: g.name for g in parse_goals(c.settings.goals)}
        return [{"id": r.id, "name": r.name or TRIGGERS.get(r.trigger.kind, r.trigger.kind), "enabled": r.enabled,
                 "kind": r.trigger.kind, "trigger": describe_trigger(r.trigger, prefix, names),
                 "does": describe_actions(r.actions), "actions": len(r.actions)}
                for r in parse_rules(c.settings.action_rules)]

    def _goal_defs(self) -> list[dict]:
        return [{**dataclasses.asdict(g), "describe": describe_goal(g)} for g in parse_goals(self.controller.settings.goals)]

    def _theme_list(self) -> list[dict]:
        """Every overlay theme, built in and your own, with its colours for the picker."""
        custom = self.controller.settings.custom_themes
        out = []
        for key in (*THEMES, *[t["id"] for t in custom]):
            theme = themes.theme_of(key, custom)
            if theme is None:
                continue
            ratios = theme.checks()
            out.append({**themes.to_dict(theme), "key": theme.key, "builtin": theme.builtin,
                        "checks": {name: {"ratio": round(ratio, 2), "ok": ok} for name, (ratio, ok) in ratios.items()}})
        return out

    def _links(self) -> dict:
        c = self.controller
        hosted = c.links_are_hosted
        links = {}
        for page, (title, width, height) in PAGES.items():
            local = c.backup_link(page)
            links[page] = {"title": title, "width": width, "height": height,
                           "url": c.hosted_link(page), "kind": "hosted" if hosted else "local",
                           "local": local if hosted else ""}
        return links

    async def _state(self, request: web.Request) -> web.Response:
        return web.json_response(await self.snapshot())

    async def _health(self, request: web.Request) -> web.Response:
        return web.json_response({"ok": True, "version": __version__})

    # Events: Server-Sent Events, one queue per connected interface.

    async def _events(self, request: web.Request) -> web.StreamResponse:
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream", "Cache-Control": "no-store"})
        await response.prepare(request)
        queue: asyncio.Queue = asyncio.Queue(maxsize=2000)
        self.clients.add(queue)
        try:
            await self._write(response, {"t": "state", "d": await self.snapshot()})
            await self._write(response, {"t": "chat_history", "d": list(self.chat)})
            while True:
                try:
                    message = await asyncio.wait_for(queue.get(), HEARTBEAT_S)
                except asyncio.TimeoutError:
                    await response.write(b": keep-alive\n\n")
                    continue
                if message is None:
                    break
                await self._write(response, message)
        except (ConnectionResetError, asyncio.CancelledError):
            pass
        finally:
            self.clients.discard(queue)
        return response

    @staticmethod
    async def _write(response: web.StreamResponse, message: dict) -> None:
        await response.write(b"data: " + json.dumps(message, default=str, separators=(",", ":")).encode() + b"\n\n")

    def _send(self, message: dict) -> None:
        """On the loop: to every connected interface. One that can't keep up is dropped; it reconnects and resyncs."""
        for queue in list(self.clients):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                self.clients.discard(queue)

    def _record_activity(self, data: dict) -> None:
        self._activity_id += 1
        entry = {"id": self._activity_id, "at": int(time.time() * 1000), "kind": data.get("kind"),
                 "name": str(data.get("name", ""))[:40], "platform": str(data.get("platform", ""))[:20],
                 "gift": str(data.get("gift", ""))[:60], "count": int(data.get("count") or 0),
                 "diamonds": int(data.get("total_diamonds", data.get("diamonds")) or 0)}
        self.activity.append(entry)
        self._send({"t": "activity", "d": entry})

    def _published(self, kind: str, data: Any) -> None:
        """From the controller, on the loop: something the interface shows changed."""
        if kind == "chat":
            self._chat_id += 1
            line = {"id": self._chat_id, "at": int(time.time() * 1000), **data}
            self.chat.append(line)
            self._send({"t": "chat", "d": line})
            if data.get("kind") in ("follow", "gift") and not data.get("streaking"):  # A combo's total, not its ticks.
                self._record_activity(data)
        elif kind == "share":
            self._record_activity({"kind": "share", **data})
        elif kind == "notice":
            self._send({"t": "notice", "d": {"level": data.get("level", "info"), "text": scrub(str(data.get("text", "")))}})
        elif kind == "status":
            shown = {k: {**v, "detail": scrub(v["detail"])} for k, v in shown_sources(data).items()}
            self._send({"t": "patch", "k": "status", "d": shown})
        elif kind != "dashboard":  # The settings and links come with the whole state.
            self._send({"t": "patch", "k": kind, "d": data})

    def _connect_signals(self) -> None:
        """Changes the controller announces only as signals: send the whole (small) state again, soon."""
        c = self.controller

        def changed(*_args: object) -> None:
            self.loop.call_soon_threadsafe(self._state_soon)

        for signal in (c.settings_changed, c.hosted_changed, c.key_changed, c.account_changed, c.targets_changed,
                       c.server_sign_in, c.busy_changed, c.tiktok_account_changed, c.presence_changed,
                       c.server_changed, c.obs_streaming_changed, c.stream_report_ready):
            signal.connect(changed)
        c.busy_changed.connect(self._busy_changed)
        c.categories_loaded.connect(
            lambda found: self.loop.call_soon_threadsafe(self._send, {"t": "categories", "d": found}))
        c.server_sign_in.connect(
            lambda info: self.loop.call_soon_threadsafe(self._send, {"t": "sign_in", "d": info}))
        c.browser_link.connect(
            lambda title, url: self.loop.call_soon_threadsafe(self._send, {"t": "link", "d": {"title": title, "url": url}}))
        c.chats_cleared.connect(lambda: self.loop.call_soon_threadsafe(self._chat_cleared))
        c.speech_out.connect(lambda job: self.loop.call_soon_threadsafe(self._send, {"t": "speak", "d": job}))

    def _busy_changed(self, name: str, busy: bool) -> None:
        (self.busy.add if busy else self.busy.discard)(name)  # main thread; read only to build a snapshot.

    def _chat_cleared(self) -> None:
        self.chat.clear()
        self._send({"t": "chat_history", "d": []})

    def _state_soon(self) -> None:
        if self._state_pending:
            return
        self._state_pending = True

        async def send() -> None:
            await asyncio.sleep(STATE_DELAY_S)
            self._state_pending = False
            self._send({"t": "state", "d": await self.snapshot()})

        self.loop.create_task(send())

    # Commands.

    async def _command(self, request: web.Request) -> web.Response:
        body = await self._body(request)
        name, args = str(body.get("name", "")), body.get("args") or {}
        if name in INTERFACE_COMMANDS and isinstance(args, dict):
            return self._interface_command(name, args)
        if name not in api.COMMANDS or not isinstance(args, dict):
            raise CallError("Ignite doesn't take that command.")
        try:
            said = await self.controller._run_command(name, args)  # noqa: SLF001
        except ValueError as error:
            raise CallError(str(error)) from error
        return web.json_response({"ok": True, "message": scrub(said)})

    def _interface_command(self, name: str, args: dict) -> web.Response:
        """Replies from the Electron interface itself (its speech engine), never from the API or the web."""
        c = self.controller
        if name == "speech_done":
            job = int(args.get("id") or 0)
            main_thread.post(lambda: c.speech_finished(job))
        else:
            names = args.get("voices")
            voices = [str(v) for v in names] if isinstance(names, list) else []
            main_thread.post(lambda: c.set_system_voices(voices))
        return web.json_response({"ok": True, "message": ""})

    async def _settings(self, request: web.Request) -> web.Response:
        body = await self._body(request)
        values = body.get("values")
        if not isinstance(values, dict):
            raise CallError("Send the settings to change as an object.")
        c = self.controller
        allowed = {name: value for name, value in values.items()
                   if name in {f.name for f in dataclasses.fields(Settings)} and name not in PRIVATE_SETTINGS}
        if not allowed:
            raise CallError("None of those settings can be changed.")
        new = dataclasses.replace(c.settings)
        new.apply(allowed, only=tuple(allowed))
        if new.ui_theme not in ("dark", "light"):
            new.ui_theme = "dark"
        done = asyncio.get_running_loop().create_future()

        def save() -> None:
            try:
                c.save_settings(new)
                self.loop.call_soon_threadsafe(done.set_result, None)
            except Exception as error:  # noqa: BLE001
                log.exception("Saving settings failed")
                self.loop.call_soon_threadsafe(done.set_exception, error)

        c.runtime.to_ui(save)
        try:
            await asyncio.wait_for(done, 10)
        except Exception as error:  # The log has the detail; the settings file is written before anything else.
            raise CallError("Ignite couldn't save those settings. They are still on screen: try again.") from error
        return web.json_response({"ok": True, "settings": public_settings(c.settings)})

    def _calls(self) -> dict[str, tuple[Callable[..., Any], tuple[str, ...]]]:
        """name -> (method run on the main thread, the arguments it takes in order). Strings are length-limited."""
        c = self.controller
        return {
            "reconnect_obs": (c.reconnect_obs, ()),
            "connect_platform": (c.connect_platform, ("platform", "name")),
            "connect_all_chats": (c.connect_all_chats, ()),
            "set_stream_target": (c.set_stream_target, ("target_id",)),
            "refresh_key": (c.refresh_key, ()),
            "get_stream_key": (c.get_stream_key, ("title", "category_id", "audience", "force_new")),
            "use_manual_key": (c.use_manual_key, ("server", "key")),
            "search_categories": (c.search_categories, ("query",)),
            "streamlabs_sign_in": (c.login_streamlabs, ()),
            "streamlabs_sign_out": (c.sign_out_streamlabs, ()),
            "use_streamlabs_token": (lambda token: c.use_streamlabs_token(token, True), ("token",)),
            "account_browser_sign_in": (c.sign_in_to_server, ()),
            "account_password_sign_in": (c.sign_in_with_password, ("username", "password", "create")),
            "account_open_page": (lambda: c.open_server_account(open_url), ()),
            "account_cancel_sign_in": (c.cancel_server_sign_in, ()),
            "account_sign_out": (c.sign_out_of_server, ()),
            "hosted_links": (c.set_hosted_widgets, ("on",)),
            "new_hosted_links": (c.new_hosted_links, ()),
            "load_playlist": (c.load_playlist, ("link", "shuffle")),
            "restart_discord": (c.restart_discord, ()),
            "add_overlays": (c.add_overlays, ("pages", "scene")),
            "refresh_account": (lambda: c.check_backend(pull_settings=True), ()),
            "send_tiktok_chat": (c.send_tiktok_chat, ("text",)),
            # Goals, points and leaderboards.
            "test_goal": (c.test_goal, ("id",)),
            "reset_goal": (c.reset_goal, ("id",)),
            "test_leaderboard": (c.test_leaderboard, ()),
            "test_game": (c.test_game, ("kind",)),
            "test_points": (c.test_points, ()),
            "reset_all_points": (c.reset_all_points, ()),
            "set_viewer_points": (c.set_viewer_points, ("key", "amount")),
            "block_viewer": (c.block_viewer, ("entry", "blocked")),
            "tiktok_moderate": (c.tiktok_moderate, ("key", "action", "amount")),
            "refresh_tiktok_account": (c.refresh_tiktok_account, ()),
            # Text to speech and other tests.
            "apply_tts": (c.apply_tts, ()),
            "skip_tts": (c.skip_tts, ()),
            "test_minecraft": (lambda url, key: c.test_minecraft(lambda *_: None, url, key), ("url", "key")),
            # OBS extras.
            "take_screenshot": (c.take_screenshot, ()),
            "start_clip_buffer": (c.start_clip_buffer, ()),
            "set_replay_seconds": (c.set_replay_seconds, ("amount",)),
            "add_overlay_to_obs": (c.add_overlay_to_obs, ("page",)),
            "refresh_targets": (c.refresh_targets, ()),
            "refresh_overlays": (c.refresh_overlays, ()),
            "undo_tuning": (c.undo_tuning, ()),
            # Account and keys.
            "new_api_key": (c.new_api_key, ()),
            "new_hosted_control_key": (c.new_hosted_control_key, ()),
        }

    async def _call(self, request: web.Request) -> web.Response:
        body = await self._body(request)
        name, args = str(body.get("name", "")), body.get("args") or {}
        if name == "reveal_stream_key":
            return web.json_response({"ok": True, **self._reveal_key()})
        if name == "reveal_api_key":
            return web.json_response({"ok": True, "key": self.controller.settings.api_key,
                                      "port": self.controller.overlay.port})
        if name == "set_experimental":
            return await self._set_experimental(args)
        if name == "set_secret":
            return await self._set_secret(args)
        if name == "test_discord":
            return await self._test_discord()
        if not isinstance(args, dict):
            raise CallError("That request wasn't understood.")
        if name in THEME_CALLS:
            return await self._theme_call(name, args)
        if name in ("add_preset_rules", "import_rules"):
            return self._rules_call(name, args)
        if name == "delete_report":
            return await self._delete_report(args)
        if name == "open_clip":
            return await self._open_clip(args)
        if name in ("save_profile", "import_profile", "export_profile", "delete_profile"):
            return await self._profile_call(name, args)
        if name == "test_tts":
            return await self._test_tts(args)
        if name == "apply_tuning":
            return await self._apply_tuning(args)
        if name == "open_folder":
            return await self._open_folder(args)
        if name == "set_background_file":
            return await self._set_background_file(args)
        if name == "clear_background_file":
            c = self.controller
            c.runtime.to_ui(c.save_settings, dataclasses.replace(c.settings, bg_source=""))
            return web.json_response({"ok": True})
        if name == "remove_background_file":
            return await self._remove_background_file(args)
        if name not in self.calls:
            raise CallError("Ignite doesn't take that request.")
        method, names = self.calls[name]
        values = [self._clean(args.get(arg), arg) for arg in names]
        self.controller.runtime.to_ui(method, *values)
        return web.json_response({"ok": True})

    @staticmethod
    def _clean(value: Any, name: str) -> Any:
        if name in ("create", "force_new", "on", "shuffle", "blocked"):
            return value is True
        if name == "amount":
            return int(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else 0
        if name == "pages":
            if not isinstance(value, list):
                return []
            return [p for p in value if isinstance(p, str) and p in PAGES][:20]
        return str(value or "")[:500]

    def _reveal_key(self) -> dict:
        key = self.controller.active_key
        if key is None:
            raise CallError("There is no stream key yet. Create one first.")
        return {"server": key.credentials.server, "key": key.credentials.key}

    async def _set_experimental(self, args: Any) -> web.Response:
        name = args.get("key") if isinstance(args, dict) else None
        if name not in EXPERIMENTAL:
            raise CallError("That isn't an experimental feature.")
        c = self.controller
        new = dataclasses.replace(c.settings, **{name: args.get("on") is True})
        c.runtime.to_ui(c.save_settings, new)
        return web.json_response({"ok": True})

    # Themes: the overlays' look, and your own versions of it.

    async def _theme_call(self, name: str, args: dict) -> web.Response:
        c = self.controller
        s = c.settings
        key = str(args.get("key", ""))[:40]
        custom = list(s.custom_themes)
        if name == "apply_theme":
            if key == seasons.SEASONAL:
                new = dataclasses.replace(themes.applied(s, "minimal") if s.theme_active else s,
                                          overlay_theme=seasons.SEASONAL, theme_active="")
            else:
                if themes.theme_of(key, custom) is None:
                    raise CallError("That theme is gone.")
                new = themes.applied(s, key)
        elif name == "new_theme":
            source = themes.theme_of(key or s.overlay_theme, custom) or themes.builtin_themes()["minimal"]
            copy = themes.copy_of(source, str(args.get("name", "")) or f"{source.name} copy", custom)
            if not source.builtin:
                copy["base"] = source.base
            new = dataclasses.replace(s, custom_themes=[*custom, copy])
        elif name == "save_theme":
            item = next((t for t in custom if t["id"] == key), None)
            if item is None:
                raise CallError("That theme is gone.")
            changed = {**item, **{f: args[f] for f in ("name", "bg", "panel", "accent", "accent2", "text", "radius", "font")
                                  if f in args}, "edited": time.time()}
            cleaned = themes.clean_custom([changed])
            if not cleaned:
                raise CallError("Those colours aren't valid. Use six-digit colours like #1a2b3c.")
            rest = [t for t in custom if t["id"] != key]
            new = dataclasses.replace(s, custom_themes=[*rest, cleaned[0]] if not args.get("keep_order") else
                                      [cleaned[0] if t["id"] == key else t for t in custom])
            if s.theme_active == key:  # Showing right now: put the new colours on the overlays at once.
                new = themes.applied(new, key)
        elif name == "delete_theme":
            item = next((t for t in custom if t["id"] == key), None)
            if item is None:
                raise CallError("That theme is gone.")
            base = item.get("base") if item.get("base") in themes.builtin_themes() else "minimal"
            new = themes.applied(s, base) if s.theme_active == key else s
            new = dataclasses.replace(new, custom_themes=[t for t in custom if t["id"] != key])
        elif name == "import_theme":
            try:
                item = themes.import_json(str(args.get("text", ""))[:20000], custom)
            except ValueError as error:
                raise CallError(str(error) or "That file isn't an Ignite theme.") from error
            new = dataclasses.replace(s, custom_themes=[*custom, item])
        else:
            raise CallError("Ignite doesn't take that request.")
        c.runtime.to_ui(c.save_settings, new)
        return web.json_response({"ok": True})

    # Profiles: everything you have set up, in one file.

    def _rules_call(self, name: str, args: dict) -> web.Response:
        """Alerts: add a preset's rules (Auto-Clip, TT Interactive), or import a rules file. Rules keep the ids they
        have; an import gets new ids, so it never overwrites one of yours (as the old Alerts page did)."""
        c = self.controller
        raw = list(c.settings.action_rules)
        if name == "add_preset_rules":
            which = str(args.get("which", ""))
            if which not in ("auto_clip", "tt_interactive"):
                raise CallError("Ignite doesn't take that request.")
            rules, added = add_preset(raw, which)
            if which == "auto_clip":
                text = ("Auto-clip rules added: clips are saved 10 s after a big gift or a chat spike. They need OBS's "
                        "replay buffer running." if added else "The auto-clip rules are already there.")
            else:
                text = ("Minecraft rules added: gifts run TT Interactive's /ttinteractive gift. Set ServerTap's address "
                        "and key in Settings → Integrations." if added else "The TT Interactive rules are already there.")
            level = "info"
        else:
            rules, added, skipped = import_rules(raw, args.get("rules"))
            if not added and not skipped:
                text, level = "No rules Ignite can use were in that file.", "error"
            else:
                text = f"Imported {added} rules." + (f" {skipped} didn't fit (at most {MAX_RULES})." if skipped else "")
                level = "info" if added else "error"
        if rules != raw:
            c.runtime.to_ui(c.save_settings, dataclasses.replace(c.settings, action_rules=rules))
        c.runtime.to_ui(c.notice.emit, level, text)
        return web.json_response({"ok": True, "added": added if name == "import_rules" else 0})

    async def _profile_call(self, name: str, args: dict) -> web.Response:
        c = self.controller
        label = str(args.get("name", ""))[:60].strip()
        if name == "save_profile":
            if not label:
                raise CallError("Give the profile a name.")
            path = await asyncio.to_thread(c.save_profile, label)
            return web.json_response({"ok": True, "message": f"Saved {path.name} in your Ignite folder."})
        if name == "delete_profile":
            path = next((p for p in await asyncio.to_thread(c.saved_profiles) if p.stem == label), None)
            if path is None:
                raise CallError("That profile is gone.")
            await asyncio.to_thread(path.unlink)
            return web.json_response({"ok": True, "message": "Profile deleted."})
        path = next((p for p in await asyncio.to_thread(c.saved_profiles) if p.stem == label), None)
        if path is None:
            raise CallError("That profile is gone.")
        if name == "export_profile":
            return web.json_response({"ok": True, "path": str(path), "message": f"It is saved as {path.name}."})
        try:
            profile = await asyncio.to_thread(c.read_profile, path)
        except profiles.ProfileError as error:
            raise CallError(str(error)) from error
        c.runtime.to_ui(c.import_profile, profile, args.get("add_rules") is True, args.get("overwrite_sounds") is True)
        return web.json_response({"ok": True, "message": f"Loaded {label}.",
                                  "summary": await asyncio.to_thread(profiles.summary, profile, c.sounds_dir)})

    async def _test_tts(self, args: dict) -> web.Response:
        c = self.controller
        text = str(args.get("text", ""))[:300]
        session = await asyncio.to_thread(keychain.load, keychain.TIKTOK_SESSION) or ""
        c.runtime.to_ui(c.test_tts, c.settings, text, session)
        return web.json_response({"ok": True})

    async def _apply_tuning(self, args: dict) -> web.Response:
        """Apply the settings Ignite worked out in the last "tuning" query: only the rows you ticked."""
        c = self.controller
        rec = getattr(self, "_recommendation", None)
        keys = args.get("keys")
        if rec is None or not isinstance(keys, list):
            raise CallError("Check your settings again before applying them.")
        chosen = {str(k)[:40] for k in keys if isinstance(k, str)}
        if not chosen:
            raise CallError("Tick at least one setting to change.")
        problems = await self._with_callback(lambda done: c.apply_tuning(rec, chosen, done), 60)
        return web.json_response({"ok": True, "problems": problems if isinstance(problems, list) else [],
                                  "message": "OBS updated. Use Undo if you don't like it."})

    async def _delete_report(self, args: dict) -> web.Response:
        """Delete one stream's report. Its clips stay where they are."""
        c = self.controller
        started = args.get("started")
        if not isinstance(started, (int, float)) or isinstance(started, bool):
            raise CallError("Say which stream to delete.")
        wanted = analytics.file_name(float(started))
        path = next((p for p in c.saved_streams() if p.name == wanted), None)
        if path is None:
            raise CallError("That stream report is gone.")
        try:
            await asyncio.to_thread(path.unlink)
        except OSError as error:
            raise CallError("Ignite couldn't delete that report.") from error
        await self._on_ui(c._publish_reports)  # noqa: SLF001 - the reports list is refreshed by the controller.
        return web.json_response({"ok": True})

    async def _open_clip(self, args: dict) -> web.Response:
        """Open a clip that one of the stream reports lists (never any other file)."""
        wanted = str(args.get("path", ""))[:1000]
        known = False
        for report in self.controller.saved_streams():
            data = await asyncio.to_thread(analytics.load, report)
            if data and any(clip.get("path") == wanted for clip in analytics.clips(data)):
                known = True
                break
        if not known or not Path(wanted).is_file():
            raise CallError("The clip isn't there any more.")
        await self._on_ui(lambda: open_url(Path(wanted).as_uri()))
        return web.json_response({"ok": True})

    async def _open_folder(self, args: dict) -> web.Response:
        """Open one of Ignite's own folders in the file manager."""
        which = args.get("which")
        c = self.controller
        folders = {"sounds": c.open_sounds_folder, "images": c.open_images_folder, "streams": c.open_streams_folder,
                   "ignite": lambda: c.settings_path.parent}
        if which not in folders:
            raise CallError("Ignite has no such folder.")
        folder = await self._on_ui(folders[which])
        await self._on_ui(lambda: open_url(Path(folder).as_uri()))
        return web.json_response({"ok": True})

    async def _set_secret(self, args: Any) -> web.Response:
        name = args.get("name") if isinstance(args, dict) else None
        value = str(args.get("value", "")).strip()[:2000] if isinstance(args, dict) else ""
        if name not in SECRETS:
            raise CallError("That isn't something Ignite can store.")
        if not value:
            await asyncio.to_thread(keychain.forget, SECRETS[name])
        elif name == "discord_webhook" and not valid_webhook_url(value):
            raise CallError("That doesn't look like a Discord webhook link.")
        elif not await asyncio.to_thread(keychain.save, SECRETS[name], value):
            raise CallError("No system keychain was found, so Ignite can't save this safely.")
        c = self.controller
        if name == "discord_webhook":
            c.runtime.to_ui(c.restart_discord)
        elif name == "obs_password":
            c.runtime.to_ui(c.reconnect_obs)
        self._state_soon()
        return web.json_response({"ok": True})

    async def _test_discord(self) -> web.Response:
        url = await asyncio.to_thread(keychain.load, keychain.DISCORD_WEBHOOK) or ""
        if not valid_webhook_url(url):
            raise CallError("Add a Discord webhook link first.")
        self.controller.runtime.to_ui(self.controller.test_discord, url)
        return web.json_response({"ok": True})

    # Asking for things that are too big, too slow or too changeable to keep in the state.

    async def _on_ui(self, fn: Callable[[], Any], timeout: float = 20) -> Any:
        """Run ``fn()`` on the main thread and wait for what it returns."""
        done = asyncio.get_running_loop().create_future()

        def run() -> None:
            try:
                result = fn()
            except Exception as error:  # noqa: BLE001 (reported to the interface as a plain message)
                self.loop.call_soon_threadsafe(lambda: done.done() or done.set_exception(error))
            else:
                self.loop.call_soon_threadsafe(lambda: done.done() or done.set_result(result))

        self.controller.runtime.to_ui(run)
        return await asyncio.wait_for(done, timeout)

    async def _with_callback(self, start: Callable[[Callable[..., None]], None], timeout: float = 30) -> Any:
        """For the controller's methods that answer through an ``on_done`` callback instead of returning."""
        done = asyncio.get_running_loop().create_future()

        def answer(*args: Any) -> None:
            value = args[0] if len(args) == 1 else list(args)
            self.loop.call_soon_threadsafe(lambda: done.done() or done.set_result(value))

        self.controller.runtime.to_ui(lambda: start(answer))
        return await asyncio.wait_for(done, timeout)

    async def _query(self, request: web.Request) -> web.Response:
        body = await self._body(request)
        name, args = str(body.get("name", "")), body.get("args") or {}
        if not isinstance(args, dict):
            raise CallError("That request wasn't understood.")
        c = self.controller
        try:
            if name == "viewers":
                search = str(args.get("search", ""))[:60]
                people = await self._on_ui(lambda: c.viewer_list(search))
                return web.json_response({"ok": True, "data": [self._viewer(v) for v in people[:300]],
                                          "currency": c.points.config.currency})
            if name == "voices":
                engine = str(args.get("engine", ""))[:60]
                if str(args.get("provider")) == "edge":
                    found = await self._with_callback(lambda done: c.edge_voices(done, done))
                    if isinstance(found, BaseException):
                        raise CallError("Ignite couldn't fetch the online voices. Check your connection.")
                    return web.json_response({"ok": True, "data": [{"id": v.id, "name": v.name, "group": v.language}
                                                                   for v in found]})
                names = await self._on_ui(lambda: c.tts_voices(engine))
                return web.json_response({"ok": True, "data": [{"id": v, "name": v, "group": ""} for v in names]})
            if name == "reports":
                paths = await asyncio.to_thread(c.saved_streams)
                return web.json_response({"ok": True, "data": [p.stem for p in paths[:60]]})
            if name == "report":
                started = args.get("started")
                if not isinstance(started, (int, float)) or isinstance(started, bool):
                    raise CallError("Say which stream to open.")
                return web.json_response({"ok": True, "data": await asyncio.to_thread(self._report, float(started))})
            if name == "profiles":
                paths = await asyncio.to_thread(c.saved_profiles)
                return web.json_response({"ok": True, "data": [{"name": p.stem, "file": p.name} for p in paths[:60]]})
            if name == "theme_export":
                theme = themes.theme_of(str(args.get("key", "")), c.settings.custom_themes)
                if theme is None:
                    raise CallError("That theme is gone.")
                return web.json_response({"ok": True, "data": themes.export_json(theme)})
            if name == "feedback_link":  # The server's form, opened by the desktop app; the address is never shown.
                server = (c.settings.backend_url or main_server()).strip().rstrip("/")
                if not server:
                    raise CallError("Feedback needs your Ignite account server, which this version does not have.")
                return web.json_response({"ok": True, "data": {"url": f"{server}/feedback?version={__version__}"}})
            if name == "api_addresses":  # Asked for, not in the state: the command address carries the control key.
                return web.json_response({"ok": True, "data": {
                    "events": c.overlay.api_url("/ws", websocket=True),
                    "command": c.overlay.api_url("/commands/skip_song", control=True)}})
            if name == "overlay_link":
                page, theme = str(args.get("page", "")), str(args.get("theme", ""))[:40]
                if page not in self._links():
                    raise CallError("Ignite doesn't have that overlay.")
                return web.json_response({"ok": True, "data": {"url": c.hosted_link(page, theme),
                                                               "local": c.backup_link(page, theme)}})
            if name == "checklist":
                checks = await self._with_callback(c.run_checklist)
                return web.json_response({"ok": True, "data": [{**dataclasses.asdict(check),
                                                                "detail": scrub(check.detail)} for check in checks]})
            if name == "obs_overlays":
                return web.json_response({"ok": True, "data": await self._with_callback(c.overlays_in_obs)})
            if name == "tuning":
                return web.json_response({"ok": True, "data": await self._tuning(str(args.get("upload", "unknown")))})
        except asyncio.TimeoutError as error:
            raise CallError("That is taking too long. Try again in a moment.") from error
        raise CallError("Ignite doesn't take that request.")

    async def _tuning(self, upload: str) -> dict:
        """What OBS has now, what this computer can manage, and what Ignite suggests changing."""
        from ignite_live.setup import tuning

        c = self.controller
        hardware = await self._with_callback(c.detect_hardware, 60)
        current = await self._with_callback(lambda done: c.read_tuning(done, done), 60)
        if isinstance(current, BaseException):
            raise CallError("Ignite couldn't read your OBS settings. Is OBS running and connected?")
        target = c.stream_target
        vertical = bool(target and target.kind == "vertical")
        rec = tuning.recommend(hardware, upload if upload in ("slow", "ok", "fast", "unknown") else "unknown", current.base)
        self._recommendation = rec  # What "apply_tuning" then uses, so the interface never sends settings itself.
        return {
            "hardware": {"threads": hardware.threads, "ram_gb": hardware.ram_gb, "gpus": list(hardware.gpu_names),
                         "system": hardware.system, "detected": hardware.detected, "tier": tuning.tier_of(hardware)},
            "current": {**dataclasses.asdict(current), "base": list(current.base), "output": list(current.output)},
            "rows": [dataclasses.asdict(row) for row in tuning.rows(current, rec, vertical)],
            "notes": list(rec.notes),
            "by_hand": tuning.why_by_hand(current, vertical),
            "can_undo": bool(c.settings.tuning_backup),
        }

    @staticmethod
    def _viewer(viewer) -> dict:
        return {"key": viewer.key, "name": viewer.name, "platform": viewer.platform, "points": viewer.points,
                "messages": viewer.messages, "minutes": viewer.minutes, "coins": viewer.coins, "likes": viewer.likes,
                "first_seen": viewer.first_seen, "last_seen": viewer.last_seen}

    def _report(self, started: float) -> dict:
        """One finished stream in full: the numbers, the quiet moments, songs, games and clips."""
        wanted = analytics.file_name(started)
        path = next((p for p in self.controller.saved_streams() if p.name == wanted), None)
        data = path and analytics.load(path)
        if not data:
            raise CallError("That stream report is gone.")
        return {"title": str(data.get("title", ""))[:120], "started": data.get("started"),
                **analytics.summary(data), "drops": analytics.drops(data), "songs": analytics.song_stats(data)[:20],
                "games": analytics.game_stats(data)[:20], "clips": analytics.clips(data)[:40],
                "minutes": [{k: v for k, v in m.items() if isinstance(v, (int, float, str))}
                            for m in data.get("minutes", []) if isinstance(m, dict)][:600],
                "csv": analytics.to_csv(data)}

    # Pictures: kept on disk, so a profile picture is downloaded once.

    @staticmethod
    def _image_allowed(url: str, cover: bool) -> bool:
        """Chat pictures come from strangers, so only the platforms' own hosts. Album art also allows the hosts
        Ignite's own song lookup returns."""
        if allowed_image_url(url):
            return True
        if not cover:
            return False
        parts = urlsplit(url)
        host = (parts.hostname or "").lower()
        return parts.scheme == "https" and any(host == h or host.endswith("." + h) for h in COVER_HOSTS)

    async def _image(self, request: web.Request) -> web.Response:
        url = request.query.get("url", "")
        if not self._image_allowed(url, request.query.get("kind") == "cover"):
            raise web.HTTPNotFound()
        data = await asyncio.to_thread(self.images.fresh, url)
        if data is None:
            data = await asyncio.to_thread(self._download, url)
        if data is None:
            data = await asyncio.to_thread(self.images.stale, url)  # Expired address: the old copy beats a blank.
        kind = image_kind(data) if data else ""
        if not kind:
            raise web.HTTPNotFound()
        return web.Response(body=data, content_type=kind, headers={
            "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})

    def _download(self, url: str) -> bytes | None:
        try:
            status, data = urllib_transport("GET", url, {"User-Agent": USER_AGENT}, None)
        except TransportError:
            return None
        if status != 200 or not data or len(data) > IMAGE_MAX or not image_kind(data):
            return None
        self.images.save(url, data)
        return data

    # The dashboard background: your own picture, kept in its own folder, hue/blur/dim done in CSS by the renderer.

    def _bg_folder(self):  # noqa: ANN202 (Path, kept lazy so the folder isn't made until something is saved there)
        return self.controller.settings_path.parent / BG_FOLDER

    async def _bg_file(self, request: web.Request) -> web.Response:
        """The picture named by ``?name=`` (one of your uploads), or else by ``bg_source`` ("file:<name>"); 404 otherwise."""
        library = self.controller.settings.bg_library
        asked = request.query.get("name", "")
        if asked:
            if asked not in library or Path(asked).name != asked:
                raise web.HTTPNotFound()
            name = asked
        else:
            kind, _, name = self.controller.settings.bg_source.partition(":")
            if kind != "file" or not name or Path(name).name != name:
                raise web.HTTPNotFound()
        try:
            data = await asyncio.to_thread((self._bg_folder() / name).read_bytes)
        except OSError:
            raise web.HTTPNotFound() from None
        content = image_kind(data)
        if not content:
            raise web.HTTPNotFound()
        return web.Response(body=data, content_type=content, headers={"Cache-Control": "private, no-cache"})

    async def _set_background_file(self, args: dict) -> web.Response:
        """A picture of yours, chosen through the system's file dialog (Electron passes its local path)."""
        path = Path(str(args.get("path", "")))
        try:
            size = await asyncio.to_thread(lambda: path.stat().st_size)
        except OSError as error:
            raise CallError("Couldn't read that file.") from error
        if size > BG_MAX_FILE:
            raise CallError("That picture is too big (25 MB at most).")
        data = await asyncio.to_thread(path.read_bytes)
        kind = image_kind(data)
        if not kind:
            raise CallError("That file isn't a picture Ignite can use.")
        folder = self._bg_folder()
        await asyncio.to_thread(folder.mkdir, parents=True, exist_ok=True)
        ext = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}[kind]
        name = f"bg-{int(time.time())}{ext}"
        await asyncio.to_thread((folder / name).write_bytes, data)
        c = self.controller
        # Uploads are kept: each one stays in the library until you remove it. The oldest go past the limit.
        library = [*c.settings.bg_library, name][-BG_LIBRARY_MAX:]
        dropped = [old for old in c.settings.bg_library if old not in library]
        new = dataclasses.replace(c.settings, bg_source=f"file:{name}", bg_library=library,
                                  bg_mode=c.settings.bg_mode if c.settings.bg_mode != "off" else "subtle")
        c.runtime.to_ui(c.save_settings, new)
        for old in dropped:
            self._forget_bg_file(old)
        return web.json_response({"ok": True})

    async def _remove_background_file(self, args: dict) -> web.Response:
        """Takes one of your uploaded pictures out of the library and deletes its file."""
        c = self.controller
        name = str(args.get("name", ""))
        if name not in c.settings.bg_library:
            raise CallError("That picture isn't in your backgrounds.")
        library = [item for item in c.settings.bg_library if item != name]
        current = c.settings.bg_source == f"file:{name}"
        new = dataclasses.replace(c.settings, bg_library=library, bg_source="" if current else c.settings.bg_source)
        c.runtime.to_ui(c.save_settings, new)
        self._forget_bg_file(f"file:{name}")
        return web.json_response({"ok": True})

    def _forget_bg_file(self, source: str) -> None:
        kind, _, name = source.partition(":")
        if kind == "file" and name and Path(name).name == name:
            try:
                (self._bg_folder() / name).unlink()
            except OSError:
                pass
