import importlib.util
import io
import json
import os
from pathlib import Path
import struct
import sys
import tempfile
import threading
import unittest
from unittest import mock

from ai_quiz_overlay.services.cloud_workspace import (
    CloudWorkspaceError,
    check_health,
    download_artifact,
    run_cloud_task,
    validate_cloud_endpoint,
)
from ai_quiz_overlay.services.provider_execution import ProviderExecution


def _load_reference_server():
    repo_root = Path(__file__).resolve().parents[2]
    server_path = repo_root / "tools" / "cloud-workspace-server" / "server.py"
    spec = importlib.util.spec_from_file_location("cloud_workspace_ref_server", server_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


class Stage4CloudWorkspaceTests(unittest.TestCase):
    def test_cloud_endpoint_enforces_public_https_and_rejects_private_targets(self):
        for bad in (
            "http://sandbox.example.org",
            "https://127.0.0.1/v1",
            "https://10.0.0.5",
            "https://sandbox.internal",
            "https://user:pw@sandbox.org",
            "https://sandbox.org:9000",
        ):
            with self.assertRaises(CloudWorkspaceError):
                validate_cloud_endpoint(bad)

        with mock.patch("socket.getaddrinfo", return_value=[(2, 1, 6, "", ("192.168.0.10", 443))]):
            with self.assertRaises(CloudWorkspaceError) as ctx:
                validate_cloud_endpoint("https://docs.python.org")
            self.assertEqual(ctx.exception.code, "unsafe_url")

    def test_reference_server_full_lifecycle_sse_cancel_and_artifact_download(self):
        srv_mod = _load_reference_server()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "sandboxes"
            dl_dir = Path(tmp) / "downloads"
            token = "synthetic-cloud-token-123456"
            server, state, port = srv_mod.start_server("127.0.0.1", 0, token, root)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            origin = f"http://127.0.0.1:{port}"
            try:
                # 1. Health check
                health = check_health(origin, allow_loopback_origin=origin)
                self.assertEqual(health["status"], "ok")
                self.assertEqual(health["protocol_version"], 1)

                # 2. Wrong token rejected with api_key_invalid
                with self.assertRaises(CloudWorkspaceError) as ctx:
                    run_cloud_task(
                        origin,
                        "wrong-token",
                        command="python3",
                        args=["-c", "print('no')"],
                        allow_loopback_origin=origin,
                    )
                self.assertEqual(ctx.exception.code, "api_key_invalid")

                # 3. Upload file, run task, stream SSE logs, create artifact, download artifact
                streamed_lines: list[tuple[str, str]] = []
                res = run_cloud_task(
                    origin,
                    token,
                    command="python3",
                    args=["job.py"],
                    write_file={
                        "name": "job.py",
                        "content": (
                            "from pathlib import Path\n"
                            "print('CLOUD_STEP_1', flush=True)\n"
                            "Path('report.txt').write_text('artifact-verified-ok', encoding='utf-8')\n"
                            "print('CLOUD_STEP_2', flush=True)\n"
                        ),
                    },
                    on_log=lambda s, txt: streamed_lines.append((s, txt)),
                    allow_loopback_origin=origin,
                )
                self.assertEqual(res["status"], "succeeded")
                self.assertEqual(res["exit_code"], 0)
                self.assertIn("CLOUD_STEP_1", res["output"])
                self.assertIn("CLOUD_STEP_2", res["output"])
                self.assertTrue(any("CLOUD_STEP_1" in txt for _, txt in streamed_lines))
                names = [a["name"] for a in res["artifacts"]]
                self.assertIn("report.txt", names)

                dest = dl_dir / "report.txt"
                dl = download_artifact(
                    origin,
                    token,
                    str(res["session_id"]),
                    "report.txt",
                    dest,
                    allow_loopback_origin=origin,
                )
                self.assertEqual(dl["size_bytes"], len(b"artifact-verified-ok"))
                self.assertEqual(dest.read_text(encoding="utf-8"), "artifact-verified-ok")

                # 4. Cancellation stops long-running task cleanly
                cancel_ev = threading.Event()

                def trigger_cancel(_stream: str, txt: str) -> None:
                    if "TICK" in txt:
                        cancel_ev.set()

                cancelled = run_cloud_task(
                    origin,
                    token,
                    command="python3",
                    args=["-c", "import time; print('TICK', flush=True); time.sleep(30)"],
                    session_id=str(res["session_id"]),
                    on_log=trigger_cancel,
                    cancel=cancel_ev,
                    allow_loopback_origin=origin,
                )
                self.assertEqual(cancelled["status"], "cancelled")
            finally:
                state.shutdown()
                server.shutdown()
                server.server_close()

    def test_agent_turn_streams_tool_calls_through_ipc(self):
        from dataclasses import replace
        from ai_quiz_overlay.config import AppConfig
        from ai_quiz_overlay.services.ai_service import AIService
        from http.server import BaseHTTPRequestHandler, HTTPServer

        class ToolCallHandler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                return

            def do_POST(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                assert "tools" in body and len(body["tools"]) == 1
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                events = [
                    {"choices": [{"delta": {"content": "Checking files..."}}]},
                    {"choices": [{"delta": {"tool_calls": [{
                        "index": 0, "id": "call_1", "type": "function",
                        "function": {"name": "fs_list_dir", "arguments": "{\"relative_path\":\"\"}"}
                    }]}}]},
                ]
                for ev in events:
                    self.wfile.write(f"data: {json.dumps(ev)}\n\n".encode("utf-8"))
                self.wfile.write(b"data: [DONE]\n\n")

        httpd = HTTPServer(("127.0.0.1", 0), ToolCallHandler)
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        origin = f"http://127.0.0.1:{httpd.server_address[1]}"
        try:
            cfg = replace(AppConfig(), base_url=origin, timeout_seconds=5)
            service = AIService(lambda: cfg, lambda: "synthetic-key", lambda: True)
            req = {
                "v": 2, "kind": "agent_turn", "id": 1,
                "messages": [{"role": "user", "content": "List workspace files"}],
                "tools": [{"type": "function", "function": {"name": "fs_list_dir", "parameters": {"type": "object"}}}],
            }
            raw = json.dumps(req).encode("utf-8")
            done = threading.Event()
            payload = struct.pack(">I", len(raw)) + raw

            class HeldSource:
                def __init__(self, data: bytes) -> None:
                    self._buf = io.BytesIO(data)

                def read(self, size: int = -1) -> bytes:
                    chunk = self._buf.read(size)
                    if chunk:
                        return chunk
                    done.wait(timeout=5)
                    return b""

            sink = io.BytesIO()
            try:
                self.assertEqual(service.serve(HeldSource(payload), sink), 0)
            finally:
                done.set()
            buf = io.BytesIO(sink.getvalue())
            frames = []
            while True:
                hdr = buf.read(4)
                if not hdr:
                    break
                sz, = struct.unpack(">I", hdr)
                frames.append(json.loads(buf.read(sz).decode("utf-8")))
            result = next(f for f in frames if f["kind"] == "agent_result")
            self.assertEqual(result["data"]["text"], "Checking files...")
            self.assertEqual(len(result["data"]["tool_calls"]), 1)
            self.assertEqual(result["data"]["tool_calls"][0]["name"], "fs_list_dir")
        finally:
            httpd.shutdown()
            httpd.server_close()

    def test_ai_service_cloud_token_uses_settings_store_path(self):
        from ai_quiz_overlay.config import AppConfig
        from ai_quiz_overlay.services.ai_service import AIService
        from ai_quiz_overlay.services.modern_ai_settings import ModernAISettingsStore, SETTINGS_FILE_NAME

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            store = ModernAISettingsStore(root / SETTINGS_FILE_NAME, root / "config.yaml")
            service = AIService(AppConfig, lambda: None, lambda: False, settings=store)
            cred = service._cloud_credential("https://sandbox.example.org")
            self.assertEqual(cred.path.parent, root)
            self.assertTrue(cred.path.name.startswith("cloud-workspace-"))


if __name__ == "__main__":
    unittest.main()
