#!/usr/bin/env python3
"""Standalone launcher for the AskPane Authentication Server (zero external deps).

Works both inside the repository and when deployed standalone on a self-hosted server.
"""
from __future__ import annotations

from pathlib import Path
import sys

_REPO_APP_SRC = Path(__file__).resolve().parents[2] / "app" / "src"
if _REPO_APP_SRC.is_dir() and str(_REPO_APP_SRC) not in sys.path:
    sys.path.insert(0, str(_REPO_APP_SRC))

from ai_quiz_overlay.services.auth_server import AuthServerState, main, start_server  # noqa: E402

__all__ = ["AuthServerState", "start_server", "main"]

if __name__ == "__main__":
    raise SystemExit(main())
