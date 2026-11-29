"""Ignite desktop app entry point."""

from __future__ import annotations

import logging
import sys
import time

from PySide6.QtCore import QTimer
from PySide6.QtGui import QIcon, QPixmap
from PySide6.QtWidgets import QApplication

from ignite_live import __version__
from ignite_live.controller import Controller
from ignite_live.core import keychain, settings, updates
from ignite_live.core.themes import effective_ui_theme
from ignite_live.core.browser import restore_host_library_path
from ignite_live.core.bundled import import_bundled_keys
from ignite_live.core.logsetup import setup_logging
from ignite_live.core.runtime import Runtime
from ignite_live.ui.icons import logo
from ignite_live.ui.main_window import MainWindow
from ignite_live.ui.single_instance import SingleInstance, server_name
from ignite_live.ui.splash import Splash
from ignite_live.ui.theme import apply_theme

SPLASH_SECONDS = 1.2  # At least this long, so the loading screen doesn't just flicker.


def _icon() -> QIcon:
    icon = QIcon()
    for size in (16, 24, 32, 48, 64, 128, 256):
        icon.addPixmap(QPixmap.fromImage(logo(size)))
    return icon


def main() -> int:
    setup_logging()
    restore_host_library_path()  # Packaged Linux build: host programs must not load our bundled libs.
    if sys.platform == "win32":
        # Own taskbar identity, so Windows shows our icon instead of Python's.
        import ctypes

        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Ignite.Desktop")
    app = QApplication(sys.argv)
    app.setApplicationName("Ignite")
    app.setApplicationVersion(__version__)
    app.setWindowIcon(_icon())
    log = logging.getLogger("ignite")
    # One copy at a time: launched again (taskbar, Start menu, a shortcut), the running one comes forward.
    updates.wait_for_previous()  # Restarted by an update: the old copy is still closing.
    instance = SingleInstance(server_name(settings.default_path()), app)
    if instance.already_running():
        log.info("Ignite is already running: brought its window forward instead of starting another copy")
        return 0
    if not instance.listen():
        log.warning("Couldn't listen for other launches of Ignite; a second copy could start")
    started = time.monotonic()
    splash = Splash()
    splash.show()
    splash.step("Starting…", 0.05)
    log.info("Ignite %s starting (%s, keychain: %s)", __version__, sys.platform, keychain.backend_name())
    imported = import_bundled_keys()
    if imported:
        log.info("Copied bundled keys into the keychain: %s", ", ".join(imported))
    splash.step("Loading your settings…", 0.25)
    controller = Controller(Runtime())
    apply_theme(app, effective_ui_theme(controller.settings))
    splash.step("Setting up the workspace…", 0.55)
    window = MainWindow(controller)
    instance.activated.connect(window.bring_forward)
    splash.step("Getting ready to connect…", 0.85)

    def reveal() -> None:
        splash.step("Ready", 1.0)
        window.show()
        splash.finish(window)
        s = controller.settings
        if not s.setup_done and not s.tiktok_username:  # First run: the setup guide, once the window is up.
            QTimer.singleShot(400, window.open_setup_guide)
        controller.start()
        window.updates.start()  # Checks GitHub releases shortly, then every few hours.

    QTimer.singleShot(max(0, int((SPLASH_SECONDS - (time.monotonic() - started)) * 1000)), reveal)
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
