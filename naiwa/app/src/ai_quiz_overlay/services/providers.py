"""Multi-provider registry and native streaming adapters (DeepSeek / OpenAI / Anthropic / Google / Compatible)."""

from __future__ import annotations

import json
from threading import Event, Lock
from typing import Iterator, Literal

import httpx

from ..logging_config import log_event
from .chat_provider import (
    ChatRequest,
    ProviderCancelledError,
    ProviderRequestError,
    ToolCall,
)
from . import deepseek_provider
from .deepseek_errors import http_error_message, redact_sensitive
from .deepseek_provider import DeepSeekStream, HTTP_CODES, connection_code, error_body, sse_data
from .network_policy import OFFICIAL_API_ORIGIN

ProviderId = Literal["deepseek", "openai", "anthropic", "google", "compatible"]

PROVIDER_IDS: tuple[ProviderId, ...] = (
    "deepseek",
    "openai",
    "anthropic",
    "google",
    "compatible",
)

OFFICIAL_PROVIDER_ORIGINS: dict[str, str] = {
    "deepseek": OFFICIAL_API_ORIGIN,
    "openai": "https://api.openai.com",
    "anthropic": "https://api.anthropic.com",
    "google": "https://generativelanguage.googleapis.com",
}

OFFICIAL_PROVIDER_MODELS: dict[str, tuple[str, ...]] = {
    "deepseek": ("deepseek-flash", "deepseek-v4-pro"),
    "openai": ("gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-luna"),
    "anthropic": (
        "claude-fable-5-2",
        "claude-opus-5-6",
        "claude-sonnet-5-6",
        "claude-haiku-5-5",
    ),
    "google": ("gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen"),
}

DEFAULT_MODEL_BY_PROVIDER: dict[str, str] = {
    provider: models[0] for provider, models in OFFICIAL_PROVIDER_MODELS.items()
}

ANTHROPIC_VERSION = "2023-06-01"
ANTHROPIC_THINKING_BUDGETS = {"low": 2048, "medium": 6144, "high": 12288}
ANTHROPIC_MAX_TOKENS = {"off": 8192, "low": 8192, "medium": 12288, "high": 20480}


def provider_supports_vision(provider: str, model: str) -> bool:
    normalized = model.strip().lower()
    if provider == "deepseek":
        return normalized == "deepseek-flash"
    if provider in ("openai", "anthropic", "google"):
        return True
    return False


def provider_supports_thinking(provider: str, model: str) -> bool:
    if provider == "deepseek":
        return model in ("deepseek-flash", "deepseek-v4-pro")
    if provider in ("openai", "anthropic", "google"):
        return True
    return False


def _parse_data_image_url(url: str) -> tuple[str, str] | None:
    if not isinstance(url, str) or not url.startswith("data:") or ";base64," not in url:
        return None
    header, b64 = url.split(";base64,", 1)
    media_type = header[5:] or "image/png"
    if media_type not in ("image/png", "image/jpeg", "image/webp", "image/gif"):
        return None
    return media_type, b64


def _split_system_messages(messages: list[dict[str, object]]) -> tuple[str, list[dict[str, object]]]:
    systems: list[str] = []
    rest: list[dict[str, object]] = []
    for msg in messages:
        if msg.get("role") == "system":
            content = msg.get("content")
            if isinstance(content, str) and content.strip():
                systems.append(content)
        else:
            rest.append(msg)
    return "\n\n".join(systems), rest


def _safe_json_args(raw: str) -> dict[str, object]:
    if not raw.strip():
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {"value": parsed}
    except ValueError:
        return {}


