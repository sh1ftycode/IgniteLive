"""TikTok LIVE chat, read by the desktop app from TikTok's own LIVE page (desktop/main/tiktok.js).

The Electron app runs a loopback service and hands its address and secret to this core
(``IGNITE_TIKTOK_URL``, ``IGNITE_TIKTOK_TOKEN``). Each request reads one creator's chat as
one JSON message per line, until the LIVE ends or the connection drops. This adapter owns
reconnection, the statuses, and turning those messages into ``ignite_live.core.events`` types.

Licensing: the app decodes TikTok's messages with tiktok-live-connector, which is AGPL-3.0.
Keep TikTok reading in the desktop app, out of ``ignite_live.server``.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
import urllib.error
import urllib.request
from typing import Any, Callable

import aiohttp

from ignite_live.core.backoff import MAX_BACKOFF_SECONDS, backoff_delay  # noqa: F401 (re-exported)
from ignite_live.core.events import (
    ChannelStats,
    ChatComment,
    ChatEvent,
    ChatFollow,
    ChatGift,
    ChatJoin,
    ChatLike,
    ChatShare,
    ChatUser,
    ConnectionState,
    LiveStatus,
    StatusChange,
    ViewerCount,
)
from ignite_live.core.http import tls_session

log = logging.getLogger(__name__)

SOURCE = "tiktok"
OFFLINE_POLL_SECONDS = 60.0
LIVE_CONFIRM_S = 8.0  # A chat that stays connected this long is a LIVE. TikTok also connects to offline rooms.
READ_TIMEOUT_S = 45.0  # The service sends something every 15 s; silence this long means the stream is stuck.
SERVICE_URL_ENV = "IGNITE_TIKTOK_URL"
SERVICE_TOKEN_ENV = "IGNITE_TIKTOK_TOKEN"
SEND_TIMEOUT_S = 30.0  # The app spaces comments out and waits for TikTok to take each one.


def service_from_env() -> tuple[str, str] | None:
    """The desktop app's TikTok service: (address, secret), or None when this core runs without the app."""
    url, token = os.environ.get(SERVICE_URL_ENV, ""), os.environ.get(SERVICE_TOKEN_ENV, "")
    return (url.rstrip("/"), token) if url.startswith("http://127.0.0.1:") and token else None


class TikTokPageError(ValueError):
    """The TikTok page did not do something. The message says why, in words for the streamer (a ValueError: shown as is)."""


