"""The modern sidecar's versioned multi-provider AI settings and read-only legacy fallback."""

from dataclasses import asdict, dataclass, replace
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from typing import Literal
import unicodedata

from ..config import AppConfig, ConfigError, DEFAULT_MODEL, DEFAULT_TIMEOUT_SECONDS, load_config
from .persona import PersonaConfig, PERSONA_MAX_PROMPT, PERSONA_PRESETS, PERSONA_STRENGTHS
from .compatible_api import BoundCredential, ProviderCredential, validate_origin
from .network_policy import OFFICIAL_API_ORIGIN
from .providers import (
    OFFICIAL_PROVIDER_ORIGINS,
    PROVIDER_IDS,
    ProviderId,
    provider_supports_thinking,
)


SETTINGS_FILE_NAME = "modern-ai-settings.json"
SETTINGS_SCHEMA = 1
PROVIDER = "deepseek"
_MODEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
_PROMPT_LIMIT = 4096
_SETTINGS_FILE_LIMIT = 16 * 1024
_EDITABLE_FIELDS = {"schema_version", "model", "mode", "timeout_seconds", "system_prompt"}
_OPTIONAL_FIELDS = {
    "persona",
    "thinking",
    "thinking_effort",
    "compatible_origin",
    "provider",
    "provider_models",
}
WorkMode = Literal["quiz", "global_assistant"]
ThinkingEffort = Literal["off", "low", "medium", "high"]
THINKING_EFFORTS: tuple[ThinkingEffort, ...] = ("off", "low", "medium", "high")
SettingsSource = Literal["defaults", "legacy", "legacy_invalid", "saved"]


