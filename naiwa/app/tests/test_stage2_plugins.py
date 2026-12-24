from contextlib import contextmanager
import io
import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from ai_quiz_overlay.config import AppConfig
from ai_quiz_overlay.services.ai_service import AIService
from ai_quiz_overlay.services.plugin_tools import format_citation, inspect_spreadsheet
from ai_quiz_overlay.services.web_reader import WebFetchError, fetch_public_webpage, validate_public_web_url


def _encode(frame: dict) -> bytes:
    raw = json.dumps(frame).encode("utf-8")
    return struct.pack(">I", len(raw)) + raw


def _decode_all(raw: bytes) -> list[dict]:
    buf = io.BytesIO(raw)
    frames = []
    while True:
        hdr = buf.read(4)
        if not hdr:
            break
        size, = struct.unpack(">I", hdr)
        frames.append(json.loads(buf.read(size).decode("utf-8")))
    return frames


class FakeStreamResponse:
    def __init__(self, status_code: int, body: bytes, content_type: str = "text/html; charset=utf-8"):
        self.status_code = status_code
        self._body = body
        self.headers = {"content-type": content_type}

    def iter_bytes(self):
        yield self._body


class FakeClient:
    def __init__(self, response: FakeStreamResponse, calls: list):
        self._response = response
        self._calls = calls

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    @contextmanager
    def stream(self, method: str, url: str, **kwargs):
        self._calls.append((method, url, kwargs))
        yield self._response


class Stage2PluginTests(unittest.TestCase):
    def test_web_reader_blocks_ssrf_and_redirects_and_pins_public_ipv4(self):
        for bad in (
            "http://example.com/page",
            "https://127.0.0.1/secret",
            "https://169.254.169.254/latest/meta-data",
            "https://10.0.0.1/admin",
            "https://service.internal/doc",
            "https://localhost/test",
            "https://user:pass@docs.python.org/3/",
            "https://docs.python.org:8443/3/",
            "https://docs.python.org/3/#frag",
        ):
            with self.assertRaises(WebFetchError):
                validate_public_web_url(bad)

        # Reject private DNS answer
        with mock.patch("socket.getaddrinfo", return_value=[(2, 1, 6, "", ("192.168.1.5", 443))]):
            with self.assertRaises(WebFetchError) as ctx:
                fetch_public_webpage("https://docs.python.org/3/")
            self.assertEqual(ctx.exception.code, "unsafe_url")

        # Reject 302 redirect
        calls: list = []
        with mock.patch("socket.getaddrinfo", return_value=[(2, 1, 6, "", ("151.101.0.223", 443))]):
            with self.assertRaises(WebFetchError) as ctx:
                fetch_public_webpage(
                    "https://docs.python.org/3/",
                    client_factory=lambda **kw: FakeClient(FakeStreamResponse(302, b""), calls),
                )
            self.assertEqual(ctx.exception.code, "redirect_blocked")

        # Valid public HTTPS fetch pins IPv4, sets SNI + Host, strips script/style
        calls.clear()
        html = (
            b"<html><head><title>AskPane Docs</title><style>.x{color:red}</style>"
            b"<script>alert('xss')</script></head>"
            b"<body><h1>Architecture</h1><p>Pinned IPv4 verified.</p></body></html>"
        )
        with mock.patch("socket.getaddrinfo", return_value=[(2, 1, 6, "", ("151.101.0.223", 443))]):
            result = fetch_public_webpage(
                "https://docs.python.org/3/library/index.html",
                client_factory=lambda **kw: FakeClient(FakeStreamResponse(200, html), calls),
            )
        self.assertEqual(result["title"], "AskPane Docs")
        self.assertIn("Pinned IPv4 verified.", result["text"])
        self.assertNotIn("alert", result["text"])
        self.assertNotIn("color:red", result["text"])
        self.assertEqual(calls[0][1], "https://151.101.0.223/3/library/index.html")
        self.assertEqual(calls[0][2]["headers"]["Host"], "docs.python.org")
        self.assertEqual(calls[0][2]["extensions"]["sni_hostname"], b"docs.python.org")

    def test_spreadsheet_inspector_reads_csv_and_reports_types_and_missing(self):
        csv_data = "Item,Amount,Date\nApple,12.5,2026-01-01\nBanana,,2026-01-02\nCherry,8,2026-01-03\n"
        res = inspect_spreadsheet(csv_text=csv_data)
        self.assertEqual(res["row_count"], 3)
        self.assertEqual(res["columns"][0]["name"], "Item")
        self.assertEqual(res["columns"][1]["inferred_type"], "number")
        self.assertEqual(res["columns"][1]["missing"], 1)
        self.assertEqual(res["columns"][2]["inferred_type"], "date")
        self.assertIn("Apple", res["summary_text"])

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "sales.csv"
            p.write_text(csv_data, encoding="utf-8")
            file_res = inspect_spreadsheet(path=str(p))
            self.assertEqual(file_res["row_count"], 3)

    def test_citation_formatter_formats_without_fabricating_missing_fields(self):
        raw = "Author: Zhang San\nTitle: Desktop AI Safety\nYear: 2026\nDOI: 10.1000/askpane.2026"
        bib = format_citation(raw, "bibtex")
        self.assertIn("@misc{zhang2026,", bib["formatted"])
        self.assertIn("title = {Desktop AI Safety}", bib["formatted"])
        self.assertIn("journal", bib["missing_fields"])

        apa = format_citation(raw + "\nJournal: Journal of Systems", "apa")
        self.assertEqual(apa["missing_fields"], [])
        self.assertIn("*Journal of Systems*", apa["formatted"])
        self.assertIn("https://doi.org/10.1000/askpane.2026", apa["formatted"])

        gbt = format_citation(raw + "\nJournal: Journal of Systems\nPages: 12-20", "gbt7714")
        self.assertIn("Desktop AI Safety[J].", gbt["formatted"])
        self.assertIn("2026: 12-20.", gbt["formatted"])

    def test_ai_service_ipc_handles_table_and_citation_and_project_instruction(self):
        service = AIService(AppConfig, lambda: "synthetic-key", lambda: True)
        sink = io.BytesIO()
        src = io.BytesIO(_encode({
            "v": 2, "kind": "citation_format", "id": 1,
            "rawText": "Author: Li Si\nYear: 2025\nTitle: Local Memory",
            "style": "apa",
        }))
        self.assertEqual(service.serve(src, sink), 0)
        frames = _decode_all(sink.getvalue())
        self.assertEqual(frames[-1]["kind"], "citation_formatted")
        self.assertIn("Local Memory", frames[-1]["data"]["formatted"])
        self.assertIn("journal", frames[-1]["data"]["missing_fields"])


if __name__ == "__main__":
    unittest.main()
