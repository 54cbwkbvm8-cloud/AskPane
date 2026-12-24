"""SSRF-hardened public HTTPS webpage reader for the Web Page Reader plugin."""
from __future__ import annotations

from html.parser import HTMLParser
import ipaddress
import re
import socket
from urllib.parse import urlsplit

from . import deepseek_provider
from .compatible_api import _SPECIAL

_LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
_HOST_RE = re.compile(rf"(?:{_LABEL}\.)+[a-z]{{2,63}}")
_BLOCKED_TLDS = frozenset((
    "test", "invalid", "localhost", "local", "internal",
    "home", "arpa", "onion", "lan", "corp", "example",
))
_ALLOWED_TYPES = (
    "text/html",
    "text/plain",
    "text/markdown",
    "application/xhtml+xml",
    "application/json",
    "application/xml",
    "text/xml",
)
MAX_URL_LEN = 1024
MAX_RESPONSE_BYTES = 1_048_576
MAX_TEXT_BYTES = 6_000


class WebFetchError(RuntimeError):
    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


def validate_public_web_url(value: object) -> tuple[str, str, str]:
    """Validate public HTTPS URL and return (normalized_url, host, path_and_query)."""
    if not isinstance(value, str):
        raise WebFetchError("bad_input", "URL must be a string")
    url = value.strip()
    if not url or len(url) > MAX_URL_LEN or any(ord(ch) < 32 or ch.isspace() for ch in url):
        raise WebFetchError("bad_input", "invalid URL characters or length")
    parts = urlsplit(url)
    if parts.scheme.lower() != "https":
        raise WebFetchError("unsafe_url", "only HTTPS URLs are permitted")
    if parts.username or parts.password or parts.fragment:
        raise WebFetchError("unsafe_url", "credentials and fragments are forbidden")
    try:
        port = parts.port
    except ValueError as exc:
        raise WebFetchError("unsafe_url", "invalid port") from exc
    if port is not None and port != 443:
        raise WebFetchError("unsafe_url", "non-standard ports are forbidden")
    host = (parts.hostname or "").lower()
    if not host or len(host) > 253 or not _HOST_RE.fullmatch(host):
        raise WebFetchError("unsafe_url", "public domain name required")
    if host.split(".")[-1] in _BLOCKED_TLDS:
        raise WebFetchError("unsafe_url", "internal or reserved domain forbidden")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        pass
    else:
        raise WebFetchError("unsafe_url", "direct IP literals are forbidden")
    path = parts.path or "/"
    path_and_query = f"{path}?{parts.query}" if parts.query else path
    normalized = f"https://{host}{path_and_query}"
    return normalized, host, path_and_query


