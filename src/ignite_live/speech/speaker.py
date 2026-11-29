"""The voice: a short queue of messages, skip, mute, and status, for three kinds of voices.

- **Edge** and **TikTok** voices (``speech/voices.py``) are fetched online as MP3 in the background (the next
  message is fetched while one plays).
- **System** voices are this computer's own voices, read by the browser engine of the Electron interface.

Nothing is played here. Each message goes out as a ``send`` job (``{"id", "kind", ...}``). The interface plays it
and answers with ``finished(id)`` when it ends. OBS hears the sound like any other app on this PC.
Lives on the main thread.
"""

from __future__ import annotations

import base64
import logging
from collections import deque
from dataclasses import dataclass, replace
from typing import Callable

from ignite_live.core.events import ConnectionState, StatusChange
from ignite_live.core.signals import Signal, Timer
from ignite_live.core.settings import Settings
from ignite_live.speech.voices import PROVIDERS, TIKTOK_VOICES, VoiceError

SOURCE = "tts"
PREFETCH = 2  # Online voices: how many queued messages are fetched ahead.
WATCHDOG_MIN_S = 8  # A message the interface never reports as finished is given up on after this long.
WATCHDOG_PER_CHAR_S = 0.12
log = logging.getLogger("ignite")

# fetch(settings, text, on_audio, on_error): get MP3 audio off the main thread; callbacks arrive on the main thread.
Fetch = Callable[[Settings, str, Callable[[bytes], None], Callable[[BaseException], None]], None]
# send(job): hand a job to the interface. The controller wires this to the bridge.
Send = Callable[[dict], None]


def provider_of(s: Settings) -> str:
    return s.tts_provider if s.tts_provider in PROVIDERS else "edge"


@dataclass(eq=False)
class Message:
    text: str
    state: str = "waiting"  # waiting → loading → ready | failed (online voices only)
    audio: bytes = b""


