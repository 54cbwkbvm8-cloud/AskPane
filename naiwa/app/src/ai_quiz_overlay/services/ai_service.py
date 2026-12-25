"""Versioned AI service over the inherited binary stdin/stdout streams."""

from collections.abc import Callable
from dataclasses import replace
import base64
import json
import struct
import sys
from threading import Event, Thread
from typing import BinaryIO

from ..config import AppConfig, get_config_path
from ..credentials import CredentialError, delete_api_key, get_api_key_path, load_api_key, save_api_key
from ..platform_support import UnsupportedPlatformError
from .chat_provider import ChatRequest, ProviderRequestError, ProviderUnavailableError
from .chat_session import CHAT_SYSTEM_PROMPT
from .modern_ai_settings import ModernAISettings, ModernAISettingsStore, SETTINGS_FILE_NAME, require_official_origin
from .persona import apply_persona
from .provider_execution import ProviderExecution
from .provider_registry import create_chat_provider
from .providers import (
    DEFAULT_MODEL_BY_PROVIDER,
    OFFICIAL_PROVIDER_ORIGINS,
    PROVIDER_IDS,
    provider_supports_vision,
)

from .auth_client import AuthClientError, AuthSessionCredential, auth_request
from .cloud_workspace import (
    CloudCredential,
    CloudWorkspaceError,
    check_health as cloud_check_health,
    download_artifact as cloud_download_artifact,
    run_cloud_task,
)
from .deepseek_pricing import estimate_input_cost, load_pricing
from .m4_attachments import compose_attachment_prompt, parse_selected_attachment, signature
from .marketplace import MarketplaceError, fetch_github_marketplace, fetch_marketplace_item
from .plugin_tools import format_citation, inspect_spreadsheet
from .web_reader import WebFetchError, fetch_public_webpage

VERSION = 2
FRAME_LIMIT = 256 * 1024
TEXT_LIMIT = 2000
MEMORY_LIMIT = 800
PROJECT_INSTRUCTION_LIMIT = 2048
PLUGIN_CONTEXT_LIMIT = 16 * 1024
HISTORY_LIMIT = 48 * 1024
ANSWER_LIMIT = 512 * 1024
MAX_ID = 2**32 - 1
KEY_LIMIT = 512
TEST_TIMEOUT = 10


class BadFrame(ValueError):
    """An invalid message without verbatim peer data."""


def _read_exact(source: BinaryIO, size: int) -> bytes:
    data = bytearray()
    while len(data) < size:
        chunk = source.read(size - len(data))
        if not chunk:
            raise EOFError
        data.extend(chunk)
    return bytes(data)


def _unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise BadFrame
        result[key] = value
    return result


def _nonfinite(_: str) -> object:
    raise BadFrame


def _check_depth(value: object, depth: int = 0) -> None:
    if depth > 8:
        raise BadFrame
    if isinstance(value, dict):
        for item in value.values():
            _check_depth(item, depth + 1)
    elif isinstance(value, list):
        for item in value:
            _check_depth(item, depth + 1)
    elif isinstance(value, str):
        value.encode("utf-8")  # Reject escaped, unpaired surrogates too.


def read_frame(source: BinaryIO) -> dict:
    size, = struct.unpack(">I", _read_exact(source, 4))
    if not 1 <= size <= FRAME_LIMIT:
        raise BadFrame
    try:
        frame = json.loads(_read_exact(source, size).decode("utf-8"), object_pairs_hook=_unique,
                           parse_constant=_nonfinite)
        _check_depth(frame)
    except (ValueError, RecursionError) as exc:
        raise BadFrame from exc
    if not isinstance(frame, dict):
        raise BadFrame
    return frame


def _id(value: object) -> bool:
    return type(value) is int and 0 < value <= MAX_ID


def _text(value: object, limit: int) -> bool:
    return isinstance(value, str) and bool(value.strip()) and len(value.encode("utf-8")) <= limit


def _fields(frame: dict, fields: set[str]) -> bool:
    return set(frame) == {"v", "kind", "id", *fields}


def _valid_key(value: str) -> bool:
    return 1 <= len(value) <= KEY_LIMIT and all(33 <= ord(char) <= 126 for char in value)


def _history(value: object) -> bool:
    if not isinstance(value, list) or len(value) > 32 or len(value) % 2:
        return False
    total = 0
    for index, message in enumerate(value):
        if (not isinstance(message, dict) or set(message) != {"role", "content"}
                or message["role"] != ("user" if index % 2 == 0 else "assistant")
                or not _text(message["content"], TEXT_LIMIT if index % 2 == 0 else HISTORY_LIMIT)):
            return False
        total += len(message["content"].encode("utf-8"))
    return total <= HISTORY_LIMIT


def _bounded_prompt_block(value: object, limit: int) -> bool:
    if not isinstance(value, str) or not value.strip():
        return False
    encoded = value.encode("utf-8")
    if len(encoded) > limit:
        return False
    return all(ord(ch) >= 32 or ch in "\n\r\t" for ch in value)


def _memory(value: object) -> bool:
    return _bounded_prompt_block(value, MEMORY_LIMIT)