def _post(path: str, body: dict, service: tuple[str, str] | None) -> dict:
    """POST to the app's TikTok service. Raises TikTokPageError with the service's reason, or a plain one."""
    service = service or service_from_env()
    if not service:
        raise TikTokPageError("This works from the Ignite app. Open Ignite and try again.")
    url, token = service
    request = urllib.request.Request(f"{url}{path}", data=json.dumps(body).encode(), method="POST",
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # Loopback: never through a proxy.
        with opener.open(request, timeout=SEND_TIMEOUT_S) as response:
            answer = json.loads(response.read() or b"{}")
            return answer if isinstance(answer, dict) else {}
    except urllib.error.HTTPError as error:
        try:
            reason = json.loads(error.read() or b"{}").get("error", "")
        except (ValueError, AttributeError):
            reason = ""
        raise TikTokPageError(str(reason or "TikTok's page did not do that.")) from None
    except (OSError, TimeoutError, ValueError) as error:
        log.info("TikTok: the app's TikTok service did not answer %s: %s", path, error)
        raise TikTokPageError("TikTok's page did not answer. Try again.") from None


def send_comment(text: str, service: tuple[str, str] | None = None) -> None:
    """Say ``text`` in the LIVE's chat, as the streamer, from the app's TikTok page. Blocking.

    Raises TikTokPageError when it was not sent.
    """
    _post("/tiktok/send", {"text": text}, service)


def moderate(user_id: str, action: str, service: tuple[str, str] | None = None) -> str:
    """Mute a viewer for this LIVE ("mute"), through the menus on the app's TikTok page. ``user_id`` is TikTok's
    numeric id. Blocking.

    Returns TikTok's own words for what it did. Raises TikTokPageError when it was not done.
    """
    return str(_post("/tiktok/moderate", {"user_id": user_id, "action": action}, service).get("message") or "Done.")


def signed_in_account(service: tuple[str, str] | None = None) -> dict:
    """The TikTok account the app's page is signed in as. Blocking.

    {"available", "connected", "username", "moderation"}: the shape of the controller's tiktok_account.
    "available" is False when this core runs without the app.
    """
    if not (service or service_from_env()):
        return {"available": False, "connected": False, "username": "", "moderation": False}
    answer = _post("/tiktok/account", {}, service)
    signed_in = bool(answer.get("signed_in"))
    username = str(answer.get("username") or "") if signed_in else ""
    return {"available": True, "connected": signed_in, "username": username, "moderation": signed_in}


def _count(value: Any) -> int | None:
    """A non-negative count, or None when it's missing or not a number."""
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if number >= 0 else None


def _user(raw: Any) -> ChatUser:
    r = raw if isinstance(raw, dict) else {}
    unique_id = str(r.get("id") or "")[:64]
    return ChatUser(
        unique_id=unique_id,
        nickname=str(r.get("name") or unique_id)[:64],
        is_moderator=bool(r.get("mod")),
        is_follower=bool(r.get("follower")),
        is_host=bool(r.get("host")),
        avatar_url=str(r.get("avatar") or ""),
        user_id=str(r.get("uid") or ""),
    )


def events_from(message: dict, now_ms: int) -> list[ChatEvent]:
    """The events in one message from the service (most hold one; a like also carries the stream's total)."""
    kind = message.get("t")
    if kind == "comment":
        text = str(message.get("text") or "")
        return [ChatComment(_user(message.get("user")), text, _count(message.get("at")) or now_ms)] if text else []
    if kind == "gift":
        return [ChatGift(_user(message.get("user")), str(message.get("gift") or "a gift"),
                         _count(message.get("count")) or 1, str(message.get("image") or ""),
                         _count(message.get("diamonds")) or 0, streaking=bool(message.get("streaking")))]
    if kind == "follow":
        return [ChatFollow(_user(message.get("user")))]
    if kind == "share":
        return [ChatShare(_user(message.get("user")))]
    if kind == "join":
        user = _user(message.get("user"))
        return [ChatJoin(user)] if user.unique_id else []
    if kind == "like":
        out: list[ChatEvent] = []
        count = _count(message.get("count"))
        if count:
            out.append(ChatLike(_user(message.get("user")), count))
        return out
    if kind == "viewers":
        return [ViewerCount(_count(message.get("count")) or 0)]
    if kind == "stats":
        followers, likes = _count(message.get("followers")), _count(message.get("likes"))
        return [ChannelStats(SOURCE, followers=followers, likes=likes)] if followers is not None or likes is not None else []
    return []


class TikTokChat:
    """Keeps one creator's LIVE chat connected until stopped.

    Run ``await chat.run()`` as a task and end it with ``await chat.stop()`` (cancelling is safe too).
    """

    def __init__(
        self,
        unique_id: str,
        on_event: Callable[[ChatEvent], None],
        on_status: Callable[[StatusChange], None],
        service: tuple[str, str] | None = None,
        sleep: Callable[[float], Any] = asyncio.sleep,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.unique_id = "@" + unique_id.strip().lstrip("@")
        if self.unique_id == "@":
            raise ValueError("Enter a TikTok username.")
        self._on_event = on_event
        self._on_status = on_status
        self._service = service or service_from_env()
        self._sleep = sleep
        self._clock = clock
        self._stopping = False
        self._wake = asyncio.Event()
        self._response: aiohttp.ClientResponse | None = None
        self._connected_at_ms = 0
        self._likes = -1  # The stream's like total as last reported, so it's sent on only when it changes.
        self._live = False  # Whether the room is confirmed live (sent as LiveStatus, never from the connection alone).
        self._confirm: asyncio.Task | None = None
        # The LIVE being read, for Discord's "went live" post: its title and cover picture ("" when not known).
        self.live_title = ""
        self.live_picture = ""

    def _status(self, state: ConnectionState, detail: str = "") -> None:
        self._on_status(StatusChange(SOURCE, state, detail))

    async def stop(self) -> None:
        """Disconnect; ``run()`` then returns on its own."""
        self._stopping = True
        self._wake.set()
        if self._response is not None:
            self._response.close()

    def _set_live(self, live: bool) -> None:
        """Tell the app whether the room is live. Only a change is sent."""
        if not live and self._confirm is not None:
            self._confirm.cancel()
            self._confirm = None
        if live != self._live:
            self._live = live
            self._on_event(LiveStatus(SOURCE, live))

    async def _confirm_live(self) -> None:
        await asyncio.sleep(LIVE_CONFIRM_S)
        if not self._stopping:
            self._set_live(True)

    async def _wait(self, seconds: float) -> None:
        """Sleep, but wake early when stopped."""
        if self._sleep is not asyncio.sleep:  # Tests.
            await self._sleep(seconds)
            return
        try:
            await asyncio.wait_for(self._wake.wait(), seconds)
        except asyncio.TimeoutError:
            pass

    async def run(self) -> None:
        try:
            await self._run()
        finally:
            self._set_live(False)

    async def _run(self) -> None:
        if self._service is None:
            self._status(ConnectionState.ERROR, "TikTok chat is read by the Ignite app. Open Ignite to read it.")
            return
        attempt = 0
        delay: float | None = 0.0
        session = tls_session(timeout=aiohttp.ClientTimeout(total=None, sock_connect=10, sock_read=READ_TIMEOUT_S))
        try:
            while not self._stopping:
                self._status(ConnectionState.CONNECTING, f"Connecting to {self.unique_id}…")
                try:
                    delay, attempt = await self._read(session, attempt)
                except (aiohttp.ClientError, asyncio.TimeoutError, OSError, ValueError) as error:
                    if self._stopping:
                        break
                    log.warning("TikTok chat connection failed: %s", type(error).__name__)
                    attempt += 1
                    delay = backoff_delay(attempt)
                    self._status(ConnectionState.DEGRADED, f"Chat connection lost. Retrying in {int(delay)}s.")
                finally:
                    self._response = None
                    self._set_live(False)
                    self.live_title = self.live_picture = ""
                if delay is None or self._stopping:
                    break
                await self._wait(delay)
        finally:
            await session.close()
        if not self._stopping and delay is None:
            return  # Gave up (a wrong name): the error stays shown.
        self._status(ConnectionState.OFFLINE)

    async def _read(self, session: aiohttp.ClientSession, attempt: int) -> tuple[float | None, int]:
        """One connection, read until it ends. Returns the wait before the next (None: don't try again)."""
        url, token = self._service
        async with session.post(f"{url}/tiktok/chat", headers={"Authorization": f"Bearer {token}"},
                                json={"user": self.unique_id}) as response:
            if response.status != 200:
                raise aiohttp.ClientResponseError(response.request_info, (), status=response.status)
            self._response = response
            async for raw in response.content:
                if self._stopping:
                    return 0.0, attempt
                try:
                    message = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(message, dict):
                    continue
                ending = self._handle(message, attempt)
                if ending is not None:
                    return ending
        if self._stopping:
            return 0.0, attempt
        attempt += 1  # Closed without saying why: the app is going, or the service restarted.
        delay = backoff_delay(attempt)
        self._status(ConnectionState.DEGRADED, f"Chat connection lost. Retrying in {int(delay)}s.")
        return delay, attempt

    def _handle(self, message: dict, attempt: int) -> tuple[float | None, int] | None:
        """One message. Returns (wait, attempt) when it ends the connection."""
        kind = message.get("t")
        if kind == "connected":
            room = message.get("room") if isinstance(message.get("room"), dict) else {}
            self.live_title = str(room.get("title") or "")[:200]
            self.live_picture = str(room.get("cover") or "")
            self._connected_at_ms = int(self._clock() * 1000)
            self._likes = -1
            self._status(ConnectionState.CONNECTED, f"Reading chat for {self.unique_id}")
            if self._confirm is not None:
                self._confirm.cancel()
            self._confirm = asyncio.get_running_loop().create_task(self._confirm_live())
            for event in events_from({**room, "t": "stats"}, self._connected_at_ms):
                self._on_event(event)
            return None
        if kind == "end":
            if message.get("reason") == "ended":
                self._status(ConnectionState.DEGRADED, f"{self.unique_id} ended the LIVE. Waiting for the next one.")
                return OFFLINE_POLL_SECONDS, 0
            attempt += 1
            delay = backoff_delay(attempt)
            self._status(ConnectionState.DEGRADED, f"Chat connection lost. Retrying in {int(delay)}s.")
            return delay, attempt
        if kind == "error":
            return self._failed(message, attempt)
        if kind == "comment":
            at = _count(message.get("at")) or 0
            if at and at < self._connected_at_ms - 5000:  # Said before this connection: commands must not rerun.
                log.info("Skipped a TikTok comment from before this connection (%s)", self.unique_id)
                return None
        if kind == "like":
            total = _count(message.get("total"))
            if total and total != self._likes:  # The stream's running total, for the stats row.
                self._likes = total
                self._on_event(ChannelStats(SOURCE, likes=total))
        for event in events_from(message, int(self._clock() * 1000)):
            self._on_event(event)
        return None

    def _failed(self, message: dict, attempt: int) -> tuple[float | None, int]:
        kind = message.get("kind")
        if kind == "offline":
            self._status(ConnectionState.DEGRADED, f"{self.unique_id} is not live. Checking again in 60s.")
            return OFFLINE_POLL_SECONDS, 0
        if kind == "name":
            self._status(ConnectionState.ERROR, f"TikTok has no user {self.unique_id}. Check the name.")
            return None, attempt
        attempt += 1
        delay = backoff_delay(attempt)
        log.warning("TikTok chat connection failed: %s", str(message.get("message") or "")[:300])
        self._status(ConnectionState.DEGRADED, f"Chat connection lost. Retrying in {int(delay)}s.")
        return delay, attempt
