"""Cloud Workspace HTTPS client + DPAPI-bound token storage for AskPane Cloud Computer mode."""
from __future__ import annotations

from collections.abc import Callable
import hashlib
import json
from pathlib import Path
from threading import Event
from urllib.parse import quote, urlsplit

from ..credentials import CredentialError, delete_api_key, load_api_key, save_api_key
from . import deepseek_provider
from .web_reader import WebFetchError, resolve_public_web_ipv4, validate_public_web_url

MAX_ARTIFACT_DOWNLOAD_BYTES = 10 * 1024 * 1024
MAX_LOG_BYTES = 64 * 1024


class CloudWorkspaceError(RuntimeError):
    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


def validate_cloud_endpoint(endpoint: object, *, allow_loopback_origin: str | None = None) -> tuple[str, str | None, str]:
    """Validate Cloud Workspace base URL.

    Returns (normalized_base_url, pinned_host_or_None, target_base_url).
    In production, strictly enforces public HTTPS + single-lookup pinned IPv4.
    Loopback HTTP is ONLY accepted when `allow_loopback_origin` is explicitly supplied by test fixtures.
    """
    if not isinstance(endpoint, str):
        raise CloudWorkspaceError("bad_input", "endpoint must be string")
    trimmed = endpoint.strip().rstrip("/")
    if not trimmed or len(trimmed) > 260:
        raise CloudWorkspaceError("bad_input", "invalid endpoint length")
    if allow_loopback_origin and trimmed == allow_loopback_origin.rstrip("/"):
        parts = urlsplit(trimmed)
        if parts.scheme != "http" or parts.hostname != "127.0.0.1" or not parts.port:
            raise CloudWorkspaceError("unsafe_url", "invalid loopback origin")
        return trimmed, None, trimmed
    try:
        normalized, host, path_and_query = validate_public_web_url(trimmed)
    except WebFetchError as exc:
        raise CloudWorkspaceError(exc.code, str(exc)) from exc
    if "?" in path_and_query:
        raise CloudWorkspaceError("unsafe_url", "query string not allowed in endpoint")
    base_path = path_and_query.rstrip("/")
    if base_path == "/":
        base_path = ""
    try:
        ipv4 = resolve_public_web_ipv4(host)
    except WebFetchError as exc:
        raise CloudWorkspaceError(exc.code, str(exc)) from exc
    canonical = f"https://{host}{base_path}"
    target = f"https://{ipv4}{base_path}"
    return canonical, host, target


class CloudCredential:
    """Independent DPAPI slot bound to the Cloud Workspace endpoint."""

    def __init__(self, root: Path, endpoint: str) -> None:
        cleaned = endpoint.strip().rstrip("/")
        if not cleaned or len(cleaned) > 260:
            raise ValueError("invalid cloud endpoint")
        self.binding = f"cloud-workspace|{cleaned}|"
        digest = hashlib.sha256(self.binding.encode("utf-8")).hexdigest()[:24]
        self.path = root / f"cloud-workspace-{digest}.bin"

    def load(self) -> str | None:
        value = load_api_key(self.path)
        if value is None:
            return None
        if not value.startswith(self.binding):
            raise CredentialError("cloud workspace credential mismatch")
        return value[len(self.binding):]

    def save(self, token: str) -> None:
        save_api_key(self.binding + token, self.path)

    def delete(self) -> None:
        delete_api_key(self.path)


def _request_kwargs(host: str | None, token: str | None = None) -> dict:
    headers = {"User-Agent": "AskPane-CloudClient/1.2"}
    if host:
        headers["Host"] = host
    if token:
        headers["Authorization"] = f"Bearer {token}"
    kwargs: dict = {"headers": headers}
    if host:
        kwargs["extensions"] = {"sni_hostname": host.encode("ascii")}
    return kwargs


def _check_status(status: int) -> None:
    if 300 <= status < 400:
        raise CloudWorkspaceError("redirect_blocked", "HTTP redirects are forbidden")
    if status == 401 or status == 403:
        raise CloudWorkspaceError("api_key_invalid", "cloud workspace authentication rejected")
    if status >= 400:
        raise CloudWorkspaceError("http_error", f"HTTP {status}")


def check_health(
    endpoint: str,
    *,
    timeout: float = 10.0,
    allow_loopback_origin: str | None = None,
    client_factory=None,
) -> dict[str, object]:
    canonical, host, target = validate_cloud_endpoint(endpoint, allow_loopback_origin=allow_loopback_origin)
    factory = client_factory or deepseek_provider.httpx.Client
    try:
        with factory(timeout=timeout, verify=True, trust_env=False, follow_redirects=False) as client:
            resp = client.get(f"{target}/health", **_request_kwargs(host))
            _check_status(resp.status_code)
            data = resp.json()
    except CloudWorkspaceError:
        raise
    except Exception as exc:
        raise CloudWorkspaceError("network_error", type(exc).__name__) from exc
    if not isinstance(data, dict) or data.get("status") != "ok":
        raise CloudWorkspaceError("invalid_response", "invalid health response")
    return {
        "endpoint": canonical,
        "status": "ok",
        "protocol_version": int(data.get("protocol_version") or 1),
        "runtime": str(data.get("runtime") or "unknown")[:80],
        "os": str(data.get("os") or "unknown")[:40],
        "max_task_seconds": int(data.get("max_task_seconds") or 60),
    }