def _attached_files(frame: dict) -> bool:
    fields = {"session", "text", "history"}
    if "memory" in frame:
        if not _memory(frame["memory"]):
            return False
        fields = fields | {"memory"}
    if "projectInstruction" in frame:
        if not _bounded_prompt_block(frame["projectInstruction"], PROJECT_INSTRUCTION_LIMIT):
            return False
        fields = fields | {"projectInstruction"}
    if "pluginContext" in frame:
        if not _bounded_prompt_block(frame["pluginContext"], PLUGIN_CONTEXT_LIMIT):
            return False
        fields = fields | {"pluginContext"}
    if "pictureBytes" in frame:
        return (_fields(frame, fields | {"pictureBytes"}) and
                type(frame["pictureBytes"]) is int and 33 <= frame["pictureBytes"] <= 8 * 1024 * 1024)
    if _fields(frame, fields):
        return True
    if not _fields(frame, fields | {"attachments"}):
        return False
    selected = frame["attachments"]
    return isinstance(selected, list) and 1 <= len(selected) <= 5 and all(
        isinstance(item, dict) and set(item) == {"path", "signature"}
        and _text(item["path"], 16 * 1024) and isinstance(item["signature"], str)
        and len(item["signature"]) == 64 and all(char in "0123456789abcdef" for char in item["signature"])
        for item in selected
    )