class _BaseHttpStream:
    """Shared lifecycle, cancellation, and error mapping for HTTPS SSE adapters."""

    provider_label = "AI"

    def __init__(self, request: ChatRequest) -> None:
        self._request = request
        self._stop_event = Event()
        self._state_lock = Lock()
        self._client: httpx.Client | None = None
        self._response: httpx.Response | None = None
        self.tool_calls: list[ToolCall] = []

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

    def _build_request(self) -> tuple[str, dict[str, str], dict[str, object]]:
        raise NotImplementedError

    def _parse_stream(self, response: httpx.Response) -> Iterator[str]:
        raise NotImplementedError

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
            client = deepseek_provider.httpx.Client(
                timeout=timeout, trust_env=False, follow_redirects=False
            )
            with self._state_lock:
                self._client = client
            if self._stop_event.is_set():
                client.close()
                raise ProviderCancelledError()

            endpoint, headers, payload = self._build_request()
            with client.stream("POST", endpoint, headers=headers, json=payload) as response:
                with self._state_lock:
                    self._response = response
                if self._stop_event.is_set():
                    raise ProviderCancelledError()
                status = response.status_code
                if not 200 <= status < 300:
                    code = HTTP_CODES.get(
                        status, "server_error" if status >= 500 else "provider_error"
                    )
                    log_event("api_http_error", status_code=status, error_type="http")
                    raise ProviderRequestError(
                        http_error_message(status, error_body(response), api_key), code
                    )
                try:
                    yield from self._parse_stream(response)
                except ProviderCancelledError:
                    raise
                except (ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
                    log_event("api_stream_parse_error", error_type="stream_parse")
                    raise ProviderRequestError(
                        f"{self.provider_label} 返回了无法解析的流式数据。", "invalid_response"
                    ) from exc
            if self._stop_event.is_set():
                raise ProviderCancelledError()
        except httpx.TimeoutException as exc:
            log_event("api_request_timeout", error_type="timeout")
            if self._stop_event.is_set():
                raise ProviderCancelledError() from exc
            raise ProviderRequestError(
                f"请求超时，超过 {config.timeout_seconds} 秒未完成。请检查网络或调大超时时间。",
                "connect_timeout" if isinstance(exc, httpx.ConnectTimeout) else "read_timeout",
            ) from exc
        except httpx.ConnectError as exc:
            log_event("api_connect_error", error_type="connect")
            if self._stop_event.is_set():
                raise ProviderCancelledError() from exc
            raise ProviderRequestError(
                f"无法连接 {self.provider_label} 服务。请检查网络连接。",
                connection_code(exc),
            ) from exc
        except httpx.RequestError as exc:
            log_event("api_request_error", error_type=type(exc).__name__)
            if self._stop_event.is_set():
                raise ProviderCancelledError() from exc
            detail = redact_sensitive(str(exc)[:1000], api_key)[:300]
            raise ProviderRequestError(
                f"无法连接 {self.provider_label}：{detail or '请检查网络。'}",
                "invalid_response" if isinstance(exc, httpx.RemoteProtocolError) else "network_error",
            ) from exc
        except (OSError, RuntimeError) as exc:
            if self._stop_event.is_set():
                raise ProviderCancelledError() from exc
            raise
        finally:
            if client is not None:
                client.close()
            self._request = ChatRequest(self._request.config, "", self._request.messages)
            with self._state_lock:
                self._response = None
                self._client = None


class OpenAIStream(_BaseHttpStream):
    """Native OpenAI Chat Completions SSE adapter with reasoning_effort & tools."""

    provider_label = "OpenAI"

    def _build_request(self) -> tuple[str, dict[str, str], dict[str, object]]:
        config = self._request.config
        base = config.base_url.rstrip("/")
        endpoint = f"{base}/chat/completions" if base.endswith("/v1") else f"{base}/v1/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._request.credential}",
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }
        payload: dict[str, object] = {
            "model": config.model,
            "messages": self._request.messages,
            "stream": True,
        }
        effort = getattr(config, "thinking_effort", "off")
        if self._request.max_tokens is not None:
            payload["max_completion_tokens"] = self._request.max_tokens
        elif effort in ("low", "medium", "high"):
            payload["reasoning_effort"] = effort
        if self._request.tools:
            payload["tools"] = self._request.tools
        return endpoint, headers, payload

    def _parse_stream(self, response: httpx.Response) -> Iterator[str]:
        pending_calls: dict[int, dict[str, str]] = {}
        for raw in sse_data(response):
            if self._stop_event.is_set():
                raise ProviderCancelledError()
            if raw.strip() == b"[DONE]":
                self._finalize_tool_calls(pending_calls)
                return
            if not raw.strip():
                continue
            event = json.loads(raw)
            if not isinstance(event, dict) or "error" in event:
                raise ValueError("invalid event")
            choices = event.get("choices")
            if not isinstance(choices, list):
                raise ValueError("invalid choices")
            if not choices:
                continue
            delta = choices[0].get("delta")
            if not isinstance(delta, dict):
                raise ValueError("invalid delta")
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

    def _finalize_tool_calls(self, pending: dict[int, dict[str, str]]) -> None:
        for idx in sorted(pending):
            slot = pending[idx]
            if slot["name"]:
                self.tool_calls.append(
                    ToolCall(
                        id=slot["id"] or f"call_{idx}",
                        name=slot["name"],
                        arguments=_safe_json_args(slot["arguments"]),
                    )
                )


