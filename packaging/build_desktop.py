"""Build the Electron version of Ignite for the current OS.

    pip install -e ".[desktop,build]"
    python packaging/build_desktop.py [--skip-core] [--dir]

1. Packs the core (Python, no window) with PyInstaller: dist/ignite-host/
2. Installs the interface's packages and has electron-builder wrap both into an installer:
   desktop/dist/ (Windows: NSIS setup; macOS: dmg; Linux: AppImage)

--skip-core  reuse dist/ignite-host from an earlier run.
--dir        only the unpacked app folder (quicker; for trying it).

The core is started by the interface from <resources>/backend (see desktop/main/backend.js).
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESKTOP = ROOT / "desktop"
HOST = ROOT / "dist" / "ignite-host"


def run(command: list[str], cwd: Path = ROOT) -> None:
    print("+", " ".join(command))
    subprocess.run(command, cwd=cwd, check=True, shell=sys.platform == "win32" and command[0] in ("npm", "npx"))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--skip-core", action="store_true")
    parser.add_argument("--dir", action="store_true")
    args = parser.parse_args()
    if not shutil.which("npm"):
        print("Node.js (npm) is needed to build the interface: https://nodejs.org/")
        return 1
    if not args.skip_core:
        run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--distpath", str(ROOT / "dist"),
             "--workpath", str(ROOT / "build" / "host"), str(ROOT / "packaging" / "ignite-host.spec")])
    if not HOST.is_dir():
        print(f"{HOST} is missing: build the core first (without --skip-core).")
        return 1
    run(["npm", "ci"], DESKTOP)
    # Electron's own download step is skipped by npm's script policy on newer npm: run it explicitly.
    run(["node", "node_modules/electron/install.js"], DESKTOP)
    run(["npm", "run", "dist", "--", *(["--dir"] if args.dir else [])], DESKTOP)
    print("Done: desktop/dist/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
