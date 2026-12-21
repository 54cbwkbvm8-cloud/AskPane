"""Opt-in HTTPS target isolation. Never contact an outside API."""
from dataclasses import replace
import json
import os
from pathlib import Path
import secrets
import socket
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import httpx

from ai_quiz_overlay.config import AppConfig, ConfigError
from ai_quiz_overlay.credentials import CredentialError
from ai_quiz_overlay.services.chat_provider import ChatRequest, ProviderRequestError
from ai_quiz_overlay.services.compatible_api import BoundCredential, pinned_request, validate_origin
from ai_quiz_overlay.services.deepseek_provider import DeepSeekStream
from ai_quiz_overlay.services.modern_ai_settings import ModernAISettings, ModernAISettingsStore

TARGET = "https://compatible.example.org/v1"


def addresses(*ips):
    return [(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM,
             6, "", (ip, 443)) for ip in ips]


class CompatibleTests(unittest.TestCase):
    def test_deny_ambiguous_urls(self):
        for value in ("http://example.org", "https://a.local", "https://localhost",
                      "https://user@example.org", "https://example.org:443", TARGET + "/x",
                      TARGET + "?next", TARGET + "#frag", "https://api.deepseek.com/v1",
                      "https://example.org\\other", "https://127.0.0.1"):
            with self.subTest(url=value), self.assertRaises(ValueError):
                validate_origin(value)

    def test_reject_entire_mixed_answer(self):
        for ip in ("10.0.0.1", "127.0.0.1", "169.254.169.254", "::1", "fd00::1",
                   "224.0.0.1", "100.64.0.1", "192.0.0.4", "::ffff:127.0.0.1"):
            with patch("socket.getaddrinfo", return_value=addresses("93.184.216.34", ip)), self.assertRaises(ValueError):
                pinned_request(TARGET)

    def test_settings_roundtrip_and_tampering(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "settings.json"
            store = ModernAISettingsStore(path, Path(tmp) / "legacy")
            store.write(ModernAISettings(compatible_origin=TARGET, model="custom"))
            self.assertEqual(store.read().runtime().compatible_origin, TARGET)
            document = json.loads(path.read_text())
            document["origin"] = "https://other.example.org"
            path.write_text(json.dumps(document))
            with self.assertRaises(ConfigError):
                store.read()

    def test_compatibility_transport_and_redirect(self):
        original = httpx.Client
        seen = []

        def handler(request):
            seen.append(request)
            return httpx.Response(307, headers={"Location": "https://another.example.org"})

        def factory(**kwargs):
            self.assertFalse(kwargs["trust_env"])
            self.assertFalse(kwargs["follow_redirects"])
            return original(transport=httpx.MockTransport(handler), **kwargs)

        config = replace(AppConfig(), compatible_origin=TARGET)
        with patch("socket.getaddrinfo", return_value=addresses("93.184.216.34")) as lookup, \
                patch("httpx.Client", side_effect=factory), self.assertRaises(ProviderRequestError):
            list(DeepSeekStream(ChatRequest(config, secrets.token_hex(16), [])))
        lookup.assert_called_once_with("compatible.example.org.", 443, type=socket.SOCK_STREAM)
        self.assertEqual(len(seen), 1)
        request = seen[0]
        self.assertEqual(str(request.url), "https://93.184.216.34/v1/chat/completions")
        self.assertEqual(request.headers["host"], "compatible.example.org")
        self.assertEqual(request.extensions["sni_hostname"], "compatible.example.org")
        self.assertNotIn("thinking", json.loads(request.content))

    def test_thinking_only_for_verified_models(self):
        data = ModernAISettings(thinking=True, model="deepseek-flash").document()
        del data["provider"], data["origin"]
        self.assertTrue(ModernAISettings.parse(data).thinking)
        for extra in (dict(compatible_origin=TARGET), dict(model="unknown"), dict(thinking=1)):
            with self.assertRaises(ValueError):
                ModernAISettings.parse({**data, **extra})

    @unittest.skipUnless(os.name == "nt", "Windows DPAPI")
    def test_actual_dpapi_swap_rejected(self):
        with TemporaryDirectory() as root:
            a = BoundCredential(Path(root), TARGET)
            b = BoundCredential(Path(root), "https://another.example.org")
            key = secrets.token_hex(24)
            a.save(key)
            self.assertTrue(a.load() == key)
            self.assertTrue(key.encode() not in a.path.read_bytes())
            self.assertIsNone(b.load())
            b.path.write_bytes(a.path.read_bytes())
            with self.assertRaises(CredentialError):
                b.load()
            a.delete()
            self.assertIsNone(a.load())
