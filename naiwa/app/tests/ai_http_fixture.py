"""Local synthetic Chat Completions server. No proxy or upstream requests."""
from contextlib import contextmanager, nullcontext
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from threading import Event, Thread
from unittest.mock import patch
import time
import logging


ANSWER = "奶蛙 🐸\n\n```python\nprint(2 + 3)\n```\n\n$x^2$"


def chunk(text):
    return ("data: " + json.dumps({"choices": [{"delta": {"content": text}}]},
                                   ensure_ascii=False) + "\r\n\r\n").encode()


def anthropic_chunk(text):
    return (
        "event: content_block_delta\r\ndata: "
        + json.dumps({"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text}},
                     ensure_ascii=False)
        + "\r\n\r\n"
    ).encode()


def gemini_chunk(text):
    return (
        "data: "
        + json.dumps({"candidates": [{"content": {"role": "model", "parts": [{"text": text}]}}]},
                     ensure_ascii=False)
        + "\r\n\r\n"
    ).encode()


@contextmanager
def synthetic_http(mode="answer", *, isolate_profile=True):
    records = []
    exchanges = []
    entered, release = Event(), Event()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            is_openai = self.path in ("/chat/completions", "/v1/chat/completions")
            is_anthropic = self.path == "/v1/messages"
            is_gemini = self.path.startswith("/v1beta/models/") and ":streamGenerateContent" in self.path
            if not (is_openai or is_anthropic or is_gemini):
                self.send_error(404)
                return
            payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            self.server.requests.append(payload)
            self.server.exchanges.append({
                "path": self.path,
                "provider_wire": "anthropic" if is_anthropic else "google" if is_gemini else ("openai" if self.path == "/v1/chat/completions" else "deepseek"),
                "has_authorization": bool(self.headers.get("Authorization")),
                "has_x_api_key": bool(self.headers.get("x-api-key")),
                "anthropic_version": self.headers.get("anthropic-version"),
                "has_x_goog_api_key": bool(self.headers.get("x-goog-api-key")),
                "payload": payload,
            })
            scenario = mode(payload) if callable(mode) else mode
            entered.set()
            try:
                if isinstance(scenario, int):
                    self.send_response(scenario)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(b'{"error":{"message":"synthetic detail"}}')
                    return
                if scenario == "redirect":
                    self.send_response(307)
                    self.send_header("Location", "/should-not-receive-key")
                    self.end_headers()
                    return
                if scenario == "first_wait":
                    release.wait(4)
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.end_headers()
                if is_anthropic:
                    if scenario == "empty":
                        return
                    self.wfile.write(b'event: message_start\r\ndata: {"type":"message_start"}\r\n\r\n')
                    self.wfile.write(anthropic_chunk("正式 Provider 已接收网络回复。" if scenario in ("native", "native_preview") else ANSWER))
                    self.wfile.write(b'event: message_stop\r\ndata: {"type":"message_stop"}\r\n\r\n')
                    self.wfile.flush()
                    return
                if is_gemini:
                    if scenario == "empty":
                        return
                    self.wfile.write(gemini_chunk("正式 Provider 已接收网络回复。" if scenario in ("native", "native_preview") else ANSWER))
                    self.wfile.flush()
                    return
                if scenario in ("native", "native_preview"):
                    self.wfile.write(chunk("### 奶蛙合成流式验收 🐸\n\n"))
                    self.wfile.flush()
                    time.sleep(.68 if scenario == "native_preview" else .18)
                    if scenario == "native_preview":
                        self.wfile.write(chunk("这是用于预览的合成数据。\n\n| 概念 | 要点 |\n| --- | --- |\n| 进程 | 地址空间独立 |\n| 线程 | 共享进程资源 |\n\n"))
                        self.wfile.flush()
                        time.sleep(.28)
                        self.wfile.write(chunk("$$\n\\frac{T}{n}\n$$\n\n```python\nprint(sum([2, 3]))\n```\n\n"))
                        self.wfile.flush()
                        time.sleep(.28)
                    self.wfile.write(chunk("正式 Provider 已接收网络回复。") + b"data: [DONE]\n\n")
                    return
                if scenario == "empty":
                    self.wfile.write(b"data: [DONE]\n\n")
                    return
                if scenario == "malformed":
                    self.wfile.write(b"data: {bad}\n\n")
                    return
                if scenario == "utf8":
                    self.wfile.write(b"data: \xff\n\n")
                    return
                if scenario == "too_long":
                    self.wfile.write(b"data: " + b"x" * 150_000 + b"\n\n")
                    return
                data = b": keep-alive\r\n\r\n" + chunk("") + chunk(ANSWER[:6])
                for byte in data:
                    self.wfile.write(bytes([byte]))
                self.wfile.flush()
                if scenario == "held_stream":
                    # Keep the Provider connection readable while GUI automation
                    # locates Stop. Closing the client or fixture ends the stream.
                    while not release.wait(.25):
                        self.wfile.write(b": hold-open\r\n\r\n")
                        self.wfile.flush()
                    return
                if scenario == "between_chunks":
                    release.wait(4)
                if scenario == "disconnect":
                    return
                self.wfile.write(chunk(ANSWER[6:]) + b"data: [DONE]\n\n")
                if scenario == "duplicate_done":
                    self.wfile.write(b"data: [DONE]\n\n" + chunk("ignored"))
            except OSError:
                pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.requests = records
        server.exchanges = exchanges
        thread = Thread(target=server.serve_forever, kwargs={"poll_interval": .025}, daemon=True)
        thread.start()
        try:
            logger = logging.getLogger("ai_quiz_overlay")
            environment = patch.object(logger, "handlers", [logging.NullHandler()]) if isolate_profile else nullcontext()
            with environment:
                yield f"http://127.0.0.1:{server.server_port}", records, entered
        finally:
            release.set()
            server.shutdown()
            thread.join(2)


@contextmanager
def synthetic_multi_http(mode="answer", *, isolate_profile=True):
    """Local synthetic server supporting DeepSeek/OpenAI/Anthropic/Gemini and returning wire exchanges."""
    yield from _run_multi_http(mode, isolate_profile=isolate_profile)


def _run_multi_http(mode="answer", *, isolate_profile=True):
    exchanges = []
    entered, release = Event(), Event()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            is_openai = self.path in ("/chat/completions", "/v1/chat/completions")
            is_anthropic = self.path == "/v1/messages"
            is_gemini = self.path.startswith("/v1beta/models/") and ":streamGenerateContent" in self.path
            if not (is_openai or is_anthropic or is_gemini):
                self.send_error(404)
                return
            payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            exchanges.append({
                "path": self.path,
                "provider_wire": "anthropic" if is_anthropic else "google" if is_gemini else ("openai" if self.path == "/v1/chat/completions" else "deepseek"),
                "has_authorization": bool(self.headers.get("Authorization")),
                "has_x_api_key": bool(self.headers.get("x-api-key")),
                "anthropic_version": self.headers.get("anthropic-version"),
                "has_x_goog_api_key": bool(self.headers.get("x-goog-api-key")),
                "payload": payload,
            })
            scenario = mode(payload, self.path) if callable(mode) else mode
            entered.set()
            try:
                if isinstance(scenario, int):
                    self.send_response(scenario)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(b'{"error":{"message":"synthetic detail"}}')
                    return
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.end_headers()
                text = "正式 Provider 已接收网络回复。" if scenario in ("native", "native_preview") else ANSWER
                if is_anthropic:
                    self.wfile.write(b'event: message_start\r\ndata: {"type":"message_start"}\r\n\r\n')
                    self.wfile.write(anthropic_chunk(text))
                    self.wfile.write(b'event: message_stop\r\ndata: {"type":"message_stop"}\r\n\r\n')
                elif is_gemini:
                    self.wfile.write(gemini_chunk(text))
                else:
                    self.wfile.write(chunk(text) + b"data: [DONE]\n\n")
                self.wfile.flush()
            except OSError:
                pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, kwargs={"poll_interval": .025}, daemon=True)
        thread.start()
        try:
            logger = logging.getLogger("ai_quiz_overlay")
            environment = patch.object(logger, "handlers", [logging.NullHandler()]) if isolate_profile else nullcontext()
            with environment:
                yield f"http://127.0.0.1:{server.server_port}", exchanges, entered
        finally:
            release.set()
            server.shutdown()
            thread.join(2)
