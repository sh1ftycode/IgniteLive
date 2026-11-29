"""Signals, timers and the main thread, without Qt.

Ignite's core used to run on Qt's event loop: signals were Qt signals, timers were QTimer, and work from other
threads was queued onto the main thread. This module keeps those same rules with plain Python:

- ``Signal`` is a class attribute that gives each object its own signal. ``connect`` / ``disconnect`` / ``emit``
  work as they did. A signal emitted on the main thread calls its slots straight away. A signal emitted on any
  other thread queues each call onto the main thread, the way Qt's automatic connection did.
- ``MainThread`` is the queue the main thread drains. The host process runs it as its event loop (``run``).
  Before it is bound (tests, or code run before the loop starts) queued calls simply run at once.
- ``Timer`` is a QTimer stand-in: it fires on the main thread after ``interval`` milliseconds, once or repeating.
"""

from __future__ import annotations

import logging
import queue
import threading
from typing import Any, Callable

log = logging.getLogger("ignite")


class MainThread:
    """The queue of calls that must run on the main thread."""

    def __init__(self) -> None:
        self._queue: queue.Queue[Callable[[], None]] = queue.Queue()
        self._ident: int | None = None

    def bind(self) -> None:
        """Call from the thread that will run ``run``. From now on, calls from other threads are queued."""
        self._ident = threading.get_ident()

    def is_main(self) -> bool:
        return self._ident is None or threading.get_ident() == self._ident

    def post(self, fn: Callable[[], None]) -> None:
        """Run ``fn`` on the main thread. Right away when already there, or when no loop is running."""
        if self.is_main():
            _call(fn)
        else:
            self._queue.put(fn)

    def run(self, stop: threading.Event) -> None:
        """Run queued calls until ``stop`` is set. Blocks: this is the main loop."""
        while not stop.is_set():
            try:
                fn = self._queue.get(timeout=0.05)
            except queue.Empty:
                continue
            _call(fn)


main = MainThread()


def _call(fn: Callable[..., Any], *args: Any) -> None:
    try:
        fn(*args)
    except Exception:  # A slot that fails must not stop the others or the loop (Qt printed and went on too).
        log.exception("An event handler failed")


class BoundSignal:
    """One object's signal: its slots, and ``emit`` to call them."""

    def __init__(self) -> None:
        self._slots: list[Callable[..., Any]] = []
        self._lock = threading.Lock()

    def connect(self, slot: Callable[..., Any], *_ignored: Any) -> Callable[..., Any]:
        with self._lock:
            self._slots.append(slot)
        return slot

    def disconnect(self, slot: Callable[..., Any] | None = None) -> None:
        with self._lock:
            if slot is None:
                self._slots.clear()
            elif slot in self._slots:
                self._slots.remove(slot)

    def emit(self, *args: Any) -> None:
        with self._lock:
            slots = list(self._slots)
        for slot in slots:
            if main.is_main():
                _call(slot, *args)
            else:
                main.post(lambda s=slot, a=args: _call(s, *a))


class Signal:
    """Declare on a class: ``changed = Signal(object)``. Each instance gets its own ``BoundSignal``."""

    def __init__(self, *_types: Any) -> None:
        self._attr = "_signal_"

    def __set_name__(self, owner: type, name: str) -> None:
        self._attr = f"_signal_{name}"

    def __get__(self, obj: Any, objtype: type | None = None) -> Any:
        if obj is None:
            return self
        bound = obj.__dict__.get(self._attr)
        if bound is None:
            bound = obj.__dict__.setdefault(self._attr, BoundSignal())
        return bound


class Timer:
    """A QTimer stand-in. ``timeout`` fires on the main thread."""

    def __init__(self, parent: Any = None, interval: int = 0, repeat: bool = True) -> None:
        self.interval = int(interval)
        self.timeout = BoundSignal()
        self._timer: threading.Timer | None = None
        self._repeat = repeat
        self._lock = threading.Lock()

    def start(self, interval: int | None = None) -> None:
        if interval is not None:
            self.interval = int(interval)
        self._arm()

    def stop(self) -> None:
        with self._lock:
            if self._timer is not None:
                self._timer.cancel()
                self._timer = None

    def isActive(self) -> bool:  # noqa: N802 (same name as Qt's, which the callers use)
        return self._timer is not None

    def _arm(self) -> None:
        with self._lock:
            timer = threading.Timer(max(0, self.interval) / 1000, self._fire)
            timer.daemon = True
            self._timer = timer
        timer.start()

    def _fire(self) -> None:
        main.post(self._tick)

    def _tick(self) -> None:
        with self._lock:
            if self._timer is None:  # Stopped while this tick was queued.
                return
            if not self._repeat:
                self._timer = None
        if self._repeat:
            self._arm()
        self.timeout.emit()


def single_shot(ms: int, fn: Callable[[], None]) -> None:
    """Run ``fn`` on the main thread after ``ms`` milliseconds (QTimer.singleShot)."""
    timer = Timer(interval=ms, repeat=False)
    timer.timeout.connect(fn)
    timer.start()
