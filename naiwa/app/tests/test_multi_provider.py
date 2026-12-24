"""Multi-provider wire protocol, thinking effort, vision, tools, and DPAPI isolation tests."""

from contextlib import contextmanager
from dataclasses import replace
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import httpx

from ai_quiz_overlay.config import AppConfig
from ai_quiz_overlay.credentials import CredentialError
from ai_quiz_overlay.services.ai_service import AIService
from ai_quiz_overlay.services.chat_provider import ChatRequest, ProviderRequestError
from ai_quiz_overlay.services.compatible_api import ProviderCredential
from ai_quiz_overlay.services.modern_ai_settings import ModernAISettings, ModernAISettingsStore
from ai_quiz_overlay.services.providers import (
    AnthropicStream,
    GeminiStream,
    OFFICIAL_PROVIDER_ORIGINS,
    OpenAIStream,
    open_api_stream,
)
from test_ai_service import pack, receive

SAMPLE_TOOLS = [{
    "type": "function",
    "function": {
        "name": "list_dir",
        "description": "List files in an authorized folder",
        "parameters": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]},
    },
}]
TINY_PNG_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII="


class MultiProviderTests(unittest.TestCase):
    @contextmanager
    def mock_http(self, handler):
        real_client = httpx.Client

        def factory(**kwargs):
            self.assertFalse(kwargs["trust_env"])
            self.assertFalse(kwargs["follow_redirects"])
            return real_client(**kwargs, transport=httpx.MockTransport(handler))

        with patch("ai_quiz_overlay.services.deepseek_provider.httpx.Client", side_effect=factory), \
                patch("ai_quiz_overlay.logging_config.get_logger"):
            yield

    def test_openai_protocol_headers_reasoning_effort_vision_and_tools(self):
        seen = []

        def handler(request):
            seen.append(request)
            sse = (
                'data: {"choices":[{"delta":{"content":"Hi "}}]}\n\n'
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"list_dir","arguments":"{\\"path\\":\\".\\"}"}}]}}]}\n\n'
                'data: [DONE]\n\n'
            )
            return httpx.Response(200, text=sse)

        cfg = replace(AppConfig(), api_provider="openai", base_url=OFFICIAL_PROVIDER_ORIGINS["openai"],
                      model="gpt-6.3-astra", thinking=True, thinking_effort="high")
        msgs = [
            {"role": "system", "content": "Be concise."},
            {"role": "user", "content": [{"type": "text", "text": "Check"}, {"type": "image_url", "image_url": {"url": TINY_PNG_URL}}]},
        ]
        stream = open_api_stream(ChatRequest(cfg, "sk-openai-synthetic", msgs, tools=SAMPLE_TOOLS))
        self.assertIsInstance(stream, OpenAIStream)
        with self.mock_http(handler):
            text = "".join(stream)
        self.assertEqual(text, "Hi ")
        self.assertEqual(len(stream.tool_calls), 1)
        self.assertEqual((stream.tool_calls[0].id, stream.tool_calls[0].name, stream.tool_calls[0].arguments),
                         ("call_1", "list_dir", {"path": "."}))
        req = seen[0]
        self.assertEqual(str(req.url), "https://api.openai.com/v1/chat/completions")
        self.assertEqual(req.headers["Authorization"], "Bearer sk-openai-synthetic")
        body = json.loads(req.content)
        self.assertEqual(body["reasoning_effort"], "high")
        self.assertEqual(body["tools"], SAMPLE_TOOLS)

    def test_anthropic_protocol_headers_thinking_no_deprecated_sampling_vision_and_tool_use(self):
        seen = []

        def handler(request):
            seen.append(request)
            sse = (
                'event: message_start\ndata: {"type":"message_start"}\n\n'
                'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hidden"}}\n\n'
                'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Claude reply"}}\n\n'
                'event: content_block_start\ndata: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_1","name":"list_dir"}}\n\n'
                'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"src\\"}"}}\n\n'
                'event: message_stop\ndata: {"type":"message_stop"}\n\n'
            )
            return httpx.Response(200, text=sse)

        cfg = replace(AppConfig(), api_provider="anthropic", base_url=OFFICIAL_PROVIDER_ORIGINS["anthropic"],
                      model="claude-fable-5-2", thinking=True, thinking_effort="medium")
        msgs = [
            {"role": "system", "content": "System guidance"},
            {"role": "user", "content": [{"type": "text", "text": "Inspect"}, {"type": "image_url", "image_url": {"url": TINY_PNG_URL}}]},
        ]
        stream = open_api_stream(ChatRequest(cfg, "sk-ant-synthetic", msgs, tools=SAMPLE_TOOLS))
        self.assertIsInstance(stream, AnthropicStream)
        with self.mock_http(handler):
            text = "".join(stream)
        self.assertEqual(text, "Claude reply")
        self.assertEqual(len(stream.tool_calls), 1)
        self.assertEqual(stream.tool_calls[0].arguments, {"path": "src"})
        req = seen[0]
        self.assertEqual(str(req.url), "https://api.anthropic.com/v1/messages")
        self.assertEqual(req.headers["x-api-key"], "sk-ant-synthetic")
        self.assertEqual(req.headers["anthropic-version"], "2023-06-01")
        body = json.loads(req.content)
        self.assertEqual(body["system"], "System guidance")
        self.assertEqual(body["thinking"], {"type": "enabled", "budget_tokens": 6144})
        self.assertNotIn("temperature", body)
        self.assertNotIn("top_p", body)
        self.assertNotIn("top_k", body)
        self.assertEqual(body["messages"][0]["content"][1]["type"], "image")
        self.assertEqual(body["tools"][0]["name"], "list_dir")

    def test_google_gemini_protocol_header_key_no_query_leak_thinking_and_function_call(self):
        seen = []

        def handler(request):
            seen.append(request)
            sse = (
                'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"internal"},{"text":"Gemini ok"},{"functionCall":{"name":"list_dir","args":{"path":"docs"}}}]}}]}\n\n'
            )
            return httpx.Response(200, text=sse)

        cfg = replace(AppConfig(), api_provider="google", base_url=OFFICIAL_PROVIDER_ORIGINS["google"],
                      model="gemini-4-carbon", thinking=True, thinking_effort="low")
        msgs = [
            {"role": "system", "content": "Be brief"},
            {"role": "user", "content": [{"type": "text", "text": "Look"}, {"type": "image_url", "image_url": {"url": TINY_PNG_URL}}]},
        ]
        stream = open_api_stream(ChatRequest(cfg, "AIzaSyntheticKey000", msgs, tools=SAMPLE_TOOLS))
        self.assertIsInstance(stream, GeminiStream)
        with self.mock_http(handler):
            text = "".join(stream)
        self.assertEqual(text, "Gemini ok")
        self.assertEqual(len(stream.tool_calls), 1)
        self.assertEqual((stream.tool_calls[0].name, stream.tool_calls[0].arguments), ("list_dir", {"path": "docs"}))
        req = seen[0]
        self.assertEqual(str(req.url), "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-carbon:streamGenerateContent?alt=sse")
        self.assertNotIn("AIzaSyntheticKey000", str(req.url))
        self.assertEqual(req.headers["x-goog-api-key"], "AIzaSyntheticKey000")
        body = json.loads(req.content)
        self.assertEqual(body["generationConfig"]["thinkingConfig"], {"thinkingLevel": "LOW"})
        self.assertEqual(body["contents"][0]["parts"][1]["inlineData"]["mimeType"], "image/png")
        self.assertEqual(body["tools"][0]["functionDeclarations"][0]["name"], "list_dir")

    def test_error_mapping_across_providers(self):
        for provider, model in (("openai", "gpt-6-luna"), ("anthropic", "claude-haiku-5-5"), ("google", "gemini-4-hydrogen")):
            with self.subTest(provider=provider):
                cfg = replace(AppConfig(), api_provider=provider, base_url=OFFICIAL_PROVIDER_ORIGINS[provider], model=model)
                stream = open_api_stream(ChatRequest(cfg, "synthetic-key", [{"role": "user", "content": "hi"}]))
                with self.mock_http(lambda _req: httpx.Response(401, text='{"error":"bad key"}')):
                    with self.assertRaises(ProviderRequestError) as ctx:
                        list(stream)
                    self.assertEqual(ctx.exception.code, "api_key_invalid")

    def test_independent_provider_credentials_cannot_be_swapped_and_service_manages_each_slot(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            store = ModernAISettingsStore(root / "modern-ai-settings.json", root / "config.json")
            openai_cred = ProviderCredential(root, "openai")
            anthropic_cred = ProviderCredential(root, "anthropic")
            with patch("ai_quiz_overlay.credentials.protect_bytes", side_effect=lambda b: b"enc:" + b), \
                    patch("ai_quiz_overlay.credentials.unprotect_bytes", side_effect=lambda b: b[4:]):
                openai_cred.save("openai-only-key")
                self.assertEqual(openai_cred.load(), "openai-only-key")
                anthropic_cred.path.write_bytes(openai_cred.path.read_bytes())
                with self.assertRaises(CredentialError):
                    anthropic_cred.load()
                anthropic_cred.delete()

                service = AIService(
                    AppConfig,
                    lambda: None,
                    lambda: False,
                    lambda _k: None,
                    settings=store,
                    delete_key=lambda: None,
                )

                def wire(kind, **fields):
                    sink = BytesIO()
                    self.assertEqual(service.serve(BytesIO(pack({"v": 2, "kind": kind, "id": 3, **fields})), sink), 0)
                    src = BytesIO(sink.getvalue())
                    self.assertEqual(receive(src)["kind"], "hello")
                    return receive(src)

                self.assertEqual(wire("save_key", key="sk-ant-synth", provider="anthropic")["kind"], "saved")
                self.assertEqual(wire("save_key", key="AIzaSynthKey123", provider="google")["kind"], "saved")
                st = wire("settings_get")["data"]
                self.assertEqual(st["credentials"]["openai"], "configured")
                self.assertEqual(st["credentials"]["anthropic"], "configured")
                self.assertEqual(st["credentials"]["google"], "configured")
                self.assertEqual(st["credentials"]["deepseek"], "missing")

                upd = wire("settings_update", settings={
                    "schema_version": 1, "provider": "anthropic", "model": "claude-sonnet-5-6",
                    "mode": "global_assistant", "timeout_seconds": 45, "system_prompt": None,
                    "thinking": True, "thinking_effort": "high",
                })
                self.assertEqual(upd["kind"], "settings")
                self.assertEqual(upd["data"]["provider"], "anthropic")
                self.assertEqual(upd["data"]["origin"], "https://api.anthropic.com")
                self.assertEqual(upd["data"]["credential"], "configured")
                self.assertEqual(wire("delete_key", provider="anthropic")["kind"], "deleted")
                self.assertEqual(wire("health")["data"]["credentials"]["anthropic"], "missing")


if __name__ == "__main__":
    unittest.main()