@dataclass(frozen=True)
class ModernAISettings:
    schema_version: int = SETTINGS_SCHEMA
    model: str = DEFAULT_MODEL
    mode: WorkMode = "global_assistant"
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS
    system_prompt: str | None = None
    persona: PersonaConfig | None = None
    compatible_origin: str | None = None
    thinking: bool = False
    thinking_effort: ThinkingEffort = "off"
    provider: ProviderId = "deepseek"
    provider_models: dict[str, str] | None = None

    def __post_init__(self) -> None:
        if self.provider not in PROVIDER_IDS:
            raise ValueError("unsupported provider")
        if self.compatible_origin and self.provider == "deepseek":
            object.__setattr__(self, "provider", "compatible")
        if self.provider == "compatible" and not self.compatible_origin:
            raise ValueError("compatible provider requires compatible_origin")
        if self.provider != "compatible" and self.compatible_origin is not None:
            raise ValueError("official provider cannot set compatible_origin")
        if self.thinking_effort not in THINKING_EFFORTS:
            raise ValueError("unsupported thinking effort")
        if self.thinking and self.thinking_effort == "off":
            object.__setattr__(self, "thinking_effort", "medium")
        elif not self.thinking and self.thinking_effort != "off":
            object.__setattr__(self, "thinking", True)

    @classmethod
    def parse(cls, value: object) -> "ModernAISettings":
        if not isinstance(value, dict) or set(value) - _OPTIONAL_FIELDS != _EDITABLE_FIELDS:
            raise ValueError("invalid settings fields")
        version = value["schema_version"]
        model = value["model"]
        mode = value["mode"]
        timeout = value["timeout_seconds"]
        prompt = value["system_prompt"]
        if (type(version) is not int or version != SETTINGS_SCHEMA
                or not isinstance(model, str) or not _MODEL.fullmatch(model)
                or mode not in ("quiz", "global_assistant")
                or type(timeout) is not int or not 1 <= timeout <= 300):
            raise ValueError("invalid AI settings")
        if prompt is not None and (
            not isinstance(prompt, str) or not prompt.strip() or len(prompt.encode("utf-8")) > _PROMPT_LIMIT
            or any(unicodedata.category(char) == "Cc" and char not in "\n\r\t" for char in prompt)
        ):
            raise ValueError("invalid system prompt")
        persona = None
        if "persona" in value:
            item = value["persona"]
            if (not isinstance(item, dict) or set(item) != {"strength", "style", "prompt"}
                    or not all(isinstance(v, str) for v in item.values())
                    or item["strength"] not in PERSONA_STRENGTHS or item["style"] not in PERSONA_PRESETS
                    or len(item["prompt"]) > PERSONA_MAX_PROMPT or "\0" in item["prompt"]):
                raise ValueError("invalid persona")
            persona = PersonaConfig(**item)
        origin = validate_origin(value["compatible_origin"]) if "compatible_origin" in value else None
        raw_provider = value.get("provider")
        if raw_provider is None:
            provider: ProviderId = "compatible" if origin else "deepseek"
        else:
            if not isinstance(raw_provider, str) or raw_provider not in PROVIDER_IDS:
                raise ValueError("unsupported provider")
            provider = raw_provider  # type: ignore[assignment]
        if provider == "compatible" and origin is None:
            raise ValueError("compatible provider requires compatible_origin")
        if provider != "compatible" and origin is not None:
            raise ValueError("official provider cannot set compatible_origin")

        provider_models: dict[str, str] | None = None
        if "provider_models" in value and value["provider_models"] is not None:
            raw_pm = value["provider_models"]
            if not isinstance(raw_pm, dict) or len(raw_pm) > len(PROVIDER_IDS):
                raise ValueError("invalid provider_models")
            cleaned: dict[str, str] = {}
            for k, v in raw_pm.items():
                if (not isinstance(k, str) or k not in PROVIDER_IDS
                        or not isinstance(v, str) or not _MODEL.fullmatch(v)):
                    raise ValueError("invalid provider_models entry")
                cleaned[k] = v
            provider_models = cleaned if cleaned else None

        raw_thinking = value.get("thinking")
        if raw_thinking is not None and type(raw_thinking) is not bool:
            raise ValueError("unsupported thinking mode")
        raw_effort = value.get("thinking_effort")
        if raw_effort is not None:
            if not isinstance(raw_effort, str) or raw_effort not in THINKING_EFFORTS:
                raise ValueError("unsupported thinking effort")
            effort: ThinkingEffort = raw_effort  # type: ignore[assignment]
            thinking = effort != "off"
            if raw_thinking is not None and raw_thinking != thinking:
                raise ValueError("inconsistent thinking fields")
        else:
            thinking = bool(raw_thinking)
            effort = "medium" if thinking else "off"
        if thinking and not provider_supports_thinking(provider, model):
            raise ValueError("unsupported thinking mode")
        return cls(
            version, model, mode, timeout, prompt, persona, origin, thinking, effort,
            provider, provider_models,
        )

    def resolved_origin(self) -> str:
        if self.compatible_origin:
            return self.compatible_origin
        return OFFICIAL_PROVIDER_ORIGINS[self.provider]

    def document(self) -> dict:
        data = asdict(self)
        if self.persona is None:
            del data["persona"]
        if not self.thinking:
            del data["thinking"]
            del data["thinking_effort"]
        if not self.provider_models:
            del data["provider_models"]
        if self.compatible_origin:
            return {**data, "provider": "compatible", "origin": self.compatible_origin}
        del data["compatible_origin"]
        return {**data, "provider": self.provider, "origin": OFFICIAL_PROVIDER_ORIGINS[self.provider]}


def require_official_origin(config: AppConfig) -> None:
    """Official DPAPI slots belong only to verified official HTTPS origins."""
    if config.access_method != "api" or config.base_url not in OFFICIAL_PROVIDER_ORIGINS.values():
        raise ConfigError("unsupported API configuration")