def run_cloud_task(
    endpoint: str,
    token: str,
    *,
    command: str,
    args: list[str],
    session_id: str | None = None,
    write_file: dict[str, str] | None = None,
    timeout_seconds: int = 30,
    on_log: Callable[[str, str], None] | None = None,
    cancel: Event | None = None,
    allow_loopback_origin: str | None = None,
    client_factory=None,
) -> dict[str, object]:
    _, host, target = validate_cloud_endpoint(endpoint, allow_loopback_origin=allow_loopback_origin)
    factory = client_factory or deepseek_provider.httpx.Client
    sid = session_id
    task_id = ""
    logs: list[str] = []
    total_log_bytes = 0
    done_payload: dict = {"status": "failed", "exit_code": -1, "duration_ms": 0}
    artifacts: list[dict] = []

    try:
        with factory(timeout=float(timeout_seconds + 15), verify=True, trust_env=False, follow_redirects=False) as client:
            kw = _request_kwargs(host, token)
            if not sid:
                r_sess = client.post(f"{target}/v1/sessions", **kw)
                _check_status(r_sess.status_code)
                sid = str(r_sess.json()["session_id"])

            if write_file and write_file.get("name"):
                r_file = client.post(
                    f"{target}/v1/sessions/{quote(sid, safe='')}/files",
                    json={"name": write_file["name"], "content": write_file.get("content", "")},
                    **kw,
                )
                _check_status(r_file.status_code)

            r_task = client.post(
                f"{target}/v1/sessions/{quote(sid, safe='')}/tasks",
                json={"command": command, "args": args, "timeout_seconds": timeout_seconds},
                **kw,
            )
            _check_status(r_task.status_code)
            task_id = str(r_task.json()["task_id"])

            with client.stream("GET", f"{target}/v1/tasks/{quote(task_id, safe='')}/events", **kw) as stream:
                _check_status(stream.status_code)
                event_name = "message"
                for line in stream.iter_lines():
                    if cancel is not None and cancel.is_set():
                        try:
                            client.post(f"{target}/v1/tasks/{quote(task_id, safe='')}/cancel", **kw)
                        except Exception:
                            pass
                        done_payload = {"status": "cancelled", "exit_code": -1, "duration_ms": 0}
                        break
                    if line.startswith("event:"):
                        event_name = line[6:].strip()
                    elif line.startswith("data:"):
                        raw = line[5:].strip()
                        try:
                            obj = json.loads(raw)
                        except ValueError:
                            continue
                        if event_name == "log" and isinstance(obj, dict):
                            chunk_text = str(obj.get("text") or "")
                            stream_name = str(obj.get("stream") or "stdout")
                            if total_log_bytes < MAX_LOG_BYTES:
                                logs.append(chunk_text)
                                total_log_bytes += len(chunk_text.encode("utf-8", errors="ignore"))
                            if on_log is not None:
                                on_log(stream_name, chunk_text)
                        elif event_name == "done" and isinstance(obj, dict):
                            done_payload = obj
                            break

            if done_payload.get("status") != "cancelled":
                r_art = client.get(f"{target}/v1/sessions/{quote(sid, safe='')}/artifacts", **kw)
                if r_art.status_code == 200:
                    art_data = r_art.json()
                    if isinstance(art_data, dict) and isinstance(art_data.get("artifacts"), list):
                        artifacts = art_data["artifacts"][:100]
    except CloudWorkspaceError:
        raise
    except Exception as exc:
        raise CloudWorkspaceError("network_error", type(exc).__name__) from exc

    return {
        "session_id": sid,
        "task_id": task_id,
        "status": str(done_payload.get("status") or "failed"),
        "exit_code": done_payload.get("exit_code"),
        "duration_ms": int(done_payload.get("duration_ms") or 0),
        "output": "".join(logs),
        "artifacts": artifacts,
    }


def download_artifact(
    endpoint: str,
    token: str,
    session_id: str,
    artifact_name: str,
    dest_path: Path,
    *,
    timeout: float = 30.0,
    allow_loopback_origin: str | None = None,
    client_factory=None,
) -> dict[str, object]:
    _, host, target = validate_cloud_endpoint(endpoint, allow_loopback_origin=allow_loopback_origin)
    safe_url_name = "/".join(quote(part, safe="") for part in artifact_name.strip("/").split("/"))
    factory = client_factory or deepseek_provider.httpx.Client
    buf = bytearray()
    try:
        with factory(timeout=timeout, verify=True, trust_env=False, follow_redirects=False) as client:
            kw = _request_kwargs(host, token)
            url = f"{target}/v1/sessions/{quote(session_id, safe='')}/artifacts/{safe_url_name}"
            with client.stream("GET", url, **kw) as resp:
                _check_status(resp.status_code)
                for chunk in resp.iter_bytes():
                    if len(buf) + len(chunk) > MAX_ARTIFACT_DOWNLOAD_BYTES:
                        raise CloudWorkspaceError("response_limit", "artifact exceeds 10 MiB limit")
                    buf.extend(chunk)
    except CloudWorkspaceError:
        raise
    except Exception as exc:
        raise CloudWorkspaceError("network_error", type(exc).__name__) from exc

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    dest_path.write_bytes(bytes(buf))
    return {"path": str(dest_path), "size_bytes": len(buf)}
