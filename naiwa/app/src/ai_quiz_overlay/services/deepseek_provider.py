"""DeepSeek API implementation of the shared ChatProvider contract."""

from __future__ import annotations

import json
import socket
import ssl
from threading import Event, Lock
from typing import Iterator

import httpx

from ..logging_config import log_event
from .chat_provider import (
    ChatRequest,
    ProviderCancelledError,
    ProviderCapabilities,
    ProviderRequestError,
    ToolCall,
)
from .deepseek_errors import http_error_message, redact_sensitive
from .compatible_api import pinned_request
from .vision_support import image_model_error

MAX_EVENT_BYTES = 128 * 1024
MAX_STREAM_BYTES = 16 * 1024 * 1024
HTTP_CODES = {
    400: "invalid_request", 401: "api_key_invalid", 402: "insufficient_balance",
    403: "permission_denied", 404: "unsupported_model", 408: "read_timeout",
    422: "invalid_request", 429: "rate_limited", 504: "read_timeout",
}


def sse_data(response: httpx.Response) -> Iterator[bytes]:
    pending = bytearray()
    event: list[bytes] = []
    event_size = total = 0
    for block in response.iter_bytes():
        total += len(block)
        if total > MAX_STREAM_BYTES:
            raise ValueError("stream size")
        pending.extend(block)
        while (end := pending.find(b"\n")) >= 0:
            line = bytes(pending[:end]).removesuffix(b"\r")
            del pending[:end + 1]
            event_size += end + 1
            if event_size > MAX_EVENT_BYTES:
                raise ValueError("event size")
            line.decode("utf-8")
            if not line:
                if event:
                    yield b"\n".join(event)
                event.clear()
                event_size = 0
            elif line.startswith(b"data:"):
                event.append(line[5:].removeprefix(b" "))
        if len(pending) + event_size > MAX_EVENT_BYTES:
            raise ValueError("event size")


def connection_code(error: BaseException) -> str:
    pending: list[BaseException] = [error]
    seen: set[int] = set()
    while pending and len(seen) < 16:
        current = pending.pop()
        identity = id(current)
        if identity in seen:
            continue
        seen.add(identity)
        if isinstance(current, socket.gaierror):
            return "dns_error"
        if isinstance(current, ssl.SSLError):
            return "tls_error"
        # httpcore may retain the original transport exception as an
        # argument after a re-raise suppresses the causal traceback.
        related = (current.__cause__, current.__context__, *current.args)
        pending.extend(item for item in related if isinstance(item, BaseException))
    return "connect_error"


def error_body(response: httpx.Response) -> bytes:
    data = bytearray()
    for block in response.iter_bytes():
        data.extend(block[:4096 - len(data)])
        if len(data) >= 4096:
            break
    return bytes(data)