class Speaker:
    status = Signal(object)  # StatusChange

    def __init__(self, fetch: Fetch | None = None, send: Send | None = None) -> None:
        self._fetch = fetch
        self._send = send or (lambda job: None)
        self._provider = "edge"
        self._settings = Settings()
        self._ready = False  # A voice is set up (for chat, or for a Preferences test).
        self._enabled = False  # Chat is read aloud (Preferences → Text to speech → Read chat aloud).
        self._queue: deque[Message] = deque()
        self._max_queue = 10
        self._muted = False
        self._current: int | None = None  # The id of the job the interface is playing now.
        self._next_id = 0
        self._watchdog: Timer | None = None
        self._troubled = False  # The last online fetch failed; the next success clears the status.
        self._system_voices: list[str] = []  # Reported by the interface (its speech engine's voice list).

    # Settings.

    def configure(self, s: Settings) -> None:
        self._enabled = s.tts_enabled
        if not s.tts_enabled:
            self.clear()
            self._ready = False
            self._status(ConnectionState.OFFLINE, "Off. Turn it on in File → Preferences → Text to speech.")
            return
        provider = provider_of(s)
        if provider != self._provider:
            self.clear()
        self._provider, self._settings = provider, s
        self._max_queue = max(1, s.tts_max_queue)
        self._ready = self._configure_system(s) if provider == "system" else self._configure_online(s)

    def _configure_online(self, s: Settings) -> bool:
        if self._provider == "tiktok":
            voice = TIKTOK_VOICES.get(s.tts_tiktok_voice, s.tts_tiktok_voice)
            self._status(ConnectionState.CONNECTED, f"Ready (TikTok: {voice})")
        else:
            self._status(ConnectionState.CONNECTED, f"Ready (Edge: {s.tts_edge_voice})")
        return True

    def _configure_system(self, s: Settings) -> bool:
        current = s.tts_voice or "default voice"
        self._status(ConnectionState.CONNECTED, f"Ready ({current})")
        return True

    def set_system_voices(self, names: list[str]) -> None:
        """The interface's voice list (what its speech engine reports). Kept for Preferences."""
        self._system_voices = [str(name) for name in names if str(name).strip()][:200]

    def voices(self, engine_name: str) -> list[str]:
        """This computer's voices (Preferences, system voices). The interface reports them."""
        return list(self._system_voices)

    # Speaking.

    @property
    def queued(self) -> int:
        return len(self._queue)

    def say(self, text: str) -> None:
        if not self._ready or not self._enabled or self._muted:
            return
        if len(self._queue) >= self._max_queue:
            self._queue.popleft()  # Keep up with chat: drop the oldest waiting message.
        self._queue.append(Message(text))
        self._pump()

    def test(self, s: Settings, text: str) -> None:
        """Say ``text`` with these settings now, even if text to speech is off (chat stays quiet then)."""
        self.configure(replace(s, tts_enabled=True))
        self._enabled = s.tts_enabled
        self._queue.clear()
        self._stop_current()
        self._queue.append(Message(text))
        self._pump()

    def skip(self) -> None:
        self._stop_current()
        self._pump()

    def clear(self) -> None:
        self._queue.clear()
        self._stop_current()

    @property
    def muted(self) -> bool:
        return self._muted

    def set_muted(self, muted: bool) -> None:
        self._muted = muted
        if muted:
            self.clear()

    def finished(self, job_id: int) -> None:
        """The interface says job ``job_id`` has ended (or failed). Old or unknown ids are ignored."""
        if job_id != self._current:
            return
        self._job_over()
        self._pump()

    def _job_over(self) -> None:
        self._current = None
        if self._watchdog is not None:
            self._watchdog.stop()
            self._watchdog = None

    def _stop_current(self) -> None:
        if self._current is not None:
            self._send({"op": "stop", "id": self._current})
            self._job_over()

    def _pump(self) -> None:
        if not self._ready:
            return
        online = self._provider != "system"
        if online:
            for message in list(self._queue)[:PREFETCH]:
                if message.state == "waiting":
                    self._load(message)
        while self._current is None and self._queue:
            head = self._queue[0]
            if not online:
                self._queue.popleft()
                self._start({"kind": "system", "text": head.text, "voice": self._settings.tts_voice,
                             "rate": max(-100, min(100, self._settings.tts_rate)) / 100,
                             "pitch": max(-100, min(100, self._settings.tts_pitch)) / 100,
                             "volume": max(0, min(100, self._settings.tts_volume)) / 100}, head.text)
            elif head.state == "failed":
                self._queue.popleft()
                continue
            elif head.state == "ready":
                self._queue.popleft()
                log.info("Speaking %d characters (%d bytes of audio)", len(head.text), len(head.audio))
                self._start({"kind": "audio", "audio": base64.b64encode(head.audio).decode("ascii"),
                             "volume": max(0, min(100, self._settings.tts_volume)) / 100,
                             "rate": self._playback_rate()}, head.text)
            break

    def _playback_rate(self) -> float:
        if self._provider == "tiktok":
            # TikTok's voices have no speed setting: play them faster or slower instead.
            return 1 + max(-100, min(100, self._settings.tts_rate)) / 200
        return 1.0  # Edge applies speed and pitch itself.

    def _start(self, job: dict, text: str) -> None:
        self._next_id += 1
        self._current = self._next_id
        self._send({"id": self._current, **job})
        self._arm_watchdog(text)

    def _arm_watchdog(self, text: str) -> None:
        if self._watchdog is not None:
            self._watchdog.stop()
        seconds = max(WATCHDOG_MIN_S, len(text) * WATCHDOG_PER_CHAR_S)
        self._watchdog = Timer(interval=int(seconds * 1000), repeat=False)
        job_id = self._current
        self._watchdog.timeout.connect(lambda: self._timed_out(job_id))
        self._watchdog.start()

    def _timed_out(self, job_id: int | None) -> None:
        if job_id is None or job_id != self._current:
            return
        log.warning("A voice message never reported that it ended; moving on")
        self._send({"op": "stop", "id": job_id})
        self._job_over()
        self._pump()

    def _load(self, message: Message) -> None:
        if self._fetch is None:
            message.state = "failed"
            return
        message.state = "loading"

        def loaded(audio: bytes) -> None:
            message.state, message.audio = "ready", audio
            if self._troubled:
                self._troubled = False
                self._configure_online(self._settings)  # Back to "Ready".
            self._pump()

        def failed(error: BaseException) -> None:
            message.state = "failed"
            self._troubled = True
            safe = isinstance(error, VoiceError)
            self._status(ConnectionState.ERROR if safe and error.fatal else ConnectionState.DEGRADED,
                         str(error) if safe else "Couldn't get that message's audio.")
            self._pump()

        self._fetch(self._settings, message.text, loaded, failed)

    def _status(self, state: ConnectionState, detail: str) -> None:
        self.status.emit(StatusChange(SOURCE, state, detail))