def resolve_public_web_ipv4(host: str) -> str:
    """Single DNS lookup verifying every returned address is globally routable."""
    try:
        records = socket.getaddrinfo(host + ".", 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise WebFetchError("network_error", "DNS resolution failed") from exc
    ipv4 = []
    for family, _, _, _, addr in records:
        ip = ipaddress.ip_address(addr[0])
        if (
            not ip.is_global
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_unspecified
            or any(ip in net for net in _SPECIAL)
            or (ip.version == 6 and ip.ipv4_mapped is not None)
        ):
            raise WebFetchError("unsafe_url", "non-public DNS answer rejected")
        if family == socket.AF_INET and ip.version == 4:
            ipv4.append(str(ip))
    if not ipv4:
        raise WebFetchError("unsafe_url", "public IPv4 address required")
    return ipv4[0]


class _HTMLTextExtractor(HTMLParser):
    _SKIP_TAGS = frozenset(("script", "style", "noscript", "svg", "template", "iframe", "object"))
    _BLOCK_TAGS = frozenset((
        "p", "div", "section", "article", "header", "footer", "main", "aside",
        "h1", "h2", "h3", "h4", "h5", "h6", "li", "tr", "br", "hr", "pre", "blockquote",
    ))

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.skip_depth = 0
        self.in_title = False
        self.title_parts: list[str] = []
        self.text_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS:
            self.skip_depth += 1
        elif lower == "title" and self.skip_depth == 0:
            self.in_title = True
        elif lower in self._BLOCK_TAGS and self.skip_depth == 0:
            self.text_parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower in self._SKIP_TAGS and self.skip_depth > 0:
            self.skip_depth -= 1
        elif lower == "title":
            self.in_title = False
        elif lower in self._BLOCK_TAGS and self.skip_depth == 0:
            self.text_parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self.skip_depth > 0:
            return
        if self.in_title:
            self.title_parts.append(data)
        else:
            self.text_parts.append(data)


def _truncate_utf8(text: str, max_bytes: int) -> tuple[str, bool]:
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text, False
    cut = encoded[:max_bytes].decode("utf-8", errors="ignore").rstrip()
    return cut, True


def extract_clean_text(raw: bytes, content_type: str, max_text_bytes: int = MAX_TEXT_BYTES) -> tuple[str, str, bool]:
    decoded = raw.decode("utf-8", errors="replace")
    ctype = (content_type or "").split(";", 1)[0].strip().lower()
    title = ""
    if ctype in ("text/html", "application/xhtml+xml") or (not ctype and "<html" in decoded[:512].lower()):
        parser = _HTMLTextExtractor()
        parser.feed(decoded)
        parser.close()
        title = " ".join("".join(parser.title_parts).split())[:200]
        raw_text = "".join(parser.text_parts)
    else:
        raw_text = decoded
    lines = [" ".join(line.split()) for line in raw_text.splitlines()]
    cleaned = "\n".join(line for line in lines if line)
    bounded, truncated = _truncate_utf8(cleaned, max_text_bytes)
    return title, bounded, truncated


def fetch_public_webpage(
    url: object,
    *,
    timeout: float = 15.0,
    max_bytes: int = MAX_RESPONSE_BYTES,
    max_text_bytes: int = MAX_TEXT_BYTES,
    allow_loopback_origin: str | None = None,
    client_factory=None,
) -> dict[str, object]:
    """Fetch a public HTTPS page with pinned IPv4, no redirects, and strict size bounds."""
    if allow_loopback_origin and isinstance(url, str) and url.startswith(allow_loopback_origin + "/"):
        parts = urlsplit(url)
        if parts.scheme != "http" or parts.hostname != "127.0.0.1" or parts.fragment:
            raise WebFetchError("unsafe_url", "invalid loopback URL")
        normalized = url
        target_url = url
        headers = {"User-Agent": "AskPane-WebReader/1.2", "Accept": "text/html, text/plain;q=0.9"}
        extensions = None
    else:
        normalized, host, path_and_query = validate_public_web_url(url)
        ipv4 = resolve_public_web_ipv4(host)
        target_url = f"https://{ipv4}{path_and_query}"
        headers = {
            "Host": host,
            "User-Agent": "AskPane-WebReader/1.2",
            "Accept": "text/html, text/plain;q=0.9",
        }
        extensions = {"sni_hostname": host.encode("ascii")}

    factory = client_factory or deepseek_provider.httpx.Client
    try:
        with factory(timeout=timeout, verify=True, trust_env=False, follow_redirects=False) as client:
            kwargs = {"headers": headers}
            if extensions is not None:
                kwargs["extensions"] = extensions
            with client.stream("GET", target_url, **kwargs) as response:
                status = response.status_code
                if 300 <= status < 400:
                    raise WebFetchError("redirect_blocked", "HTTP redirects are not allowed")
                if status >= 400:
                    raise WebFetchError("http_error", f"HTTP {status}")
                ctype = (response.headers.get("content-type") or "").split(";", 1)[0].strip().lower()
                if ctype and not any(ctype == allowed or ctype.startswith(allowed) for allowed in _ALLOWED_TYPES):
                    raise WebFetchError("unsupported_content", f"unsupported content-type: {ctype}")
                buf = bytearray()
                body_truncated = False
                for chunk in response.iter_bytes():
                    if not chunk:
                        continue
                    remaining = max_bytes - len(buf)
                    if remaining <= 0:
                        body_truncated = True
                        break
                    if len(chunk) > remaining:
                        buf.extend(chunk[:remaining])
                        body_truncated = True
                        break
                    buf.extend(chunk)
    except WebFetchError:
        raise
    except Exception as exc:
        raise WebFetchError("network_error", type(exc).__name__) from exc

    title, text, text_truncated = extract_clean_text(bytes(buf), ctype, max_text_bytes=max_text_bytes)
    if not text:
        raise WebFetchError("empty_content", "page yielded no readable text")
    return {
        "title": title or normalized,
        "url": normalized,
        "text": text,
        "truncated": bool(body_truncated or text_truncated),
        "byte_len": len(text.encode("utf-8")),
    }
