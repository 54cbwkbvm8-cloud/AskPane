"""Opt-in text-only OpenAI protocol. No caller-supplied paths, ports or headers."""
import hashlib
import ipaddress
from pathlib import Path
import re
import socket
from urllib.parse import urlsplit

from ..credentials import CredentialError, delete_api_key, load_api_key, save_api_key
from .network_policy import OFFICIAL_API_HOST

_LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
_ENDPOINT = re.compile(rf"https://(?:{_LABEL}\.)+[a-z]{{2,63}}(?:/v1)?")
# Explicit exclusions also cover older ipaddress databases shipped with Python 3.11.
_SPECIAL = tuple(map(ipaddress.ip_network, ("192.0.0.0/24", "192.88.99.0/24",
    "64:ff9b::/96", "64:ff9b:1::/48", "2001::/23", "2002::/16", "3fff::/20")))


def validate_origin(value: object) -> str:
    if not isinstance(value, str) or len(value) > 260 or not _ENDPOINT.fullmatch(value):
        raise ValueError("invalid compatible HTTPS origin")
    host = urlsplit(value).hostname
    if (not host or len(host) > 253 or host == OFFICIAL_API_HOST
            or host.split(".")[-1] in ("test", "invalid", "localhost", "local", "internal",
                                       "home", "arpa", "onion", "lan", "corp", "example")):
        raise ValueError("unsupported destination")
    return value


def pinned_request(origin: str) -> tuple[str, str]:
    parts = urlsplit(validate_origin(origin))
    host = parts.netloc
    # One lookup. Do not allow a subsequent lookup of the name at connect time.
    records = socket.getaddrinfo(host + ".", 443, type=socket.SOCK_STREAM)
    ipv4 = []
    for family, _, _, _, addr in records:
        ip = ipaddress.ip_address(addr[0])
        if (not ip.is_global or ip.is_multicast or ip.is_reserved or ip.is_loopback
                or ip.is_link_local or ip.is_unspecified or any(ip in net for net in _SPECIAL)
                or (ip.version == 6 and ip.ipv4_mapped is not None)):
            raise ValueError("non-public DNS answer")
        if family == socket.AF_INET and ip.version == 4:
            ipv4.append(ip)
    if not ipv4:
        raise ValueError("public IPv4 required")
    return f"https://{ipv4[0]}{parts.path}/chat/completions", host


class BoundCredential:
    """Independent DPAPI slot per canonical service, also bound inside the ciphertext."""
    def __init__(self, root: Path, origin: str):
        self.binding = 'openai-compatible|' + validate_origin(origin) + '|'
        digest = hashlib.sha256(self.binding.encode('ascii')).hexdigest()
        self.path = root / ('compatible-' + digest + '.bin')

    def load(self) -> str | None:
        value = load_api_key(self.path)
        if value is None:
            return None
        if not value.startswith(self.binding):
            raise CredentialError("service mismatch")
        return value[len(self.binding):]

    def save(self, key: str) -> None:
        save_api_key(self.binding + key, self.path)

    def delete(self) -> None:
        delete_api_key(self.path)


class ProviderCredential:
    """Independent DPAPI slot per official provider, bound to provider + official origin."""
    _OFFICIAL = {
        "openai": "https://api.openai.com",
        "anthropic": "https://api.anthropic.com",
        "google": "https://generativelanguage.googleapis.com",
    }

    def __init__(self, root: Path, provider: str):
        origin = self._OFFICIAL.get(provider)
        if origin is None:
            raise ValueError(f"unsupported official provider credential: {provider}")
        self.provider = provider
        self.origin = origin
        self.binding = f"provider|{provider}|{origin}|"
        digest = hashlib.sha256(self.binding.encode("ascii")).hexdigest()[:24]
        self.path = root / f"provider-{provider}-{digest}.bin"

    def load(self) -> str | None:
        value = load_api_key(self.path)
        if value is None:
            return None
        if not value.startswith(self.binding):
            raise CredentialError("provider credential mismatch")
        return value[len(self.binding):]

    def save(self, key: str) -> None:
        save_api_key(self.binding + key, self.path)

    def delete(self) -> None:
        delete_api_key(self.path)
