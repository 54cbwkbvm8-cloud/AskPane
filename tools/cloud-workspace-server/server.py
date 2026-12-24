#!/usr/bin/env python3
"""Lightweight self-hosted AskPane Cloud Workspace Protocol v1 reference server.

Zero external dependencies (Python 3.10+ stdlib only). Intended to run inside an
isolated container/VM behind a TLS reverse proxy (Caddy/Nginx) for production BYO
cloud sandboxes, or bound to 127.0.0.1 for local isolated E2E verification.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import hmac
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import platform
import queue
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from urllib.parse import unquote, urlsplit

PROTOCOL_VERSION = 1
MAX_JSON_BODY = 512 * 1024
MAX_FILE_BYTES = 256 * 1024
MAX_ARTIFACT_BYTES = 10 * 1024 * 1024
MAX_TASK_SECONDS = 60
MAX_OUTPUT_BYTES = 64 * 1024
DEFAULT_ALLOWLIST = frozenset({
    "python", "python3", "py", "node", "echo", "cat", "ls", "dir", "pwd", "uname", "whoami",
    "git", "grep", "findstr", "where", "which", "wc", "head", "tail", "sort", "sh", "cmd",
})


def _safe_rel_name(raw: str) -> str:
    name = raw.strip().replace("\\", "/")
    if not name or len(name) > 128 or name.startswith("/") or ".." in name.split("/"):
        raise ValueError("invalid artifact/file name")
    if any(ord(ch) < 32 or ch in ":*?\"<>|" for ch in name):
        raise ValueError("invalid filename characters")
    return name


@dataclass
class SandboxTask:
    task_id: str
    session_id: str
    command: str
    args: list[str]
    timeout_seconds: int
    status: str = "running"
    exit_code: int | None = None
    started_at: float = field(default_factory=time.monotonic)
    duration_ms: int = 0
    events: list[tuple[str, dict]] = field(default_factory=list)
    waiters: list[queue.Queue] = field(default_factory=list)
    lock: threading.Lock = field(default_factory=threading.Lock)
    proc: subprocess.Popen | None = None
    cancelled: bool = False

    def publish(self, event_name: str, payload: dict) -> None:
        with self.lock:
            self.events.append((event_name, payload))
            for q in list(self.waiters):
                q.put((event_name, payload))

    def finish(self, status: str, exit_code: int | None) -> None:
        with self.lock:
            if self.status != "running":
                return
            self.status = status
            self.exit_code = exit_code
            self.duration_ms = int((time.monotonic() - self.started_at) * 1000)
            payload = {
                "task_id": self.task_id,
                "status": self.status,
                "exit_code": self.exit_code,
                "duration_ms": self.duration_ms,
            }
            self.events.append(("done", payload))
            for q in list(self.waiters):
                q.put(("done", payload))
                q.put(None)

    def cancel(self) -> None:
        with self.lock:
            self.cancelled = True
            proc = self.proc
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=2)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        self.finish("cancelled", -1)


class WorkspaceState:
    def __init__(self, token: str, workspace_root: Path, allow_commands: frozenset[str] = DEFAULT_ALLOWLIST) -> None:
        self.token = token
        self.workspace_root = workspace_root.resolve()
        self.workspace_root.mkdir(parents=True, exist_ok=True)
        self.allow_commands = allow_commands
        self.lock = threading.Lock()
        self.sessions: dict[str, Path] = {}
        self.tasks: dict[str, SandboxTask] = {}

    def verify_auth(self, header: str | None) -> bool:
        if not header or not header.startswith("Bearer "):
            return False
        provided = header[7:].strip()
        return bool(provided) and hmac.compare_digest(provided, self.token)

    def create_session(self) -> dict[str, object]:
        sid = f"sess-{secrets.token_hex(8)}"
        path = (self.workspace_root / sid).resolve()
        path.mkdir(parents=True, exist_ok=True)
        with self.lock:
            self.sessions[sid] = path
        return {"session_id": sid, "created_at": int(time.time() * 1000)}

    def session_dir(self, sid: str) -> Path | None:
        with self.lock:
            return self.sessions.get(sid)

    def write_file(self, sid: str, name: str, content: str) -> dict[str, object]:
        base = self.session_dir(sid)
        if base is None:
            raise KeyError("session not found")
        clean = _safe_rel_name(name)
        encoded = content.encode("utf-8")
        if len(encoded) > MAX_FILE_BYTES:
            raise ValueError("file too large")
        target = (base / clean).resolve()
        if not str(target).startswith(str(base)):
            raise ValueError("path escape rejected")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(encoded)
        return {"name": clean, "size_bytes": len(encoded)}

    def list_artifacts(self, sid: str) -> list[dict[str, object]]:
        base = self.session_dir(sid)
        if base is None:
            raise KeyError("session not found")
        out: list[dict[str, object]] = []
        for item in sorted(base.rglob("*")):
            if item.is_file() and not item.is_symlink():
                rel = item.relative_to(base).as_posix()
                out.append({"name": rel, "size_bytes": item.stat().st_size})
            if len(out) >= 100:
                break
        return out

    def read_artifact(self, sid: str, name: str) -> tuple[str, bytes]:
        base = self.session_dir(sid)
        if base is None:
            raise KeyError("session not found")
        clean = _safe_rel_name(name)
        target = (base / clean).resolve()
        if not str(target).startswith(str(base)) or not target.is_file() or target.is_symlink():
            raise FileNotFoundError("artifact not found")
        if target.stat().st_size > MAX_ARTIFACT_BYTES:
            raise ValueError("artifact exceeds size limit")
        return clean, target.read_bytes()

    def submit_task(self, sid: str, command: str, args: list[str], timeout_seconds: int) -> SandboxTask:
        base = self.session_dir(sid)
        if base is None:
            raise KeyError("session not found")
        cmd_name = Path(command).stem.lower()
        if not command.strip() or cmd_name not in self.allow_commands:
            raise ValueError(f"command not allowed: {command}")
        if not isinstance(args, list) or len(args) > 32 or not all(isinstance(a, str) and len(a) <= 1024 for a in args):
            raise ValueError("invalid args")
        bounded_timeout = max(1, min(int(timeout_seconds), MAX_TASK_SECONDS))
        tid = f"task-{secrets.token_hex(8)}"
        task = SandboxTask(tid, sid, command, list(args), bounded_timeout)
        with self.lock:
            self.tasks[tid] = task
        threading.Thread(target=self._run_task, args=(task, base), daemon=True).start()
        return task

    def _run_task(self, task: SandboxTask, cwd: Path) -> None:
        exe = task.command
        if exe in ("python", "python3", "py"):
            exe = os.environ.get("PYTHON_EXECUTABLE") or sys_executable()
        try:
            proc = subprocess.Popen(
                [exe, *task.args],
                cwd=str(cwd),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                stdin=subprocess.DEVNULL,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
        except OSError as exc:
            task.publish("log", {"stream": "stderr", "text": f"spawn failed: {exc}\n"})
            task.finish("failed", -1)
            return

        with task.lock:
            task.proc = proc
            if task.cancelled:
                proc.terminate()
                task.finish("cancelled", -1)
                return

        total_bytes = [0]

        def pump(stream, name: str) -> None:
            assert stream is not None
            try:
                for line in stream:
                    if total_bytes[0] >= MAX_OUTPUT_BYTES:
                        continue
                    total_bytes[0] += len(line.encode("utf-8", errors="ignore"))
                    task.publish("log", {"stream": name, "text": line})
            finally:
                try:
                    stream.close()
                except Exception:
                    pass

        t_out = threading.Thread(target=pump, args=(proc.stdout, "stdout"), daemon=True)
        t_err = threading.Thread(target=pump, args=(proc.stderr, "stderr"), daemon=True)
        t_out.start()
        t_err.start()

        try:
            rc = proc.wait(timeout=task.timeout_seconds)
            t_out.join(timeout=2)
            t_err.join(timeout=2)
            if task.cancelled:
                task.finish("cancelled", -1)
            else:
                task.finish("succeeded" if rc == 0 else "failed", rc)
        except subprocess.TimeoutExpired:
            try:
                proc.kill()
                proc.wait(timeout=2)
            except Exception:
                pass
            t_out.join(timeout=1)
            t_err.join(timeout=1)
            task.publish("log", {"stream": "stderr", "text": "\n[sandbox] task timed out\n"})
            task.finish("timed_out", -1)

    def shutdown(self) -> None:
        with self.lock:
            tasks = list(self.tasks.values())
        for task in tasks:
            if task.status == "running":
                task.cancel()


def sys_executable() -> str:
    import sys
    return sys.executable


def make_handler(state: WorkspaceState):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            return

        def _send_json(self, status: int, data: dict) -> None:
            raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(raw)

        def _read_json(self) -> dict:
            length = int(self.headers.get("Content-Length") or "0")
            if length <= 0 or length > MAX_JSON_BODY:
                raise ValueError("invalid body length")
            raw = self.rfile.read(length)
            parsed = json.loads(raw.decode("utf-8"))
            if not isinstance(parsed, dict):
                raise ValueError("JSON object required")
            return parsed

        def _require_auth(self) -> bool:
            if not state.verify_auth(self.headers.get("Authorization")):
                self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "unauthorized"})
                return False
            return True

        def do_GET(self) -> None:  # noqa: N802
            path = urlsplit(self.path).path
            if path == "/health":
                self._send_json(HTTPStatus.OK, {
                    "status": "ok",
                    "protocol_version": PROTOCOL_VERSION,
                    "runtime": f"python-{platform.python_version()}",
                    "os": platform.system(),
                    "max_task_seconds": MAX_TASK_SECONDS,
                })
                return
            if not self._require_auth():
                return
            parts = [unquote(p) for p in path.strip("/").split("/") if p]
            if len(parts) == 4 and parts[0] == "v1" and parts[1] == "tasks" and parts[3] == "events":
                tid = parts[2]
                with state.lock:
                    task = state.tasks.get(tid)
                if task is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "task_not_found"})
                    return
                self._stream_events(task)
                return
            if len(parts) == 4 and parts[0] == "v1" and parts[1] == "sessions" and parts[3] == "artifacts":
                try:
                    items = state.list_artifacts(parts[2])
                except KeyError:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "session_not_found"})
                    return
                self._send_json(HTTPStatus.OK, {"artifacts": items})
                return
            if len(parts) >= 5 and parts[0] == "v1" and parts[1] == "sessions" and parts[3] == "artifacts":
                rel = "/".join(parts[4:])
                try:
                    name, data = state.read_artifact(parts[2], rel)
                except (KeyError, FileNotFoundError):
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})
                    return
                except ValueError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("X-Artifact-Name", name)
                self.send_header("Connection", "close")
                self.end_headers()
                self.wfile.write(data)
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})

        def do_POST(self) -> None:  # noqa: N802
            if not self._require_auth():
                return
            path = urlsplit(self.path).path
            parts = [unquote(p) for p in path.strip("/").split("/") if p]
            if parts == ["v1", "sessions"]:
                self._send_json(HTTPStatus.CREATED, state.create_session())
                return
            if len(parts) == 4 and parts[0] == "v1" and parts[1] == "sessions" and parts[3] == "files":
                try:
                    body = self._read_json()
                    res = state.write_file(parts[2], str(body.get("name", "")), str(body.get("content", "")))
                except KeyError:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "session_not_found"})
                    return
                except ValueError as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                self._send_json(HTTPStatus.OK, res)
                return
            if len(parts) == 4 and parts[0] == "v1" and parts[1] == "sessions" and parts[3] == "tasks":
                try:
                    body = self._read_json()
                    task = state.submit_task(
                        parts[2],
                        str(body.get("command", "")),
                        list(body.get("args") or []),
                        int(body.get("timeout_seconds") or 30),
                    )
                except KeyError:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "session_not_found"})
                    return
                except (ValueError, TypeError) as exc:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                    return
                self._send_json(HTTPStatus.ACCEPTED, {"task_id": task.task_id, "status": task.status})
                return
            if len(parts) == 4 and parts[0] == "v1" and parts[1] == "tasks" and parts[3] == "cancel":
                with state.lock:
                    task = state.tasks.get(parts[2])
                if task is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "task_not_found"})
                    return
                task.cancel()
                self._send_json(HTTPStatus.OK, {"task_id": task.task_id, "status": "cancelled"})
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})

        def _stream_events(self, task: SandboxTask) -> None:
            q: queue.Queue = queue.Queue()
            with task.lock:
                backlog = list(task.events)
                finished = task.status != "running"
                if not finished:
                    task.waiters.append(q)
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self.end_headers()
            try:
                for ev, payload in backlog:
                    frame = f"event: {ev}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")
                    self.wfile.write(frame)
                    self.wfile.flush()
                if finished:
                    return
                while True:
                    try:
                        item = q.get(timeout=1.0)
                    except queue.Empty:
                        if task.status != "running":
                            break
                        continue
                    if item is None:
                        break
                    ev, payload = item
                    frame = f"event: {ev}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n".encode("utf-8")
                    self.wfile.write(frame)
                    self.wfile.flush()
                    if ev == "done":
                        break
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            finally:
                with task.lock:
                    if q in task.waiters:
                        task.waiters.remove(q)

    return Handler


def start_server(
    host: str = "127.0.0.1",
    port: int = 0,
    token: str = "",
    workspace_root: Path | None = None,
) -> tuple[ThreadingHTTPServer, WorkspaceState, int]:
    root = workspace_root or Path(tempfile.mkdtemp(prefix="askpane-cloud-sandbox-"))
    auth_token = token or secrets.token_urlsafe(24)
    state = WorkspaceState(auth_token, root)
    server = ThreadingHTTPServer((host, port), make_handler(state))
    actual_port = server.server_address[1]
    return server, state, actual_port


def main() -> int:
    parser = argparse.ArgumentParser(description="AskPane Cloud Workspace Reference Server (BYO Sandbox)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--token", default=os.environ.get("ASKPANE_CLOUD_TOKEN", ""))
    parser.add_argument("--workspace-root", default="")
    args = parser.parse_args()
    if not args.token:
        raise SystemExit("ERROR: pass --token or set ASKPANE_CLOUD_TOKEN")
    root = Path(args.workspace_root) if args.workspace_root else None
    server, state, actual_port = start_server(args.host, args.port, args.token, root)
    print(f"ASKPANE_CLOUD_READY http://{args.host}:{actual_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        state.shutdown()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