class AnthropicStream(_BaseHttpStream):
    """Native Anthropic Messages SSE adapter with adaptive/budget thinking, vision, and tool_use."""

    provider_label = "Anthropic"

    def _convert_messages(self, messages: list[dict[str, object]]) -> list[dict[str, object]]:
        converted: list[dict[str, object]] = []
        for msg in messages:
            role = msg.get("role")
            content = msg.get("content")
            if role == "tool":
                converted.append({
                    "role": "user",
                    "content": [{
                        "type": "tool_result",
                        "tool_use_id": str(msg.get("tool_call_id", "")),
                        "content": str(content or ""),
                    }],
                })
                continue
            if role == "assistant" and isinstance(msg.get("tool_calls"), list):
                blocks: list[dict[str, object]] = []
                if isinstance(content, str) and content:
                    blocks.append({"type": "text", "text": content})
                for call in msg["tool_calls"]:
                    if not isinstance(call, dict):
                        continue
                    fn = call.get("function") if isinstance(call.get("function"), dict) else {}
                    args_raw = fn.get("arguments", "{}")
                    args = args_raw if isinstance(args_raw, dict) else _safe_json_args(str(args_raw))
                    blocks.append({
                        "type": "tool_use",
                        "id": str(call.get("id", "")),
                        "name": str(fn.get("name", "")),
                        "input": args,
                    })
                converted.append({"role": "assistant", "content": blocks})
                continue
            if isinstance(content, list):
                blocks = []
                for part in content:
                    if not isinstance(part, dict):
                        continue
                    if part.get("type") == "text":
                        blocks.append({"type": "text", "text": str(part.get("text", ""))})
                    elif part.get("type") == "image_url":
                        img = part.get("image_url")
                        url = img.get("url") if isinstance(img, dict) else None
                        parsed = _parse_data_image_url(url) if isinstance(url, str) else None
                        if parsed:
                            media_type, b64 = parsed
                            blocks.append({
                                "type": "image",
                                "source": {"type": "base64", "media_type": media_type, "data": b64},
                            })
                converted.append({"role": "assistant" if role == "assistant" else "user", "content": blocks})
            else:
                converted.append({
                    "role": "assistant" if role == "assistant" else "user",
                    "content": str(content or ""),
                })
        return converted

    def _build_request(self) -> tuple[str, dict[str, str], dict[str, object]]:
        config = self._request.config
        base = config.base_url.rstrip("/")
        endpoint = f"{base}/messages" if base.endswith("/v1") else f"{base}/v1/messages"
        headers = {
            "x-api-key": self._request.credential,
            "anthropic-version": ANTHROPIC_VERSION,
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }
        system_text, rest = _split_system_messages(self._request.messages)
        effort = getattr(config, "thinking_effort", "off")
        is_probe = self._request.max_tokens is not None
        max_tokens = (
            self._request.max_tokens
            if self._request.max_tokens is not None
            else ANTHROPIC_MAX_TOKENS.get(effort, 8192)
        )
        payload: dict[str, object] = {
            "model": config.model,
            "max_tokens": max_tokens,
            "messages": self._convert_messages(rest),
            "stream": True,
        }
        if system_text:
            payload["system"] = system_text
        if not is_probe and effort in ANTHROPIC_THINKING_BUDGETS:
            payload["thinking"] = {
                "type": "enabled",
                "budget_tokens": ANTHROPIC_THINKING_BUDGETS[effort],
            }
        if self._request.tools:
            anthropic_tools = []
            for item in self._request.tools:
                fn = item.get("function") if isinstance(item, dict) else None
                if isinstance(fn, dict):
                    anthropic_tools.append({
                        "name": fn["name"],
                        "description": fn.get("description", ""),
                        "input_schema": fn.get("parameters", {"type": "object", "properties": {}}),
                    })
            if anthropic_tools:
                payload["tools"] = anthropic_tools
        return endpoint, headers, payload

    def _parse_stream(self, response: httpx.Response) -> Iterator[str]:
        active_tools: dict[int, dict[str, str]] = {}
        saw_event = False
        for raw in sse_data(response):
            if self._stop_event.is_set():
                raise ProviderCancelledError()
            if not raw.strip():
                continue
            event = json.loads(raw)
            if not isinstance(event, dict):
                raise ValueError("invalid event")
            etype = event.get("type")
            if etype == "error" or "error" in event:
                raise ValueError("anthropic error event")
            saw_event = True
            if etype == "content_block_start":
                idx = int(event.get("index", 0))
                block = event.get("content_block")
                if isinstance(block, dict) and block.get("type") == "tool_use":
                    active_tools[idx] = {
                        "id": str(block.get("id", f"toolu_{idx}")),
                        "name": str(block.get("name", "")),
                        "arguments": "",
                    }
            elif etype == "content_block_delta":
                idx = int(event.get("index", 0))
                delta = event.get("delta")
                if not isinstance(delta, dict):
                    continue
                dtype = delta.get("type")
                if dtype == "text_delta":
                    text = delta.get("text")
                    if isinstance(text, str) and text:
                        yield text
                elif dtype == "input_json_delta" and idx in active_tools:
                    partial = delta.get("partial_json")
                    if isinstance(partial, str):
                        active_tools[idx]["arguments"] += partial
            elif etype == "message_stop":
                for idx in sorted(active_tools):
                    slot = active_tools[idx]
                    if slot["name"]:
                        self.tool_calls.append(
                            ToolCall(
                                id=slot["id"],
                                name=slot["name"],
                                arguments=_safe_json_args(slot["arguments"]),
                            )
                        )
                return
        if self._stop_event.is_set():
            raise ProviderCancelledError()
        if not saw_event:
            raise ValueError("empty anthropic stream")
        for idx in sorted(active_tools):
            slot = active_tools[idx]
            if slot["name"]:
                self.tool_calls.append(
                    ToolCall(
                        id=slot["id"],
                        name=slot["name"],
                        arguments=_safe_json_args(slot["arguments"]),
                    )
                )


