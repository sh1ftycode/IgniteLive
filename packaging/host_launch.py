"""PyInstaller entry script for the windowless core (PyInstaller needs a file, not a module path)."""

from ignite_live.bridge.host import main

raise SystemExit(main())