@dataclass(frozen=True)
class SettingsSnapshot:
    settings: ModernAISettings
    source: SettingsSource
    legacy: AppConfig

    def runtime(self) -> AppConfig:
        if self.source == "legacy_invalid":
            raise ConfigError("explicit settings confirmation required")
        base_url = (
            OFFICIAL_API_ORIGIN
            if self.settings.compatible_origin
            else OFFICIAL_PROVIDER_ORIGINS[self.settings.provider]
        )
        config = replace(
            self.legacy,
            model=self.settings.model,
            work_mode=self.settings.mode,
            timeout_seconds=self.settings.timeout_seconds,
            base_url=base_url,
            api_provider=self.settings.provider,
            compatible_origin=self.settings.compatible_origin,
            thinking=self.settings.thinking,
            thinking_effort=self.settings.thinking_effort,
            persona=self.settings.persona or self.legacy.persona,
        )
        require_official_origin(config)
        return config


def _unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError("duplicate settings fields")
    return value


class ModernAISettingsStore:
    def __init__(self, path: Path, legacy_path: Path) -> None:
        self._path = path
        self._legacy_path = legacy_path

    @property
    def path(self) -> Path:
        return self._path

    def credential(self, origin: str) -> BoundCredential:
        return BoundCredential(self._path.parent, origin)

    def provider_credential(self, provider: str) -> ProviderCredential:
        return ProviderCredential(self._path.parent, provider)

    def read(self) -> SettingsSnapshot:
        saved = self._read_saved()
        legacy, inherited, source = self._read_legacy()
        if saved is not None:
            return SettingsSnapshot(saved, "saved", legacy)
        return SettingsSnapshot(inherited, source, legacy)

    def write(self, settings: ModernAISettings) -> None:
        # An unsupported or damaged modern document has to be preserved for recovery.
        self._read_saved()
        self._path.parent.mkdir(parents=True, exist_ok=True)
        temporary_path = None
        try:
            with NamedTemporaryFile(mode="w", dir=self._path.parent, prefix=".modern-ai-",
                                    suffix=".tmp", encoding="utf-8", delete=False) as temporary:
                temporary_path = Path(temporary.name)
                json.dump(settings.document(), temporary, ensure_ascii=False, allow_nan=False, indent=2)
                temporary.write("\n")
                temporary.flush()
                os.fsync(temporary.fileno())
            os.replace(temporary_path, self._path)
        finally:
            if temporary_path is not None:
                temporary_path.unlink(missing_ok=True)

    def _read_saved(self) -> ModernAISettings | None:
        try:
            with self._path.open("rb") as stream:
                encoded = stream.read(_SETTINGS_FILE_LIMIT + 1)
        except FileNotFoundError:
            return None
        try:
            if len(encoded) > _SETTINGS_FILE_LIMIT:
                raise ValueError("modern settings exceed their size limit")
            value = json.loads(encoded.decode("utf-8"), object_pairs_hook=_unique_object)
            if not isinstance(value, dict):
                raise ValueError("invalid settings")
            origin = value.pop("origin", None)
            provider = value.get("provider")
            parsed = ModernAISettings.parse(value)
            expected = parsed.document()
            if provider != expected["provider"] or origin != expected["origin"]:
                raise ValueError("invalid application provider binding")
            return parsed
        except (ValueError, RecursionError) as exc:
            raise ConfigError("invalid modern AI settings") from exc

    def _read_legacy(self) -> tuple[AppConfig, ModernAISettings, SettingsSource]:
        try:
            self._legacy_path.stat()
        except FileNotFoundError:
            return AppConfig(), ModernAISettings(), "defaults"
        except OSError:
            return AppConfig(), ModernAISettings(), "legacy_invalid"
        try:
            config = load_config(self._legacy_path, persist=False)
            require_official_origin(config)
            inherited = ModernAISettings.parse({"schema_version": SETTINGS_SCHEMA, "model": config.model,
                                                "mode": config.work_mode, "timeout_seconds": config.timeout_seconds,
                                                "system_prompt": None})
        except (OSError, ValueError, RuntimeError):
            return AppConfig(), ModernAISettings(), "legacy_invalid"
        if config.persona != PersonaConfig():
            inherited = replace(inherited, persona=config.persona)
        return config, inherited, "legacy"
