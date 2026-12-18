"""Run the staged Tauri app with only the Python service replaced, never the production worker."""
import hashlib
import json
from pathlib import Path
import runpy
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'app/tests'))
from ai_http_fixture import synthetic_http


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions must be enabled")
    exe, output = map(Path, sys.argv[1:3])
    fixture = exe.parent / "sidecars/python/naiwa-ai.exe"
    digest = hashlib.sha256(fixture.read_bytes()).hexdigest()
    if digest != sys.argv[3]:
        raise SystemExit("Unexpected acceptance worker")
    output.mkdir(exist_ok=False)
    smoke = runpy.run_path(str(Path(__file__).with_name("installed-smoke.py")))
    result = dict(classification="UNVERIFIED", worker=digest,
                  application=hashlib.sha256(exe.read_bytes()).hexdigest())
    with synthetic_http("native", isolate_profile=False) as endpoint:
        try:
            smoke["run"](exe, output, output / "profile", result, False, loopback=endpoint)
        finally:
            result["http_calls"] = len(endpoint[1])
            (output / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
            print(result["classification"], result["http_calls"])
