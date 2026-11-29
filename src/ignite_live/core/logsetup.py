"""Where Ignite's log goes: <Ignite folder>/logs/ignite.log, for every entry point."""

from __future__ import annotations

import logging
import os
import sys
import threading
from logging.handlers import RotatingFileHandler

from PySide6.QtCore import QtMsgType, qInstallMessageHandler

from ignite_live.core import settings

LOG_BYTES = 2 * 1024 * 1024  # Per file; ignite.log rolls over to ignite.log.1 … .3.
LOG_BACKUPS = 3
QT_LEVELS = {
    QtMsgType.QtDebugMsg: logging.DEBUG,
    QtMsgType.QtInfoMsg: logging.INFO,
    QtMsgType.QtWarningMsg: logging.WARNING,
    QtMsgType.QtCriticalMsg: logging.ERROR,
    QtMsgType.QtFatalMsg: logging.CRITICAL,
}


class _LogWriter:
    """Stands in for stdout/stderr: anything printed goes to the log, a line at a time."""

    def __init__(self, logger: logging.Logger, level: int) -> None:
        self.logger, self.level, self.pending = logger, level, ""

    def write(self, text: str) -> int:
        lines = (self.pending + text).split("\n")
        self.pending = lines.pop()
        for line in lines:
            if line.strip():
                self.logger.log(self.level, line.rstrip())
        return len(text)

    def flush(self) -> None:
        if self.pending.strip():
            self.logger.log(self.level, self.pending.rstrip())
        self.pending = ""

    def isatty(self) -> bool:
        return False


def setup_logging() -> None:
    """Everything goes to <Ignite folder>/logs/ignite.log and nowhere else: not the terminal Ignite was
    started from, and no console window on Windows. Set IGNITE_DEBUG=1 to also see it in the terminal."""
    folder = settings.log_dir(settings.default_path())
    folder.mkdir(parents=True, exist_ok=True)
    for name in ("ignite.log", "shiftytool.log"):  # Before 1.2 the log sat next to settings.json.
        stray = folder.parent / name
        if stray.is_file():
            try:
                stray.replace(folder / name.replace(".log", "-old.log"))
            except OSError:
                pass
    handlers: list[logging.Handler] = [
        RotatingFileHandler(folder / "ignite.log", maxBytes=LOG_BYTES, backupCount=LOG_BACKUPS, encoding="utf-8")
    ]
    debug = bool(os.environ.get("IGNITE_DEBUG")) and sys.stderr is not None
    if debug:
        handlers.append(logging.StreamHandler())
    logging.basicConfig(
        level=logging.DEBUG if debug else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=handlers,
        force=True,
    )
    # IgniteLiveAPI logs every frame at INFO; keep only its warnings.
    logging.getLogger("IgniteLiveAPI").setLevel(logging.WARNING)
    logging.captureWarnings(True)
    qt = logging.getLogger("qt")
    qInstallMessageHandler(lambda mode, _context, message: qt.log(QT_LEVELS.get(mode, logging.WARNING), message))
    crash = logging.getLogger("ignite")
    sys.excepthook = lambda kind, error, trace: crash.critical("Unexpected error", exc_info=(kind, error, trace))
    threading.excepthook = lambda args: crash.critical(
        "Unexpected error in %s", args.thread.name if args.thread else "a thread",
        exc_info=(args.exc_type, args.exc_value, args.exc_traceback))
    if not debug:
        sys.stdout = _LogWriter(logging.getLogger("stdout"), logging.INFO)
        sys.stderr = _LogWriter(logging.getLogger("stderr"), logging.WARNING)
