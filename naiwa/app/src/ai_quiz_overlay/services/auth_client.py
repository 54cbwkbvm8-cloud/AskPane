"""AskPane Auth HTTP client + DPAPI-bound session token storage."""
from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from ..credentials import CredentialError, delete_api_key, load_api_key, save_api_key
from . import deepseek_provider
from .web_reader import WebFetchError, resolve_public_web_ipv4, validate_public_web_url

DEFAULT_LOCAL_AUTH_ORIGIN = "http://127.0.0.1:18420"


class AuthClientError(RuntimeError):
    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code
        self.user_message = message


def validate_auth_origin(origin: object) -> tuple[str, str | None, str]:
    """Validate an AskPane auth server origin.

    Accepts either:
    - Local prototype server strictly on http://127.0.0.1:<port> (port 1024..65535), OR
    - Public HTTPS domain (single-lookup pinned public IPv4, no LAN/private/reserved IPs, no redirects).
    """
    if not isinstance(origin, str):
        raise AuthClientError("bad_input", "认证服务地址格式无效。")
    trimmed = origin.strip().rstrip("/")
    if not trimmed or len(trimmed) > 260:
        raise AuthClientError("bad_input", "认证服务地址长度无效。")
    parts = urlsplit(trimmed)
    if parts.username or parts.password or parts.query or parts.fragment:
        raise AuthClientError("unsafe_url", "认证服务地址不允许携带账号、参数或锚点。")
    if parts.scheme == "http" and parts.hostname == "127.0.0.1" and parts.port and 1024 <= parts.port <= 65535 and parts.path in ("", "/"):
        canonical = f"http://127.0.0.1:{parts.port}"
        return canonical, None, canonical
    try:
        _, host, path_and_query = validate_public_web_url(trimmed)
    except WebFetchError as exc:
        raise AuthClientError(exc.code, "生产认证服务仅支持公网 HTTPS 域名（本地原型仅允许 http://127.0.0.1:<端口>）。") from exc
    if "?" in path_and_query:
        raise AuthClientError("unsafe_url", "认证服务地址不允许携带查询参数。")
    base_path = path_and_query.rstrip("/")
    if base_path == "/":
        base_path = ""
    try:
        ipv4 = resolve_public_web_ipv4(host)
    except WebFetchError as exc:
        raise AuthClientError(exc.code, "无法解析公网认证服务器地址或目标属于受限内网。") from exc
    return f"https://{host}{base_path}", host, f"https://{ipv4}{base_path}"


class AuthSessionCredential:
    """Windows DPAPI-encrypted session token bound to the auth server origin."""

    def __init__(self, root: Path, origin: str) -> None:
        cleaned = origin.strip().rstrip("/")
        if not cleaned or len(cleaned) > 260:
            raise ValueError("invalid auth origin")
        self.binding = f"auth-session|{cleaned}|"
        digest = hashlib.sha256(self.binding.encode("utf-8")).hexdigest()[:24]
        self.path = root / f"auth-session-{digest}.bin"

    def load(self) -> str | None:
        value = load_api_key(self.path)
        if value is None:
            return None
        if not value.startswith(self.binding):
            raise CredentialError("auth session credential mismatch")
        return value[len(self.binding):]

    def save(self, token: str) -> None:
        save_api_key(self.binding + token, self.path)

    def delete(self) -> None:
        delete_api_key(self.path)


def auth_request(
    origin: str,
    method: str,
    path: str,
    *,
    body: dict[str, Any] | None = None,
    token: str | None = None,
    timeout: float = 10.0,
    client_factory=None,
) -> dict[str, Any]:
    _, host, target = validate_auth_origin(origin)
    headers = {"User-Agent": "AskPane-AuthClient/1.2", "Accept": "application/json"}
    if host:
        headers["Host"] = host
    if token:
        headers["Authorization"] = f"Bearer {token}"
    kwargs: dict[str, Any] = {"headers": headers}
    if host:
        kwargs["extensions"] = {"sni_hostname": host.encode("ascii")}
    if body is not None:
        kwargs["json"] = body

    factory = client_factory or deepseek_provider.httpx.Client
    try:
        with factory(timeout=timeout, verify=True, trust_env=False, follow_redirects=False) as client:
            resp = client.request(method, f"{target}{path}", **kwargs)
    except Exception as exc:
        raise AuthClientError("network_error", "无法连接认证服务器，请确认本地认证服务已启动或检查网络。") from exc

    if 300 <= resp.status_code < 400:
        raise AuthClientError("redirect_blocked", "认证服务不允许重定向。")
    try:
        data = resp.json()
    except ValueError as exc:
        raise AuthClientError("invalid_response", "认证服务器返回了无效响应。") from exc
    if not isinstance(data, dict):
        raise AuthClientError("invalid_response", "认证服务器返回了无效格式。")
    if resp.status_code >= 400:
        err_code = str(data.get("error") or f"http_{resp.status_code}")
        err_msg = str(data.get("message") or err_code)
        raise AuthClientError(err_code, err_msg)
    return data
