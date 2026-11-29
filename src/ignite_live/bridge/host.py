"""Ignite without a window: everything the desktop app does, for the Electron interface to use.

Started by Electron (``ignite-host``, or ``python -m ignite_live.bridge``). It runs the same Controller as the
old interface, on a Qt event loop with no widgets, and opens the bridge (``bridge/server.py``) on a free port on
this PC. When it is ready it prints one line, ``IGNITE_BRIDGE_READY <port>``, which is how Electron finds it.
It exits when Electron closes its input (the pipe it started it with), so it can't be left running by a crash.
"""

from __future__ import annotations

import logging
import os
import shutil
import signal
import sys
import threading
import time

from PySide6.QtCore import QCoreApplication, QObject, QTimer, Signal

from ignite_live import __version__
from ignite_live.bridge.server import Bridge
from ignite_live.controller import Controller
from ignite_live.core import keychain, settings
from ignite_live.core.browser import restore_host_library_path
from ignite_live.core.bundled import import_bundled_keys
from ignite_live.core.logsetup import setup_logging
from ignite_live.core.runtime import Runtime
from ignite_live.ui.single_instance import SingleInstance, server_name

READY = "IGNITE_BRIDGE_READY"
SHOW = "IGNITE_SHOW"  # Another launch of Ignite asked for the window.
ALREADY_RUNNING = 3  # Exit code: another Ignite (this interface or the older one) is already running.
BACKUP_NAME = "settings.before-electron.json"


def backup_settings(path) -> bool:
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


class _ParentWatch(QObject):
    closed = Signal()


def _quit_when_parent_closes(app: QCoreApplication) -> _ParentWatch:
    """Electron holds our stdin open. When it goes (closed window, crash, killed), we quit too."""
    watch = _ParentWatch()
    watch.closed.connect(app.quit)  # Emitted from the thread below: delivered on the Qt thread.

    def read() -> None:
        try:
            while sys.__stdin__ is not None and sys.__stdin__.readline():
                pass
        except (OSError, ValueError):
            pass
        watch.closed.emit()

    threading.Thread(target=read, name="ignite-parent", daemon=True).start()
    return watch


def main() -> int:
    setup_logging()
    restore_host_library_path()
    log = logging.getLogger("ignite")
    token = os.environ.pop("IGNITE_BRIDGE_TOKEN", "")
    if len(token) < 24:
        log.error("The interface did not give a secret; refusing to start the bridge")
        return 2
    app = QCoreApplication(sys.argv)
    app.setApplicationName("Ignite")
    app.setApplicationVersion(__version__)
    log.info("Ignite %s starting without a window (%s, keychain: %s)", __version__, sys.platform, keychain.backend_name())
    # One Ignite at a time, whichever interface it has: two would fight over the overlay port and every connection.
    instance = SingleInstance(server_name(settings.default_path()), app)
    if instance.already_running():
        log.info("Ignite is already running: asked it to come forward instead of starting another copy")
        return ALREADY_RUNNING
    if not instance.listen():
        log.warning("Couldn't listen for other launches of Ignite; a second copy could start")
    instance.activated.connect(lambda: print(SHOW, file=sys.__stdout__, flush=True))
    if backup_settings(settings.default_path()):
        log.info("Saved a copy of your settings before the new interface's first start")
    imported = import_bundled_keys()
    if imported:
        log.info("Copied bundled keys into the keychain: %s", ", ".join(imported))
    controller = Controller(Runtime())
    bridge = Bridge(controller, token, int(os.environ.get("IGNITE_BRIDGE_PORT", "0") or 0))
    started = threading.Event()
    failure: list[BaseException] = []

    def opened(port: int) -> None:
        print(f"{READY} {port}", file=sys.__stdout__, flush=True)
        started.set()
        controller.start()

    def failed(error: BaseException) -> None:
        failure.append(error)
        log.error("The bridge could not start", exc_info=error)
        app.quit()

    controller.runtime.submit(bridge.start(), on_success=opened, on_error=failed)
    watch = _quit_when_parent_closes(app)  # noqa: F841 (kept alive for the run)
    signal.signal(signal.SIGINT, lambda *_: app.quit())
    signal.signal(signal.SIGTERM, lambda *_: app.quit())
    tick = QTimer()  # Lets Python see a signal while Qt is waiting.
    tick.start(500)
    tick.timeout.connect(lambda: None)
    code = app.exec()
    closing = time.monotonic()
    try:
        controller.runtime.submit(bridge.stop()).result(2)
    except Exception:  # noqa: BLE001  (shutting down: nothing to do about it)
        pass
    controller.shutdown()
    log.info("Ignite stopped (%.1f s to close)", time.monotonic() - closing)
    return 1 if failure else code


if __name__ == "__main__":
    raise SystemExit(main())
