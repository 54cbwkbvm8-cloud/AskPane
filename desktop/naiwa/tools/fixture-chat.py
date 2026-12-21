"""Run the staged Tauri app with only the Python service replaced, never the production worker."""
import hashlib
import json
from pathlib import Path
import runpy
import sqlite3
from contextlib import closing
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
            history = sys.argv[4:] == ["--save-history"]
            profile = output / "profile"
            if history:
                seed = runpy.run_path(str(Path(__file__).with_name("native-workspace.py")))["seed_provider"]
                command = runpy.run_path(str(Path(__file__).with_name("m4-production-worker.py")))["isolation_command"]
                env = smoke["ui"].profile_env(profile)
                env.update(NAIWA_M4_FIXTURE="1", NAIWA_M2_FIXTURE_ORIGIN=endpoint[0])
                seed(exe.parent, env, profile)
            try:
                smoke["run"](exe, output, profile, result, False, roundtrip=history, loopback=endpoint,
                             quick=sys.argv[4:] == ["--pet-chat"], study=sys.argv[4:] == ["--study"])
            finally:
                if history:
                    assert command(fixture, env, "delete_key")["kind"] == "deleted"
                    assert command(fixture, env, "settings_get")["data"]["credential"] == "missing"
                    result["test_credential_removed"] = True
            if history and result["classification"] == "PASS":
                result["classification"] = "UNVERIFIED"
                path = profile / "Local/NaiwaModern/history-v1.sqlite3"
                with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
                    assert db.execute("PRAGMA quick_check").fetchall() == [("ok",)]
                    rows = db.execute("SELECT author,body,status FROM messages ORDER BY position").fetchall()
                    assert [row[0] for row in rows] == ["user", "assistant", "user", "assistant"]
                    assert all(row[2] == "completed" for row in rows)
                    assert rows[2][1] == "请结合上一条继续回答"
                    assert "正式 Provider 已接收网络回复。" in rows[3][1]
                    result["persisted_messages"] = len(rows)
                result["classification"] = "PASS"
        finally:
            result["http_calls"] = len(endpoint[1])
            (output / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
            print(result["classification"], result["http_calls"])
