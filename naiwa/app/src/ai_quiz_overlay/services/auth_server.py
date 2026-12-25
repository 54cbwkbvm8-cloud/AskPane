"""AskPane local / self-hosted authentication server (pure Python stdlib + SQLite).

Security guarantees:
- Passwords and recovery phrases are NEVER stored in plaintext: per-record 16-byte
  random salt + scrypt (with PBKDF2-HMAC-SHA256 fallback) + constant-time comparison.
- Session tokens are cryptographically random (32 bytes URL-safe), stored hashed
  in SQLite with explicit expiry, and revoked on logout or password reset.
- Standard REST endpoints designed to run locally on 127.0.0.1 or behind public HTTPS
  without changing the AskPane client.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import sqlite3
import threading
import time
from typing import Any
from urllib.parse import urlsplit

MAX_BODY_BYTES = 16 * 1024
SESSION_TTL_SECONDS = 30 * 24 * 3600
RESET_TTL_SECONDS = 10 * 60


def _hash_secret(secret: str, salt: bytes | None = None) -> str:
    salt_bytes = salt if salt is not None else secrets.token_bytes(16)
    raw = secret.encode("utf-8")
    if hasattr(hashlib, "scrypt"):
        derived = hashlib.scrypt(raw, salt=salt_bytes, n=2**14, r=8, p=1, dklen=32)
        return f"scrypt${salt_bytes.hex()}${derived.hex()}"
    derived = hashlib.pbkdf2_hmac("sha256", raw, salt_bytes, 260_000, dklen=32)
    return f"pbkdf2${salt_bytes.hex()}${derived.hex()}"


def _verify_secret(secret: str, stored: str) -> bool:
    try:
        scheme, salt_hex, digest_hex = stored.split("$", 2)
        salt_bytes = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
    except ValueError:
        return False
    raw = secret.encode("utf-8")
    if scheme == "scrypt" and hasattr(hashlib, "scrypt"):
        actual = hashlib.scrypt(raw, salt=salt_bytes, n=2**14, r=8, p=1, dklen=32)
    elif scheme == "pbkdf2":
        actual = hashlib.pbkdf2_hmac("sha256", raw, salt_bytes, 260_000, dklen=32)
    else:
        return False
    return hmac.compare_digest(actual, expected)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _valid_account(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip().lower()
    if not 3 <= len(cleaned) <= 80:
        return None
    if any(ch.isspace() or ord(ch) < 33 for ch in cleaned):
        return None
    return cleaned


def _valid_nickname(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = " ".join(value.split())
    if not 1 <= len(cleaned) <= 40 or any(ord(ch) < 32 for ch in cleaned):
        return None
    return cleaned


def _valid_password(value: object) -> str | None:
    if not isinstance(value, str) or not 8 <= len(value) <= 128:
        return None
    if any(ord(ch) < 32 for ch in value):
        return None
    return value


def _valid_recovery(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not 4 <= len(cleaned) <= 128 or any(ord(ch) < 32 for ch in cleaned):
        return None
    return cleaned


@dataclass
class AuthServerState:
    db_path: Path
    mode: str = "local"

    def __post_init__(self) -> None:
        self._lock = threading.Lock()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.executescript(
                """
                PRAGMA journal_mode=WAL;
                PRAGMA foreign_keys=ON;
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    account TEXT NOT NULL UNIQUE,
                    nickname TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    recovery_hash TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT '',
                    tone TEXT NOT NULL DEFAULT 'warm',
                    depth TEXT NOT NULL DEFAULT 'balanced',
                    onboarding_completed INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    expires_at INTEGER NOT NULL,
                    created_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS reset_codes (
                    account TEXT NOT NULL,
                    code_hash TEXT NOT NULL,
                    expires_at INTEGER NOT NULL,
                    used INTEGER NOT NULL DEFAULT 0
                );
                """
            )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _serialize_user(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": int(row["id"]),
            "account": str(row["account"]),
            "nickname": str(row["nickname"]),
            "role": str(row["role"] or ""),
            "tone": str(row["tone"] or "warm"),
            "depth": str(row["depth"] or "balanced"),
            "onboarding_completed": bool(row["onboarding_completed"]),
        }

    def _issue_session(self, user_id: int) -> str:
        token = f"askp_{secrets.token_urlsafe(32)}"
        now = int(time.time())
        self._conn.execute(
            "INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            (_hash_token(token), user_id, now + SESSION_TTL_SECONDS, now),
        )
        return token

    def register(self, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        account = _valid_account(payload.get("account"))
        nickname = _valid_nickname(payload.get("nickname"))
        password = _valid_password(payload.get("password"))
        recovery = _valid_recovery(payload.get("recovery_phrase"))
        if not account:
            return 400, {"error": "invalid_account", "message": "账号需为 3–80 位无空格字符。"}
        if not nickname:
            return 400, {"error": "invalid_nickname", "message": "用户昵称需为 1–40 个字符。"}
        if not password:
            return 400, {"error": "invalid_password", "message": "密码长度需为 8–128 位。"}
        if not recovery:
            return 400, {"error": "invalid_recovery", "message": "请设置 4–128 位安全恢复口令。"}

        pw_hash = _hash_secret(password)
        rec_hash = _hash_secret(recovery)
        now = int(time.time())
        with self._lock:
            exists = self._conn.execute("SELECT id FROM users WHERE account = ?", (account,)).fetchone()
            if exists:
                return 409, {"error": "account_exists", "message": "该账号已注册，请直接登录或找回密码。"}
            cur = self._conn.execute(
                """
                INSERT INTO users(account, nickname, password_hash, recovery_hash, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (account, nickname, pw_hash, rec_hash, now, now),
            )
            user_id = int(cur.lastrowid)
            token = self._issue_session(user_id)
            row = self._conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            self._conn.commit()
            return 201, {"token": token, "user": self._serialize_user(row)}

    def login(self, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        account = _valid_account(payload.get("account"))
        password = _valid_password(payload.get("password"))
        if not account or not password:
            return 400, {"error": "invalid_credentials", "message": "请输入有效的账号与密码。"}
        with self._lock:
            row = self._conn.execute("SELECT * FROM users WHERE account = ?", (account,)).fetchone()
            if not row or not _verify_secret(password, str(row["password_hash"])):
                return 401, {"error": "invalid_credentials", "message": "账号或密码不正确。"}
            token = self._issue_session(int(row["id"]))
            self._conn.commit()
            return 200, {"token": token, "user": self._serialize_user(row)}

    def forgot_password(self, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        account = _valid_account(payload.get("account"))
        if not account:
            return 400, {"error": "invalid_account", "message": "请输入有效的账号。"}
        code = f"{secrets.randbelow(900000) + 100000}"
        now = int(time.time())
        with self._lock:
            row = self._conn.execute("SELECT id FROM users WHERE account = ?", (account,)).fetchone()
            if not row:
                return 404, {"error": "account_not_found", "message": "未找到该账号，请检查输入或先注册。"}
            self._conn.execute("DELETE FROM reset_codes WHERE account = ?", (account,))
            self._conn.execute(
                "INSERT INTO reset_codes(account, code_hash, expires_at, used) VALUES (?, ?, ?, 0)",
                (account, _hash_secret(code), now + RESET_TTL_SECONDS),
            )
            self._conn.commit()
        resp: dict[str, Any] = {
            "ok": True,
            "expires_in_seconds": RESET_TTL_SECONDS,
            "mode": self.mode,
        }
        if self.mode == "local":
            resp["reset_code"] = code
        return 200, resp

    def reset_password(self, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        account = _valid_account(payload.get("account"))
        reset_code = str(payload.get("reset_code") or "").strip()
        recovery = _valid_recovery(payload.get("recovery_phrase"))
        new_password = _valid_password(payload.get("new_password"))
        if not account or not reset_code or not recovery or not new_password:
            return 400, {"error": "bad_input", "message": "请完整填写账号、重置校验码、安全恢复口令与新密码（至少 8 位）。"}
        now = int(time.time())
        with self._lock:
            user = self._conn.execute("SELECT * FROM users WHERE account = ?", (account,)).fetchone()
            if not user:
                return 404, {"error": "account_not_found", "message": "未找到该账号。"}
            if not _verify_secret(recovery, str(user["recovery_hash"])):
                return 403, {"error": "recovery_mismatch", "message": "安全恢复口令不匹配。"}
            code_row = self._conn.execute(
                "SELECT rowid, code_hash, expires_at, used FROM reset_codes WHERE account = ? ORDER BY rowid DESC LIMIT 1",
                (account,),
            ).fetchone()
            if (
                not code_row
                or int(code_row["used"]) != 0
                or int(code_row["expires_at"]) < now
                or not _verify_secret(reset_code, str(code_row["code_hash"]))
            ):
                return 403, {"error": "invalid_reset_code", "message": "重置校验码无效或已过期，请重新获取。"}
            new_hash = _hash_secret(new_password)
            self._conn.execute(
                "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
                (new_hash, now, int(user["id"])),
            )
            self._conn.execute("UPDATE reset_codes SET used = 1 WHERE account = ?", (account,))
            self._conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(user["id"]),))
            self._conn.commit()
            return 200, {"ok": True}

    def _authenticate(self, token: str | None) -> sqlite3.Row | None:
        if not token:
            return None
        now = int(time.time())
        hashed = _hash_token(token)
        row = self._conn.execute(
            """
            SELECT u.* FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ? AND s.expires_at > ?
            """,
            (hashed, now),
        ).fetchone()
        return row

    def me(self, token: str | None) -> tuple[int, dict[str, Any]]:
        with self._lock:
            row = self._authenticate(token)
            if not row:
                return 401, {"error": "unauthorized", "message": "登录状态已失效，请重新登录。"}
            return 200, {"user": self._serialize_user(row)}

    def logout(self, token: str | None) -> tuple[int, dict[str, Any]]:
        if not token:
            return 200, {"ok": True}
        with self._lock:
            self._conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(token),))
            self._conn.commit()
        return 200, {"ok": True}

    def update_profile(self, token: str | None, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        with self._lock:
            user = self._authenticate(token)
            if not user:
                return 401, {"error": "unauthorized", "message": "登录状态已失效，请重新登录。"}
            nickname = str(user["nickname"])
            if "nickname" in payload and payload["nickname"] is not None:
                valid = _valid_nickname(payload["nickname"])
                if not valid:
                    return 400, {"error": "invalid_nickname", "message": "用户昵称需为 1–40 个字符。"}
                nickname = valid
            role = str(user["role"] or "")
            if "role" in payload and isinstance(payload["role"], str):
                role = " ".join(payload["role"].split())[:60]
            tone = str(user["tone"] or "warm")
            if "tone" in payload and payload["tone"] in ("concise", "warm", "professional", "witty", "socratic"):
                tone = str(payload["tone"])
            depth = str(user["depth"] or "balanced")
            if "depth" in payload and payload["depth"] in ("brief", "balanced", "deep"):
                depth = str(payload["depth"])
            onboarding = bool(user["onboarding_completed"])
            if "onboarding_completed" in payload and isinstance(payload["onboarding_completed"], bool):
                onboarding = payload["onboarding_completed"]
            now = int(time.time())
            self._conn.execute(
                """
                UPDATE users
                SET nickname = ?, role = ?, tone = ?, depth = ?, onboarding_completed = ?, updated_at = ?
                WHERE id = ?
                """,
                (nickname, role, tone, depth, 1 if onboarding else 0, now, int(user["id"])),
            )
            updated = self._conn.execute("SELECT * FROM users WHERE id = ?", (int(user["id"]),)).fetchone()
            self._conn.commit()
            return 200, {"user": self._serialize_user(updated)}


def start_server(
    host: str,
    port: int,
    db_path: Path,
    *,
    mode: str = "local",
) -> tuple[ThreadingHTTPServer, AuthServerState, int]:
    state = AuthServerState(db_path=db_path, mode=mode)

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args: object) -> None:
            return

        def _send_json(self, status: int, body: dict[str, Any]) -> None:
            raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(raw)

        def _bearer(self) -> str | None:
            auth = self.headers.get("Authorization") or ""
            if auth.startswith("Bearer "):
                val = auth[7:].strip()
                return val or None
            return None

        def _read_json(self) -> dict[str, Any] | None:
            try:
                length = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                return None
            if length < 0 or length > MAX_BODY_BYTES:
                return None
            if length == 0:
                return {}
            raw = self.rfile.read(length)
            try:
                parsed = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, ValueError):
                return None
            return parsed if isinstance(parsed, dict) else None

        def do_GET(self) -> None:
            path = urlsplit(self.path).path
            if path == "/api/v1/health":
                self._send_json(200, {
                    "status": "ok",
                    "service": "askpane-auth",
                    "protocol_version": 1,
                    "mode": state.mode,
                })
                return
            if path == "/api/v1/auth/me":
                status, data = state.me(self._bearer())
                self._send_json(status, data)
                return
            self._send_json(404, {"error": "not_found"})

        def do_POST(self) -> None:
            path = urlsplit(self.path).path
            body = self._read_json()
            if body is None:
                self._send_json(400, {"error": "invalid_json"})
                return
            if path == "/api/v1/auth/register":
                status, data = state.register(body)
            elif path == "/api/v1/auth/login":
                status, data = state.login(body)
            elif path == "/api/v1/auth/forgot-password":
                status, data = state.forgot_password(body)
            elif path == "/api/v1/auth/reset-password":
                status, data = state.reset_password(body)
            elif path == "/api/v1/auth/logout":
                status, data = state.logout(self._bearer())
            elif path == "/api/v1/profile":
                status, data = state.update_profile(self._bearer(), body)
            else:
                self._send_json(404, {"error": "not_found"})
                return
            self._send_json(status, data)

        def do_PATCH(self) -> None:
            path = urlsplit(self.path).path
            body = self._read_json()
            if body is None:
                self._send_json(400, {"error": "invalid_json"})
                return
            if path == "/api/v1/profile":
                status, data = state.update_profile(self._bearer(), body)
                self._send_json(status, data)
                return
            self._send_json(404, {"error": "not_found"})

    httpd = ThreadingHTTPServer((host, port), Handler)
    actual_port = int(httpd.server_address[1])
    return httpd, state, actual_port


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="AskPane Authentication Server (local prototype / self-hosted)")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=18420, help="Listen port (default 18420)")
    default_db = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "NaiwaModern" / "auth-server.sqlite3"
    parser.add_argument("--db", type=Path, default=default_db, help="SQLite database path")
    parser.add_argument("--mode", choices=("local", "production"), default="local", help="Deployment mode")
    args = parser.parse_args(argv)
    httpd, state, actual_port = start_server(args.host, args.port, args.db, mode=args.mode)
    print(f"ASKPANE_AUTH_READY http://{args.host}:{actual_port}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.shutdown()
        httpd.server_close()
        state.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