class DeepSeekStream:
    def __init__(self, request: ChatRequest) -> None:
        self._request = request
        self._stop_event = Event()
        self._state_lock = Lock()
        self._client: httpx.Client | None = None
        self._response: httpx.Response | None = None
        self.tool_calls: list[ToolCall] = []

    def __iter__(self) -> Iterator[str]:
        config = self._request.config
        api_key = self._request.credential
        client: httpx.Client | None = None
        try:
            if self._stop_event.is_set():
                raise ProviderCancelledError()

            timeout = httpx.Timeout(
                float(config.timeout_seconds),
                connect=min(10.0, float(config.timeout_seconds)),
            )
            client = httpx.Client(timeout=timeout, trust_env=False, follow_redirects=False)
            with self._state_lock:
                self._client = client
            if self._stop_event.is_set():
                client.close()
                raise ProviderCancelledError()

            payload = {
                "model": config.model,
                "messages": self._request.messages,
                "stream": True,
            }
            endpoint = f"{config.base_url.rstrip('/')}/chat/completions"
            extra, headers = {}, {}
            if config.compatible_origin:
                try:
                    endpoint, host = pinned_request(config.compatible_origin)
                except (ValueError, OSError) as exc:
                    raise ProviderRequestError("无法验证服务地址。", "connect_error") from exc
                headers["Host"] = host
                extra["extensions"] = {"sni_hostname": host}
                if self._stop_event.is_set():
                    raise ProviderCancelledError()
            else:
                payload["thinking"] = {"type": "enabled" if config.thinking else "disabled"}
            if self._request.max_tokens is not None:
                payload["max_tokens"] = self._request.max_tokens
            if self._request.tools:
                payload["tools"] = self._request.tools
            with client.stream(
                "POST",
                endpoint,
                headers={
                    **headers,
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                    "Accept": "text/event-stream",
                },
                json=payload, **extra,
            ) as response:
                with self._state_lock:
                    self._response = response

                if self._stop_event.is_set():
                    raise ProviderCancelledError()
                status = response.status_code
                if not 200 <= status < 300:
                    code = HTTP_CODES.get(status, "server_error" if status >= 500 else "provider_error")
                    log_event("api_http_error", status_code=status, error_type="http")
                    if config.compatible_origin:
                        raise ProviderRequestError("兼容服务拒绝了请求。", code)
                    raise ProviderRequestError(http_error_message(status, error_body(response), api_key), code)
                try:
                    pending_calls: dict[int, dict[str, str]] = {}
                    for payload in sse_data(response):
                        if self._stop_event.is_set():
                            raise ProviderCancelledError()
                        if payload.strip() == b"[DONE]":
                            for idx in sorted(pending_calls):
                                slot = pending_calls[idx]
                                if slot["name"]:
                                    try:
                                        parsed_args = json.loads(slot["arguments"]) if slot["arguments"].strip() else {}
                                        if not isinstance(parsed_args, dict):
                                            parsed_args = {"value": parsed_args}
                                    except ValueError:
                                        parsed_args = {}
                                    self.tool_calls.append(
                                        ToolCall(id=slot["id"] or f"call_{idx}", name=slot["name"], arguments=parsed_args)
                                    )
                            return
                        if not payload.strip():
                            continue
                        event = json.loads(payload)
                        if not isinstance(event, dict) or "error" in event:
                            raise ValueError("invalid event")
                        choices = event["choices"]
                        if not isinstance(choices, list):
                            raise ValueError("invalid choices")
                        if not choices and isinstance(event.get("usage"), dict):
                            continue
                        delta = choices[0]["delta"]
                        content = delta.get("content")
                        if content is not None and not isinstance(content, str):
                            raise ValueError("invalid content")
                        if content:
                            yield content
                        tool_deltas = delta.get("tool_calls")
                        if isinstance(tool_deltas, list):
                            for item in tool_deltas:
                                if not isinstance(item, dict):
                                    continue
                                idx = int(item.get("index", 0))
                                slot = pending_calls.setdefault(idx, {"id": "", "name": "", "arguments": ""})
                                if isinstance(item.get("id"), str) and item["id"]:
                                    slot["id"] = item["id"]
                                fn = item.get("function")
                                if isinstance(fn, dict):
                                    if isinstance(fn.get("name"), str) and fn["name"]:
                                        slot["name"] += fn["name"]
                                    if isinstance(fn.get("arguments"), str):
                                        slot["arguments"] += fn["arguments"]
                    if self._stop_event.is_set():
                        raise ProviderCancelledError()
                    raise ValueError("missing end marker")
                except (ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
                    log_event("api_stream_parse_error", error_type="stream_parse")
                    raise ProviderRequestError("DeepSeek 返回了无法解析的流式数据。", "invalid_response") from exc

            if self._stop_event.is_set():
                raise ProviderCancelledError()
        except httpx.TimeoutException as exc:
            log_event("api_request_timeout", error_type="timeout")
            if self._stop_event.is_set():
                raise ProviderCancelledError() from exc
            raise ProviderRequestError(
                f"请求超时，超过 {config.timeout_seconds} 秒未完成。"
                "请检查网络或调大超时时间。",
                "connect_timeout" if isinstance(exc, httpx.ConnectTimeout) else "read_timeout",
            ) from exc
        except httpx.ConnectError as exc:
            log_event("api_connect_error", error_type="connect")
            if self._stop_event.is_set():
                raise ProviderCancelledError() from exc
            raise ProviderRequestError(
                "无法连接 DeepSeek 服务。请检查网络连接和 base_url。",
                connection_code(exc),
            ) from exc
        except httpx.RequestError as exc:
            log_event(
                "api_request_error",
                error_type=type(exc).__name__,
            )
            if self._stop_event.is_set():
                raise ProviderCancelledError() from exc
            detail = redact_sensitive(str(exc)[:1000], api_key)[:300]
            raise ProviderRequestError(
                f"无法连接 DeepSeek：{detail or '请检查网络和 base_url。'}",
                "invalid_response" if isinstance(exc, httpx.RemoteProtocolError) else "network_error",
            ) from exc
        except (OSError, RuntimeError) as exc:
            if self._stop_event.is_set():
                raise ProviderCancelledError() from exc
            raise
        finally:
            if client is not None:
                client.close()
            self._request = ChatRequest(
                self._request.config,
                "",
                self._request.messages,
            )
            with self._state_lock:
                self._response = None
                self._client = None

    def close(self) -> None:
        self._stop_event.set()
        with self._state_lock:
            response = self._response
            client = self._client
        if response is not None:
            try:
                response.close()
            except Exception:
                pass
        if client is not None:
            try:
                client.close()
            except Exception:
                pass


class DeepSeekApiProvider:
    provider_id = "api"
    display_name = "API 接入"
    capabilities = ProviderCapabilities(
        streaming=True,
        images=True,
    )

    def image_support_error(self, model: str) -> str | None:
        return image_model_error(model)

    def open_stream(self, request: ChatRequest):
        from .providers import open_api_stream
        return open_api_stream(request)
