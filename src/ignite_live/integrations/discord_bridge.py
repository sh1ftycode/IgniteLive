"""Tell a Discord channel you went live, through a webhook: one post each time you press Go Live in Ignite.

The post is an embed linking to the stream, with the LIVE's title and preview picture when there is one. Chat
isn't sent to Discord. Every post blocks mentions (``allowed_mentions``) and is sent silently; the LIVE's title
comes from the platform, so it is escaped. The text comes from the ``discord.*`` message templates.
Docs: https://discord.com/developers/docs/resources/webhook#execute-webhook
"""

from __future__ import annotations

import asyncio
import logging
import re
from datetime import datetime, timezone
from typing import Callable

import aiohttp

from ignite_live.core.events import PLATFORMS, ConnectionState, StatusChange
from ignite_live.core.http import tls_session
from ignite_live.core.templates import Texts

log = logging.getLogger(__name__)

SOURCE = "discord"
MAX_DESCRIPTION = 4096  # One embed's text.
CHAT_COLOR = 0x8B5CF6
PLATFORM_COLORS = {"tiktok": 0xFE2C55, "twitch": 0x9146FF, "youtube": 0xFF0000}
MAX_POSTS_PER_FLUSH = 2  # With a 2.5 s flush, stays well under 5 posts / 2 s.
READY = "Posts here when you press Go Live"
FLAG_SUPPRESS_EMBEDS = 1 << 2
FLAG_SUPPRESS_NOTIFICATIONS = 1 << 12

WEBHOOK_URL = re.compile(
    r"^https://(?:(?:ptb|canary)\.)?discord(?:app)?\.com/api/(?:v\d+/)?webhooks/\d+/[A-Za-z0-9_-]+$"
)
_MARKDOWN = re.compile(r"([\\*_~`|>#\[\]()<:-])")


class DiscordError(Exception):
    """A safe-to-display Discord error (never includes the webhook URL)."""


def valid_webhook_url(url: str) -> bool:
    return bool(WEBHOOK_URL.match(url.strip()))


def escape(text: str) -> str:
    """Neutralise Discord markdown, masked links, and custom-emoji/mention syntax."""
    text = _MARKDOWN.sub(r"\\\1", " ".join(text.split()))[:500]
    return text.replace("@", "@\u200b")  # Zero-width space: @everyone can't even render as a mention.


def _webhook_name(name: str) -> str:
    name = " ".join(name.split())[:80]
    return name if 1 <= len(name) and "discord" not in name.lower() and "clyde" not in name.lower() else "Ignite"


def live_embed(platform: str, creator: str, text: str, url: str, image: str = "") -> dict:
    """The "went live" post: who, where, a link to the stream and, when there is one, its preview picture."""
    embed = {
        "title": f"{creator} is live on {PLATFORMS.get(platform, platform)}"[:256],
        "url": url,
        "description": text[:MAX_DESCRIPTION],
        "color": PLATFORM_COLORS.get(platform, CHAT_COLOR),
        "timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    if image:
        embed["image"] = {"url": image}
    return embed


class DiscordBridge:
    def __init__(
        self,
        webhook_url: str,
        creator: str,
        on_status: Callable[[StatusChange], None] | None = None,
        flush_interval: float = 2.5,
        sleep: Callable[[float], object] = asyncio.sleep,
        texts: Texts | None = None,
    ) -> None:
        """``creator`` is how the streamer is named in messages, e.g. "@ember"."""
        if not valid_webhook_url(webhook_url):
            raise DiscordError("That isn't a Discord webhook URL (Channel settings → Integrations → Webhooks).")
        self._url = webhook_url.strip()
        self.creator = creator
        self.texts = texts or Texts()
        self._on_status = on_status
        self._flush_interval = flush_interval
        self._sleep = sleep
        self._announcements: list[dict] = []  # "Went live" embeds, waiting for the next flush.
        self._session: aiohttp.ClientSession | None = None
        self._broken = False
        self._degraded = False

    # Called from the event loop thread.

    def announce(self, embed: dict) -> None:
        """A "went live" embed (see live_embed), posted with the next flush."""
        if not self._broken:
            self._announcements = [*self._announcements, embed][-len(PLATFORMS):]

    async def run(self) -> None:
        self._status(ConnectionState.CONNECTED, READY)
        try:
            while not self._broken:
                await self._sleep(self._flush_interval)
                await self.flush()
        finally:
            await self.close()

    async def flush(self, max_posts: int = MAX_POSTS_PER_FLUSH) -> None:
        while self._announcements and max_posts > 0 and not self._broken:
            if not await self._post(embeds=[self._announcements[0]]):
                break  # Kept for the next flush, unless the webhook is gone.
            self._announcements.pop(0)
            max_posts -= 1
        if self._broken:
            self._announcements.clear()

    async def send_test(self) -> None:
        if not await self._post(self.texts.format("discord.test", creator=escape(self.creator))):
            raise DiscordError("Discord didn't accept the test message. Check the webhook URL.")

    async def close(self) -> None:
        if self._session is not None:
            await self._session.close()
            self._session = None

    # Internals.

    def _status(self, state: ConnectionState, detail: str) -> None:
        if self._on_status:
            self._on_status(StatusChange(SOURCE, state, detail))

    async def _post(self, content: str = "", embeds: list[dict] | None = None, attempts: int = 4) -> bool:
        """Plain text (no link previews) or embeds; always silent and never pinging anyone."""
        if self._session is None:
            self._session = tls_session(timeout=aiohttp.ClientTimeout(total=15))
        payload = {
            # Discord refuses webhook names containing "discord"; fall back rather than fail every post.
            "username": _webhook_name(self.texts.format("discord.name", creator=self.creator)),
            "allowed_mentions": {"parse": []},
        }
        if embeds:
            payload.update(embeds=embeds, flags=FLAG_SUPPRESS_NOTIFICATIONS)
        else:
            payload.update(content=content, flags=FLAG_SUPPRESS_EMBEDS | FLAG_SUPPRESS_NOTIFICATIONS)
        for attempt in range(attempts):
            try:
                async with self._session.post(self._url, json=payload) as response:
                    if response.status in (200, 204):
                        if self._degraded:
                            self._degraded = False
                            self._status(ConnectionState.CONNECTED, READY)
                        if response.headers.get("X-RateLimit-Remaining") == "0":
                            await self._sleep(float(response.headers.get("X-RateLimit-Reset-After", 1)))
                        return True
                    if response.status == 429:
                        body = await response.json(content_type=None)
                        await self._sleep(float(body.get("retry_after", 1)) + 0.1)
                        continue
                    if response.status in (401, 403, 404):
                        self._broken = True
                        self._status(ConnectionState.ERROR, "Discord rejected the webhook. It may have been deleted.")
                        return False
                    log.warning("Discord webhook returned HTTP %s", response.status)
            except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
                log.warning("Discord webhook post failed: %s", type(error).__name__)
            await self._sleep(2 ** attempt)
        self._degraded = True
        self._status(ConnectionState.DEGRADED, "Discord isn't answering. Trying again shortly.")
        return False
