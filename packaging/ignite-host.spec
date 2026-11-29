# PyInstaller spec for Ignite's core without a window: what the Electron interface starts (see bridge/host.py).
# Built by packaging/build_desktop.py; the result (dist/ignite-host) is copied into the Electron app as "backend".
# No QtWidgets, QtWebEngine or QtGui interface code: only what the core uses, so it is a fraction of the old app's size.
import re
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules, copy_metadata

ROOT = Path(SPECPATH).parent

datas = collect_data_files("ignite_live")  # the overlay pages
datas += copy_metadata("keyring")  # keyring finds its OS backends via entry points
datas += copy_metadata("edge_tts")
BUNDLED_KEYS = ROOT / "packaging" / "bundled_keys.json"
if BUNDLED_KEYS.exists():
    datas.append((str(BUNDLED_KEYS), "ignite_live"))
BUNDLED_CONFIG = ROOT / "packaging" / "bundled_config.json"
if BUNDLED_CONFIG.exists():
    datas.append((str(BUNDLED_CONFIG), "ignite_live"))

hiddenimports = collect_submodules("keyring.backends")
for optional in ("IgniteLiveAPI", "TikTokLiveProto"):  # Private packages: absent in source builds without them.
    try:
        hiddenimports += collect_submodules(optional)
    except Exception:  # noqa: BLE001
        pass

a = Analysis(
    [str(ROOT / "packaging/host_launch.py")],
    pathex=[str(ROOT / "src")],
    datas=datas,
    hiddenimports=hiddenimports,
    excludes=[
        "tkinter", "ignite_live.server", "ignite_live.app", "ignite_live.cli",
        "PySide6.QtWidgets", "PySide6.QtWebEngineCore", "PySide6.QtWebEngineWidgets", "PySide6.QtQml", "PySide6.QtQuick",
        "PySide6.Qt3DCore", "PySide6.QtPdf",
    ],
    noarchive=False,
    module_collection_mode={"edge_tts": "py"},  # LGPL: shipped as plain files people can replace.
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="ignite-host", console=True, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="ignite-host", upx=False)
