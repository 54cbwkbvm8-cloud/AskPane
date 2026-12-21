"""Supervisor for the separately distributed, pinned manual browser component."""
import json
import os
from pathlib import Path
import struct
import subprocess
import sys

from ..branding import APP_VERSION
from .ai_service import read_frame
from .official_web_component import component_status, import_component


def run(source, reply, root: Path) -> None:
    request = read_frame(source)
    components = root / "components"
    if set(request) == {"kind", "path"} and request["kind"] == "import":
        archive = Path(request["path"])
        if not archive.is_absolute() or archive.suffix.lower() != ".zip" or not archive.is_file():
            raise ValueError
        import_component(archive, install_root=components, expected_app_version=APP_VERSION)
        reply("installed")
        return
    if request != {"kind": "open"}:
        raise ValueError
    status = component_status(components, expected_app_version=APP_VERSION)
    if not status.installed or status.entrypoint is None:
        reply("missing")
        return
    profile = root / "profile"
    profile.mkdir(parents=True, exist_ok=True)
    with subprocess.Popen([str(status.entrypoint), "--browser-mode", "--profile-dir", str(profile)],
                          cwd=status.entrypoint.parent, stdin=subprocess.PIPE,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as child:
        try:
            reply("started")
            while child.poll() is None and read_frame(source) == {"kind": "show"}:
                child.stdin.write(b'{"command":"show"}\n')
                child.stdin.flush()
                reply("started")
        finally:
            if child.poll() is None:
                try:
                    child.stdin.write(b'{"command":"shutdown"}\n')
                    child.stdin.flush()
                    child.wait(timeout=3)
                except (OSError, subprocess.TimeoutExpired):
                    child.kill()


def main() -> int:
    def reply(state: str) -> None:
        payload = json.dumps(state).encode()
        sys.stdout.buffer.write(struct.pack(">I", len(payload)) + payload)
        sys.stdout.buffer.flush()
    try:
        run(sys.stdin.buffer.raw, reply, Path(os.environ["NAIWA_BROWSER_ROOT"]))
    except (EOFError, BrokenPipeError):
        return 0
    except Exception:
        reply("failed")
        return 1
    return 0
