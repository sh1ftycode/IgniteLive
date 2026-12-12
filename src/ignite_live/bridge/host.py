"""Ignite without a window: everything the desktop app does, for the Electron interface to use.

Started by Electron (``python -m ignite_live.bridge``, or ``ignite-host``). It runs the Controller, and opens the
bridge (``bridge/server.py``) on a free port on this PC. When it is ready it prints one line,
``IGNITE_BRIDGE_READY <port>``, which is how Electron finds it. It exits when Electron closes its input (the pipe
it started it with), so it can't be left running by a crash. Electron keeps one window per PC, so there is no
second copy to stop here.
"""

from __future__ import annotations

import logging
import os
import shutil
import signal
import sys
import threading
import time
from pathlib import Path

from ignite_live import __version__
from ignite_live.bridge.server import Bridge
from ignite_live.controller import Controller
from ignite_live.core import keychain, settings
from ignite_live.core.browser import restore_host_library_path
from ignite_live.core.bundled import import_bundled_keys
from ignite_live.core.logsetup import setup_logging
from ignite_live.core.runtime import Runtime
from ignite_live.core.signals import main as main_thread

READY = "IGNITE_BRIDGE_READY"
BACKUP_NAME = "settings.before-electron.json"


def backup_settings(path: Path) -> bool:
    """Once, before the new interface first touches the settings: a copy of the file as the old one left it.
    Never overwrites an earlier copy, and never stops Ignite from starting."""
    backup = path.with_name(BACKUP_NAME)
    try:
        if path.is_file() and not backup.exists():
            shutil.copy2(path, backup)
            return True
    except OSError:
        logging.getLogger("ignite").warning("Couldn't back up settings.json before the first start", exc_info=True)
    return False


def _quit_when_parent_closes(stop: threading.Event) -> None:
    """Electron holds our stdin open. When it goes (closed window, crash, killed), we quit too."""

    def read() -> None:
        try:
            while sys.__stdin__ is not None and sys.__stdin__.readline():
                pass
        except (OSError, ValueError):
            pass
        stop.set()

    threading.Thread(target=read, name="ignite-parent", daemon=True).start()


def main() -> int:
    setup_logging()
    restore_host_library_path()
    log = logging.getLogger("ignite")
    token = os.environ.pop("IGNITE_BRIDGE_TOKEN", "")
    if len(token) < 24:
        log.error("The interface did not give a secret; refusing to start the bridge")
        return 2
    main_thread.bind()  # Calls from other threads now wait for the loop below.
    keychain.prepare()
    log.info("Ignite %s starting without a window (%s, keychain: %s)", __version__, sys.platform, keychain.backend_name())
    if backup_settings(settings.default_path()):
        log.info("Saved a copy of your settings before the new interface's first start")
    imported = import_bundled_keys()
    if imported:
        log.info("Copied bundled keys into the keychain: %s", ", ".join(imported))
    controller = Controller(Runtime())
    bridge = Bridge(controller, token, int(os.environ.get("IGNITE_BRIDGE_PORT", "0") or 0))
    stop = threading.Event()
    failure: list[BaseException] = []

    def opened(port: int) -> None:
        print(f"{READY} {port}", file=sys.__stdout__, flush=True)
        controller.start()

    def failed(error: BaseException) -> None:
        failure.append(error)
        log.error("The bridge could not start", exc_info=error)
        stop.set()

    controller.runtime.submit(bridge.start(), on_success=opened, on_error=failed)
    _quit_when_parent_closes(stop)
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    main_thread.run(stop)
    closing = time.monotonic()
    try:
        controller.runtime.submit(bridge.stop()).result(2)
    except Exception:  # noqa: BLE001  (shutting down: nothing to do about it)
        pass
    controller.shutdown()
    log.info("Ignite stopped (%.1f s to close)", time.monotonic() - closing)
    return 1 if failure else 0


if __name__ == "__main__":
    raise SystemExit(main())