class AIService:
    def __init__(self, read_config: Callable[[], AppConfig], read_key: Callable[[], str | None],
                 key_exists: Callable[[], bool], write_key: Callable[[str], None] | None = None,
                 *, settings: ModernAISettingsStore | None = None,
                 delete_key: Callable[[], None] | None = None) -> None:
        self.read_config = read_config
        self.read_key = read_key
        self.key_exists = key_exists
        self.write_key = write_key
        self.settings = settings
        self.delete_key = delete_key

    def serve(self, source: BinaryIO, sink: BinaryIO) -> int:
        def reply(kind: str, **fields: object) -> None:
            body = json.dumps({"v": VERSION, "kind": kind, **fields},
                              ensure_ascii=False, allow_nan=False).encode("utf-8")
            if len(body) > FRAME_LIMIT:
                raise BadFrame
            sink.write(struct.pack(">I", len(body)) + body)
            sink.flush()

        reply("hello")
        try:
            frame = read_frame(source)
        except EOFError:
            return 0
        except BadFrame:
            return 2
        request_id = frame.get("id")
        if not _id(request_id):
            return 2
        if type(frame.get("v")) is not int or frame["v"] != VERSION:
            reply("rejected", id=request_id, code="bad_version")
            return 0
        kind = frame.get("kind")
        if kind == "shutdown" and _fields(frame, set()):
            reply("closed", id=request_id)
        elif (kind == "save_key" and self.write_key
              and set(frame) - {"target", "provider"} == {"v", "kind", "id", "key"}
              and _text(frame["key"], KEY_LIMIT)):
            self._save_key(reply, request_id, frame.pop("key").strip(), frame.get("target"), frame.get("provider"))
        elif (kind == "delete_key" and self.delete_key
              and set(frame) - {"target", "provider"} == {"v", "kind", "id"}):
            self._delete_key(reply, request_id, frame.get("target"), frame.get("provider"))
        elif self.settings is not None and (
            (kind in ("settings_get", "settings_reset") and _fields(frame, set()))
            or (kind == "settings_update" and _fields(frame, {"settings"}))
        ):
            self._settings(reply, request_id, kind, frame.get("settings"))
        elif kind == "test_connection" and set(frame) - {"provider", "model", "target"} == {"v", "kind", "id"}:
            self._test_connection(reply, request_id, frame.get("provider"), frame.get("model"), frame.get("target"))
        elif kind in ("health", "config", "capabilities") and _fields(frame, set()):
            self._status(reply, request_id)
        elif kind == "preview_attachment" and _fields(frame, {"path"}) and _text(frame["path"], 16 * 1024):
            self._preview_attachment(reply, request_id, frame["path"])
        elif kind == "web_fetch" and _fields(frame, {"url"}) and _text(frame["url"], 1024):
            self._handle_web_fetch(reply, request_id, frame["url"])
        elif kind == "table_inspect" and (
            (_fields(frame, {"path"}) and _text(frame["path"], 16 * 1024))
            or (_fields(frame, {"csvText"}) and _text(frame["csvText"], 128 * 1024))
        ):
            self._handle_table_inspect(reply, request_id, frame.get("path"), frame.get("csvText"))
        elif (kind == "citation_format" and _fields(frame, {"rawText", "style"})
              and _text(frame["rawText"], 8192) and isinstance(frame.get("style"), str)):
            self._handle_citation_format(reply, request_id, frame["rawText"], frame["style"])
        elif kind == "agent_turn" and isinstance(frame.get("messages"), list) and isinstance(frame.get("tools"), list):
            self._handle_agent_turn(source, reply, frame)
        elif kind == "cloud_save_token" and _text(frame.get("endpoint"), 260) and _text(frame.get("token"), KEY_LIMIT):
            self._handle_cloud_save_token(reply, request_id, frame["endpoint"], frame.pop("token").strip())
        elif kind == "cloud_delete_token" and _text(frame.get("endpoint"), 260):
            self._handle_cloud_delete_token(reply, request_id, frame["endpoint"])
        elif kind == "cloud_token_status" and _text(frame.get("endpoint"), 260):
            self._handle_cloud_token_status(reply, request_id, frame["endpoint"])
        elif kind == "cloud_health" and _text(frame.get("endpoint"), 260):
            self._handle_cloud_health(reply, request_id, frame["endpoint"])
        elif kind == "cloud_exec" and _text(frame.get("endpoint"), 260) and _text(frame.get("command"), 128):
            self._handle_cloud_exec(source, reply, frame)
        elif kind == "auth_call" and isinstance(frame.get("payload"), dict):
            self._handle_auth_call(reply, request_id, frame["payload"])
        elif kind == "marketplace_fetch" and _fields(frame, {"repo"}) and _text(frame["repo"], 256):
            self._handle_marketplace_fetch(reply, request_id, frame["repo"])
        elif (kind == "marketplace_fetch_item"
              and _fields(frame, {"repo", "branch", "itemKind", "sourcePath"})
              and _text(frame["repo"], 256) and _text(frame["branch"], 80)
              and _text(frame["itemKind"], 16) and _text(frame["sourcePath"], 240)):
            self._handle_marketplace_fetch_item(
                reply, request_id, frame["repo"], frame["branch"], frame["itemKind"], frame["sourcePath"]
            )
        elif (kind == "cloud_download" and _text(frame.get("endpoint"), 260)
              and _text(frame.get("sessionId"), 128) and _text(frame.get("artifactName"), 256)
              and _text(frame.get("destPath"), 4096)):
            self._handle_cloud_download(reply, request_id, frame)
        elif (kind == "start" and _attached_files(frame)
              and _id(frame["session"]) and _text(frame["text"], TEXT_LIMIT) and _history(frame["history"])):
            self._start(source, reply, frame)
        else:
            reply("rejected", id=request_id, code="bad_input")
        return 0

    def _base_url_for(self, provider: str) -> str:
        return OFFICIAL_PROVIDER_ORIGINS[provider]

    def _configuration(self) -> tuple[AppConfig, str | None]:
        if self.settings is None:
            return self.read_config(), None
        snapshot = self.settings.read()
        return snapshot.runtime(), snapshot.settings.system_prompt

    def _check_origin(self, config: AppConfig) -> None:
        if self.settings is not None:
            require_official_origin(config)

    def _credential(self, config: AppConfig) -> str | None:
        self._check_origin(config)
        provider = getattr(config, "api_provider", "deepseek")
        if config.compatible_origin or provider == "compatible":
            if not self.settings or not config.compatible_origin:
                raise CredentialError("no bound credential store")
            key = self.settings.credential(config.compatible_origin).load()
        elif provider in ("openai", "anthropic", "google"):
            if not self.settings:
                raise CredentialError("no bound credential store")
            key = self.settings.provider_credential(provider).load()
        else:
            key = self.read_key()
        if key is not None and not _valid_key(key):
            raise CredentialError("invalid stored API key")
        return key

    def _has_key(self, origin: str | None, provider: str = "deepseek") -> bool:
        if origin or provider == "compatible":
            return bool(origin and self.settings and self.settings.credential(origin).path.is_file())
        if provider in ("openai", "anthropic", "google"):
            return bool(self.settings and self.settings.provider_credential(provider).path.is_file())
        return self.key_exists()

    def _credentials_map(self, compatible_origin: str | None) -> dict[str, str]:
        return {
            "deepseek": "configured" if self._has_key(None, "deepseek") else "missing",
            "openai": "configured" if self._has_key(None, "openai") else "missing",
            "anthropic": "configured" if self._has_key(None, "anthropic") else "missing",
            "google": "configured" if self._has_key(None, "google") else "missing",
            "compatible": "configured" if self._has_key(compatible_origin, "compatible") else "missing",
        }

    def _save_key(self, reply: Callable, request_id: int, key: str, target=None, provider=None) -> None:
        if not _valid_key(key):
            reply("rejected", id=request_id, code="bad_input")
            return
        if provider is not None and (not isinstance(provider, str) or provider not in PROVIDER_IDS):
            reply("rejected", id=request_id, code="bad_input")
            return
        resolved = provider or ("compatible" if target is not None else "deepseek")
        if resolved in ("openai", "anthropic", "google"):
            if target is not None or self.settings is None:
                reply("rejected", id=request_id, code="bad_input")
                return
            try:
                self.settings.provider_credential(resolved).save(key)
            except (ValueError, RuntimeError, UnsupportedPlatformError, OSError):
                reply("rejected", id=request_id, code="credential_error")
            else:
                reply("saved", id=request_id)
            return
        if self.settings is not None:
            try:
                config, _ = self._configuration()
                if resolved == "compatible":
                    if target != config.compatible_origin:
                        raise ValueError("target changed")
                elif provider is None and target != config.compatible_origin:
                    raise ValueError("target changed")
            except (ValueError, OSError, RuntimeError):
                reply("rejected", id=request_id, code="config_error")
                return
        try:
            if resolved == "compatible" and target and self.settings:
                self.settings.credential(target).save(key)
            elif resolved == "deepseek" and target is None:
                self.write_key(key)
            else:
                raise CredentialError("target changed")
        except (ValueError, RuntimeError, UnsupportedPlatformError, OSError):
            reply("rejected", id=request_id, code="credential_error")
        else:
            reply("saved", id=request_id)

    def _delete_key(self, reply: Callable, request_id: int, target=None, provider=None) -> None:
        if provider is not None and (not isinstance(provider, str) or provider not in PROVIDER_IDS):
            reply("rejected", id=request_id, code="bad_input")
            return
        resolved = provider or ("compatible" if target is not None else "deepseek")
        try:
            if resolved in ("openai", "anthropic", "google"):
                if target is not None or self.settings is None:
                    raise CredentialError("invalid provider target")
                self.settings.provider_credential(resolved).delete()
            elif resolved == "compatible":
                if not self.settings or not target or target != self.settings.read().settings.compatible_origin:
                    raise CredentialError("target changed")
                self.settings.credential(target).delete()
            else:
                if target is not None:
                    raise CredentialError("target changed")
                if provider is None and self.settings and self.settings.read().settings.compatible_origin is not None:
                    raise CredentialError("target changed")
                self.delete_key()
        except (ValueError, RuntimeError, UnsupportedPlatformError, OSError):
            reply("rejected", id=request_id, code="credential_error")
        else:
            reply("deleted", id=request_id)

    def _settings(self, reply: Callable, request_id: int, kind: str, fields: object) -> None:
        try:
            updated = ModernAISettings.parse(fields) if kind == "settings_update" else ModernAISettings()
        except ValueError:
            reply("rejected", id=request_id, code="bad_input")
            return
        try:
            if kind == "settings_get":
                snapshot = self.settings.read()
                settings, source = snapshot.settings, snapshot.source
            else:
                self.settings.write(updated)
                settings, source = updated, "saved"
            credential = "configured" if self._has_key(settings.compatible_origin, settings.provider) else "missing"
            data = {
                **settings.document(),
                "source": source,
                "credential": credential,
                "credentials": self._credentials_map(settings.compatible_origin),
            }
        except (OSError, RuntimeError):
            reply("rejected", id=request_id, code="config_error")
        else:
            reply("settings", id=request_id, data=data)

    def _status(self, reply: Callable, request_id: int) -> None:
        try:
            config, _ = self._configuration()
            provider = create_chat_provider(config.access_method)
            api_provider = getattr(config, "api_provider", "deepseek")
            if config.compatible_origin:
                api_provider = "compatible"
            reply("ready", id=request_id, data={
                "credential": "configured" if self._has_key(config.compatible_origin, api_provider) else "missing",
                "credentials": self._credentials_map(config.compatible_origin),
                "provider": api_provider,
                "model": config.model,
                "mode": config.work_mode,
                "thinking_effort": config.thinking_effort,
                "streaming": provider.capabilities.streaming,
                **({"compatible_origin": config.compatible_origin} if config.compatible_origin else {}),
                "images": (
                    not config.compatible_origin
                    and provider.capabilities.images
                    and provider_supports_vision(api_provider, config.model)
                ),
                "timeout_seconds": config.timeout_seconds,
            })
        except (ValueError, OSError, RuntimeError):
            reply("rejected", id=request_id, code="config_error")

    def _test_connection(self, reply: Callable, request_id: int, provider_override=None, model_override=None, target_override=None) -> None:
        if provider_override is not None and (not isinstance(provider_override, str) or provider_override not in PROVIDER_IDS):
            reply("rejected", id=request_id, code="bad_input")
            return
        if model_override is not None and (not isinstance(model_override, str) or not model_override.strip() or len(model_override) > 128):
            reply("rejected", id=request_id, code="bad_input")
            return
        try:
            config, _ = self._configuration()
            if provider_override is not None:
                if provider_override == "compatible":
                    origin = target_override or config.compatible_origin
                    if not origin or origin != config.compatible_origin:
                        raise ValueError("compatible target mismatch")
                    config = replace(config, api_provider="compatible", compatible_origin=origin,
                                     model=model_override or config.model)
                else:
                    config = replace(
                        config,
                        api_provider=provider_override,
                        base_url=self._base_url_for(provider_override),
                        compatible_origin=None,
                        model=model_override or DEFAULT_MODEL_BY_PROVIDER[provider_override],
                    )
            provider = create_chat_provider(config.access_method)
            key = self._credential(config)
        except (CredentialError, UnsupportedPlatformError):
            reply("rejected", id=request_id, code="credential_error")
            return
        except ProviderUnavailableError:
            reply("rejected", id=request_id, code="provider_unavailable")
            return
        except (ValueError, OSError, RuntimeError):
            reply("rejected", id=request_id, code="config_error")
            return
        if key is None:
            reply("rejected", id=request_id, code="credential_missing")
            return

        probe = replace(config, thinking=False, thinking_effort="off", timeout_seconds=min(config.timeout_seconds, TEST_TIMEOUT))
        request = ChatRequest(probe, key, [{"role": "user", "content": "Reply with OK."}], max_tokens=16 if probe.api_provider in ("anthropic", "google", "openai") else 1)
        received = 0

        def limit_response(text: str) -> None:
            nonlocal received
            received += len(text.encode("utf-8"))
            if received > 4096:
                raise ProviderRequestError("connection test response exceeds its limit", "response_limit")

        result = ProviderExecution(provider, request).run(limit_response)
        if result is not None and result.status == "completed" and result.answer.strip():
            reply("connection_tested", id=request_id)
        else:
            reply("rejected", id=request_id, code=(result.code if result else None) or "invalid_response")

    def _web_fetch_origin_override(self) -> str | None:
        return None

    def _cloud_origin_override(self) -> str | None:
        return None

    def _marketplace_origin_override(self) -> str | None:
        return None

    def _handle_marketplace_fetch(self, reply: Callable, request_id: int, repo: str) -> None:
        try:
            data = fetch_github_marketplace(
                repo, allow_loopback_origin=self._marketplace_origin_override()
            )
        except MarketplaceError as exc:
            reply("rejected", id=request_id, code=exc.code)
        else:
            reply("marketplace_fetched", id=request_id, data=data)

    def _handle_marketplace_fetch_item(
        self, reply: Callable, request_id: int, repo: str, branch: str, item_kind: str, source_path: str
    ) -> None:
        try:
            data = fetch_marketplace_item(
                repo, branch, item_kind, source_path,
                allow_loopback_origin=self._marketplace_origin_override(),
            )
        except MarketplaceError as exc:
            reply("rejected", id=request_id, code=exc.code)
        else:
            reply("marketplace_item", id=request_id, data=data)

    def _cloud_credential(self, endpoint: str) -> CloudCredential:
        root = self.settings.path.parent if self.settings is not None else get_config_path().parent
        return CloudCredential(root, endpoint)

    def _auth_credential(self, origin: str) -> AuthSessionCredential:
        root = self.settings.path.parent if self.settings is not None else get_config_path().parent
        return AuthSessionCredential(root, origin)

    def _handle_auth_call(self, reply: Callable, request_id: int, payload: dict) -> None:
        op = payload.get("op")
        origin = payload.get("origin")
        if not isinstance(op, str) or not isinstance(origin, str):
            reply("rejected", id=request_id, code="bad_input")
            return
        try:
            cred = self._auth_credential(origin)
            if op == "health":
                data = auth_request(origin, "GET", "/api/v1/health")
                reply("auth_ok", id=request_id, data=data)
            elif op == "register":
                data = auth_request(origin, "POST", "/api/v1/auth/register", body={
                    "account": payload.get("account"),
                    "nickname": payload.get("nickname"),
                    "password": payload.get("password"),
                    "recovery_phrase": payload.get("recovery_phrase"),
                })
                tok = data.pop("token", None)
                if isinstance(tok, str) and tok:
                    cred.save(tok)
                reply("auth_ok", id=request_id, data=data)
            elif op == "login":
                data = auth_request(origin, "POST", "/api/v1/auth/login", body={
                    "account": payload.get("account"),
                    "password": payload.get("password"),
                })
                tok = data.pop("token", None)
                if isinstance(tok, str) and tok:
                    cred.save(tok)
                reply("auth_ok", id=request_id, data=data)
            elif op == "forgot_password":
                data = auth_request(origin, "POST", "/api/v1/auth/forgot-password", body={
                    "account": payload.get("account"),
                })
                reply("auth_ok", id=request_id, data=data)
            elif op == "reset_password":
                data = auth_request(origin, "POST", "/api/v1/auth/reset-password", body={
                    "account": payload.get("account"),
                    "reset_code": payload.get("reset_code"),
                    "recovery_phrase": payload.get("recovery_phrase"),
                    "new_password": payload.get("new_password"),
                })
                try:
                    cred.delete()
                except Exception:
                    pass
                reply("auth_ok", id=request_id, data=data)
            elif op == "me":
                tok = cred.load()
                if not tok:
                    reply("auth_err", id=request_id, data={"code": "unauthorized", "message": "未保存会话令牌。"})
                    return
                data = auth_request(origin, "GET", "/api/v1/auth/me", token=tok)
                reply("auth_ok", id=request_id, data=data)
            elif op == "update_profile":
                tok = cred.load()
                if not tok:
                    reply("auth_err", id=request_id, data={"code": "unauthorized", "message": "未保存会话令牌。"})
                    return
                body = {k: payload[k] for k in ("nickname", "role", "tone", "depth", "onboarding_completed") if k in payload}
                data = auth_request(origin, "PATCH", "/api/v1/profile", body=body, token=tok)
                reply("auth_ok", id=request_id, data=data)
            elif op == "logout":
                tok = cred.load()
                if tok:
                    try:
                        auth_request(origin, "POST", "/api/v1/auth/logout", token=tok)
                    except AuthClientError:
                        pass
                try:
                    cred.delete()
                except Exception:
                    pass
                reply("auth_ok", id=request_id, data={"ok": True})
            else:
                reply("rejected", id=request_id, code="bad_input")
        except AuthClientError as exc:
            reply("auth_err", id=request_id, data={"code": exc.code, "message": exc.user_message or exc.code})
        except (CredentialError, UnsupportedPlatformError, ValueError, OSError):
            reply("auth_err", id=request_id, data={"code": "credential_error", "message": "本机 DPAPI 会话凭据读写失败。"})

    def _handle_cloud_save_token(self, reply: Callable, request_id: int, endpoint: str, token: str) -> None:
        if not _valid_key(token):
            reply("rejected", id=request_id, code="bad_input")
            return
        try:
            self._cloud_credential(endpoint).save(token)
        except (ValueError, RuntimeError, UnsupportedPlatformError, OSError):
            reply("rejected", id=request_id, code="credential_error")
        else:
            reply("saved", id=request_id)

    def _handle_cloud_delete_token(self, reply: Callable, request_id: int, endpoint: str) -> None:
        try:
            self._cloud_credential(endpoint).delete()
        except (ValueError, RuntimeError, UnsupportedPlatformError, OSError):
            reply("rejected", id=request_id, code="credential_error")
        else:
            reply("deleted", id=request_id)

    def _handle_cloud_token_status(self, reply: Callable, request_id: int, endpoint: str) -> None:
        try:
            exists = self._cloud_credential(endpoint).path.is_file()
        except (ValueError, OSError):
            reply("rejected", id=request_id, code="bad_input")
        else:
            reply("cloud_status", id=request_id, data={"credential": "configured" if exists else "missing"})

    def _handle_cloud_health(self, reply: Callable, request_id: int, endpoint: str) -> None:
        try:
            data = cloud_check_health(endpoint, allow_loopback_origin=self._cloud_origin_override())
        except CloudWorkspaceError as exc:
            reply("rejected", id=request_id, code=exc.code)
        else:
            reply("cloud_health", id=request_id, data=data)

    def _handle_cloud_exec(self, source: BinaryIO, reply: Callable, frame: dict) -> None:
        request_id = frame["id"]
        endpoint = frame["endpoint"]
        try:
            token = self._cloud_credential(endpoint).load()
        except (CredentialError, UnsupportedPlatformError, ValueError, OSError):
            reply("rejected", id=request_id, code="credential_error")
            return
        if not token:
            reply("rejected", id=request_id, code="credential_missing")
            return
        reply("accepted", id=request_id)
        cancelled = Event()

        def watch_cancel() -> None:
            try:
                ctrl = read_frame(source)
                if ctrl.get("kind") in ("cancel", "shutdown"):
                    cancelled.set()
            except (BadFrame, EOFError, OSError):
                cancelled.set()

        Thread(target=watch_cancel, daemon=True).start()
        seq = 0

        def on_log(stream_name: str, text: str) -> None:
            nonlocal seq
            if seq >= 4000:
                return
            reply("cloud_log", id=request_id, seq=seq, data={"stream": stream_name, "text": text[:1024]})
            seq += 1

        try:
            args = frame.get("args") or []
            if not isinstance(args, list) or not all(isinstance(a, str) for a in args):
                raise CloudWorkspaceError("bad_input", "invalid args")
            write_file = frame.get("writeFile")
            if write_file is not None and not isinstance(write_file, dict):
                raise CloudWorkspaceError("bad_input", "invalid writeFile")
            timeout_sec = int(frame.get("timeoutSeconds") or 30)
            result = run_cloud_task(
                endpoint,
                token,
                command=frame["command"],
                args=args,
                session_id=frame.get("sessionId"),
                write_file=write_file,
                timeout_seconds=max(1, min(timeout_sec, 60)),
                on_log=on_log,
                cancel=cancelled,
                allow_loopback_origin=self._cloud_origin_override(),
            )
        except CloudWorkspaceError as exc:
            reply("failed", id=request_id, code=exc.code)
        else:
            reply("cloud_done", id=request_id, data=result)

    def _handle_cloud_download(self, reply: Callable, request_id: int, frame: dict) -> None:
        from pathlib import Path

        endpoint = frame["endpoint"]
        try:
            token = self._cloud_credential(endpoint).load()
        except (CredentialError, UnsupportedPlatformError, ValueError, OSError):
            reply("rejected", id=request_id, code="credential_error")
            return
        if not token:
            reply("rejected", id=request_id, code="credential_missing")
            return
        try:
            result = cloud_download_artifact(
                endpoint,
                token,
                frame["sessionId"],
                frame["artifactName"],
                Path(frame["destPath"]),
                allow_loopback_origin=self._cloud_origin_override(),
            )
        except (CloudWorkspaceError, OSError) as exc:
            code = exc.code if isinstance(exc, CloudWorkspaceError) else "io"
            reply("rejected", id=request_id, code=code)
        else:
            reply("cloud_downloaded", id=request_id, data=result)

    def _handle_agent_turn(self, source: BinaryIO, reply: Callable, frame: dict) -> None:
        request_id = frame["id"]
        reply("accepted", id=request_id)
        try:
            config, custom_prompt = self._configuration()
            provider = create_chat_provider(config.access_method)
            key = self._credential(config)
        except (CredentialError, UnsupportedPlatformError):
            reply("failed", id=request_id, code="credential_error")
            return
        except ProviderUnavailableError:
            reply("failed", id=request_id, code="provider_unavailable")
            return
        except (ValueError, OSError, RuntimeError):
            reply("failed", id=request_id, code="config_error")
            return
        if not key:
            reply("failed", id=request_id, code="credential_missing")
            return

        cancelled = Event()
        execution = None

        def watch_cancel() -> None:
            try:
                ctrl = read_frame(source)
                if ctrl.get("kind") in ("cancel", "shutdown"):
                    cancelled.set()
            except (BadFrame, EOFError, OSError):
                pass
            cancelled.set()
            if execution is not None:
                execution.stop()

        Thread(target=watch_cancel, daemon=True).start()

        base_sys = frame.get("systemPrompt") or custom_prompt or CHAT_SYSTEM_PROMPT
        sections = [str(base_sys)]
        if isinstance(frame.get("projectInstruction"), str) and frame["projectInstruction"].strip():
            sections.append(f"[项目专属指令]\n{frame['projectInstruction'].strip()}")
        if isinstance(frame.get("memory"), str) and frame["memory"].strip():
            sections.append(frame["memory"].strip())
        context = [{"role": "system", "content": "\n\n".join(sections)}]
        for item in frame["messages"][:48]:
            if isinstance(item, dict) and item.get("role") in ("user", "assistant", "tool"):
                context.append(item)
        tools = [t for t in frame["tools"][:32] if isinstance(t, dict)]

        execution = ProviderExecution(provider, ChatRequest(config, key, context, tools=tools or None))
        if cancelled.is_set():
            execution.stop()

        seq = 0
        total = 0

        def emit(text: str) -> None:
            nonlocal seq, total
            total += len(text.encode("utf-8"))
            if total > ANSWER_LIMIT or seq >= 16000:
                raise ProviderRequestError("回答超出长度限制。", "response_limit")
            for start in range(0, len(text), 512):
                reply("chunk", id=request_id, seq=seq, text=text[start:start + 512])
                seq += 1

        result = execution.run(emit)
        if result is None:
            reply("failed", id=request_id, code="internal_error")
            return
        if result.status == "completed":
            calls = [
                {"id": tc.id, "name": tc.name, "arguments": tc.arguments}
                for tc in getattr(result, "tool_calls", ())
            ]
            reply("agent_result", id=request_id, data={"text": result.answer, "tool_calls": calls})
        else:
            error = {"code": result.code} if result.code else {}
            reply(result.status, id=request_id, **error)

    def _handle_web_fetch(self, reply: Callable, request_id: int, url: str) -> None:
        try:
            data = fetch_public_webpage(url, allow_loopback_origin=self._web_fetch_origin_override())
        except WebFetchError as exc:
            reply("rejected", id=request_id, code=exc.code)
        else:
            reply("web_fetched", id=request_id, data=data)

    def _handle_table_inspect(self, reply: Callable, request_id: int, path: str | None, csv_text: str | None) -> None:
        try:
            data = inspect_spreadsheet(path=path, csv_text=csv_text)
        except (ValueError, OSError):
            reply("rejected", id=request_id, code="bad_input")
        else:
            reply("table_inspected", id=request_id, data=data)

    def _handle_citation_format(self, reply: Callable, request_id: int, raw_text: str, style: str) -> None:
        try:
            data = format_citation(raw_text, style)
        except ValueError:
            reply("rejected", id=request_id, code="bad_input")
        else:
            reply("citation_formatted", id=request_id, data=data)

    def _preview_attachment(self, reply: Callable, request_id: int, path: str) -> None:
        result = parse_selected_attachment(path)
        if result.attachment is None:
            reply("attachment_preview", id=request_id, data={
                "state": result.code, "reason": result.error_code or result.code
            })
            return
        item = result.attachment
        prompt = compose_attachment_prompt("", [item])
        info = prompt.items[0]
        # Render a bounded plain-text excerpt. The full payload never leaves the worker.
        cost = None
        pricing_date = None
        try:
            config, _ = self._configuration()
            value = None if config.compatible_origin else estimate_input_cost(info.token_estimate, config.model)
            if value is not None:
                cost = value.cost_cny
                pricing_date = load_pricing().get("read_date")
        except (OSError, ValueError, RuntimeError):
            pass
        reply("attachment_preview", id=request_id, data={
            "state": "ok", "signature": signature(item), "kind": item.kind,
            "size_bytes": item.size_bytes, "estimated_tokens": info.token_estimate,
            "truncated": info.truncated, "preview": item.text[:1000] or item.descriptor[:300],
            "estimated_cny": cost, "pricing_date": pricing_date,
        })

    def _start(self, source: BinaryIO, reply: Callable, frame: dict) -> None:
        identity = {"id": frame["id"], "session": frame["session"]}
        reply("accepted", **identity)
        # Read the entire bounded Rust-generated PNG before starting the control reader.
        # Never parse an arbitrary path or fetch a URL from a client frame.
        picture = None
        if "pictureBytes" in frame:
            try:
                picture = _read_exact(source, frame["pictureBytes"])
            except (BadFrame, EOFError, OSError):
                reply("failed", **identity, code="bad_input")
                return
            width, height = struct.unpack(">II", picture[16:24])
            if (not picture.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
                    or not picture.endswith(b"\x00\x00\x00\x00IEND\xaeB\x60\x82")
                    or not 0 < width * height <= 3840 * 2160 or max(width, height) > 8192):
                reply("failed", **identity, code="bad_input")
                return
        try:
            config, custom_prompt = self._configuration()
            provider = create_chat_provider(config.access_method)
            key = self._credential(config)
        except (CredentialError, UnsupportedPlatformError):
            reply("failed", **identity, code="credential_error")
            return
        except ProviderUnavailableError:
            reply("failed", **identity, code="provider_unavailable")
            return
        except (ValueError, OSError, RuntimeError):
            reply("failed", **identity, code="config_error")
            return
        if not key:
            reply("failed", **identity, code="credential_missing")
            return

        api_provider = "compatible" if config.compatible_origin else getattr(config, "api_provider", "deepseek")
        if picture and (config.compatible_origin or not provider.capabilities.images or not provider_supports_vision(api_provider, config.model)):
            reply("failed", **identity, code="unsupported_model")
            return
        invalid_control = Event()
        cancelled = Event()
        execution = None

        def watch_control() -> None:
            try:
                control = read_frame(source)
                if not (type(control.get("v")) is int and control["v"] == VERSION
                        and _fields(control, {"session"})
                        and control.get("kind") in ("cancel", "shutdown")
                        and _id(control["id"]) and _id(control["session"])
                        and control["id"] == identity["id"] and control["session"] == identity["session"]):
                    invalid_control.set()
            except BadFrame:
                invalid_control.set()
            except (EOFError, OSError):
                pass
            cancelled.set()
            if execution is not None:
                execution.stop()

        Thread(target=watch_control, daemon=True).start()
        question = frame["text"]
        attachments = []
        for item in frame.get("attachments", []):
            parsed = parse_selected_attachment(item["path"], cancel=cancelled)
            if invalid_control.is_set():
                reply("failed", **identity, code="bad_input")
                return
            if cancelled.is_set():
                reply("cancelled", **identity)
                return
            if parsed.attachment is None or signature(parsed.attachment) != item["signature"]:
                reply("failed", **identity, code="attachment_changed")
                return
            attachments.append(parsed.attachment)
        if attachments:
            prompt = compose_attachment_prompt(question, attachments)
            if not prompt.success:
                reply("failed", **identity, code="attachment_invalid")
                return
            question = prompt.api_text
        system_prompt = custom_prompt if custom_prompt is not None else CHAT_SYSTEM_PROMPT
        context = [{"role": "system", "content": system_prompt},
                   *frame["history"], {"role": "user", "content": question}]
        if picture:
            url = "data:image/png;base64," + base64.b64encode(picture).decode("ascii")
            context[-1]["content"] = [{"type": "text", "text": question},
                                      {"type": "image_url", "image_url": {"url": url}}]
        context = apply_persona(context, config.persona, "chat")
        extra_sections: list[str] = []
        project_instruction = frame.get("projectInstruction")
        if isinstance(project_instruction, str) and project_instruction.strip():
            extra_sections.append(f"[项目专属指令]\n{project_instruction.strip()}")
        memory_block = frame.get("memory")
        if isinstance(memory_block, str) and memory_block.strip():
            extra_sections.append(memory_block.strip())
        plugin_context = frame.get("pluginContext")
        if isinstance(plugin_context, str) and plugin_context.strip():
            extra_sections.append(f"[插件上下文]\n{plugin_context.strip()}")
        if extra_sections:
            joined = "\n\n".join(extra_sections)
            context = [{**context[0], "content": f"{context[0]['content']}\n\n{joined}"}, *context[1:]]
        execution = ProviderExecution(provider, ChatRequest(config, key, context))
        if cancelled.is_set():
            execution.stop()

        sequence = 0
        total = 0

        def emit(text: str) -> None:
            nonlocal sequence, total
            total += len(text.encode("utf-8"))
            if total > ANSWER_LIMIT or sequence >= 16000:
                raise ProviderRequestError("回答超出长度限制。", "response_limit")
            for start in range(0, len(text), 512):
                reply("chunk", **identity, seq=sequence, text=text[start:start + 512])
                sequence += 1

        result = execution.run(emit)
        if invalid_control.is_set():
            reply("failed", **identity, code="bad_input")
        elif result is not None:
            if result.status == "completed" and not result.answer.strip():
                reply("failed", **identity, code="invalid_response")
                return
            error = {"code": result.code} if result.code else {}
            reply(result.status, **identity, **error)


def run_stdio(service: AIService) -> int:
    # The control reader uses unbuffered reads so it holds no interpreter
    # BufferedReader lock when the one-shot worker exits after its terminal.
    try:
        return service.serve(sys.stdin.buffer.raw, sys.stdout.buffer)
    except (BrokenPipeError, OSError):
        return 2


def main() -> int:
    legacy = get_config_path()
    settings = ModernAISettingsStore(legacy.with_name(SETTINGS_FILE_NAME), legacy)
    return run_stdio(AIService(AppConfig, load_api_key, get_api_key_path().is_file, save_api_key,
                               settings=settings, delete_key=delete_api_key))