class GeminiStream(_BaseHttpStream):
    """Native Google Gemini streamGenerateContent?alt=sse adapter (API key in x-goog-api-key header only)."""

    provider_label = "Google Gemini"

    def _convert_contents(self, messages: list[dict[str, object]]) -> list[dict[str, object]]:
        contents: list[dict[str, object]] = []
        for msg in messages:
            role = msg.get("role")
            content = msg.get("content")
            if role == "tool":
                contents.append({
                    "role": "user",
                    "parts": [{
                        "functionResponse": {
                            "name": str(msg.get("name", "tool")),
                            "response": {"result": str(content or "")},
                        }
                    }],
                })
                continue
            if role == "assistant" and isinstance(msg.get("tool_calls"), list):
                parts: list[dict[str, object]] = []
                if isinstance(content, str) and content:
                    parts.append({"text": content})
                for call in msg["tool_calls"]:
                    if not isinstance(call, dict):
                        continue
                    fn = call.get("function") if isinstance(call.get("function"), dict) else {}
                    args_raw = fn.get("arguments", "{}")
                    args = args_raw if isinstance(args_raw, dict) else _safe_json_args(str(args_raw))
                    parts.append({"functionCall": {"name": str(fn.get("name", "")), "args": args}})
                contents.append({"role": "model", "parts": parts})
                continue
            gemini_role = "model" if role == "assistant" else "user"
            if isinstance(content, list):
                parts = []
                for part in content:
                    if not isinstance(part, dict):
                        continue
                    if part.get("type") == "text":
                        parts.append({"text": str(part.get("text", ""))})
                    elif part.get("type") == "image_url":
                        img = part.get("image_url")
                        url = img.get("url") if isinstance(img, dict) else None
                        parsed = _parse_data_image_url(url) if isinstance(url, str) else None
                        if parsed:
                            media_type, b64 = parsed
                            parts.append({"inlineData": {"mimeType": media_type, "data": b64}})
                contents.append({"role": gemini_role, "parts": parts})
            else:
                contents.append({"role": gemini_role, "parts": [{"text": str(content or "")}]})
        return contents

    def _build_request(self) -> tuple[str, dict[str, str], dict[str, object]]:
        config = self._request.config
        base = config.base_url.rstrip("/")
        endpoint = f"{base}/v1beta/models/{config.model}:streamGenerateContent?alt=sse"
        # NEVER place API key in URL query; always pass via x-goog-api-key header.
        headers = {
            "x-goog-api-key": self._request.credential,
            "Content-Type": "application/json",
            "Accept": "text/event-stream",
        }
        system_text, rest = _split_system_messages(self._request.messages)
        payload: dict[str, object] = {"contents": self._convert_contents(rest)}
        if system_text:
            payload["systemInstruction"] = {"parts": [{"text": system_text}]}
        gen_config: dict[str, object] = {}
        effort = getattr(config, "thinking_effort", "off")
        if self._request.max_tokens is not None:
            gen_config["maxOutputTokens"] = self._request.max_tokens
        else:
            if effort in ("low", "medium", "high"):
                gen_config["thinkingConfig"] = {"thinkingLevel": effort.upper()}
            else:
                gen_config["thinkingConfig"] = {"thinkingBudget": 0}
        if gen_config:
            payload["generationConfig"] = gen_config
        if self._request.tools:
            decls = []
            for item in self._request.tools:
                fn = item.get("function") if isinstance(item, dict) else None
                if isinstance(fn, dict):
                    decls.append({
                        "name": fn["name"],
                        "description": fn.get("description", ""),
                        "parameters": fn.get("parameters", {"type": "object", "properties": {}}),
                    })
            if decls:
                payload["tools"] = [{"functionDeclarations": decls}]
        return endpoint, headers, payload

    def _parse_stream(self, response: httpx.Response) -> Iterator[str]:
        saw_candidate = False
        call_index = 0
        for raw in sse_data(response):
            if self._stop_event.is_set():
                raise ProviderCancelledError()
            if not raw.strip() or raw.strip() == b"[DONE]":
                continue
            event = json.loads(raw)
            if not isinstance(event, dict) or "error" in event:
                raise ValueError("invalid gemini event")
            candidates = event.get("candidates")
            if not isinstance(candidates, list) or not candidates:
                continue
            saw_candidate = True
            content = candidates[0].get("content")
            if not isinstance(content, dict):
                continue
            parts = content.get("parts")
            if not isinstance(parts, list):
                continue
            for part in parts:
                if not isinstance(part, dict):
                    continue
                if part.get("thought") is True:
                    continue
                text = part.get("text")
                if isinstance(text, str) and text:
                    yield text
                fn_call = part.get("functionCall")
                if isinstance(fn_call, dict) and isinstance(fn_call.get("name"), str):
                    args = fn_call.get("args")
                    self.tool_calls.append(
                        ToolCall(
                            id=f"gemini_call_{call_index}",
                            name=fn_call["name"],
                            arguments=args if isinstance(args, dict) else {},
                        )
                    )
                    call_index += 1
        if self._stop_event.is_set():
            raise ProviderCancelledError()
        if not saw_candidate:
            raise ValueError("empty gemini stream")


def open_api_stream(request: ChatRequest):
    provider = getattr(request.config, "api_provider", "deepseek")
    if request.config.compatible_origin or provider == "compatible":
        return DeepSeekStream(request)
    if provider == "openai":
        return OpenAIStream(request)
    if provider == "anthropic":
        return AnthropicStream(request)
    if provider == "google":
        return GeminiStream(request)
    return DeepSeekStream(request)
