"""Project A, given code: the providers the chatbot can use, built on Chapter 7's provider
layer. Do not edit it; the starter and solution folders hold identical copies.

Nothing here is new provider code. Every provider is one of Lab 07's reference classes
(labs/07/solution), so the request shapes, stop reasons, usage and dropped settings are
exactly the ones Chapter 7 tested. This file only decides:
- which providers the app offers, and the pinned models for each;
- which of them are local (their requests stay on this machine);
- which transport each one uses: the EXAMPLE recordings (the default) or the network
  (LIVE=1 only), and the key it reads on a live run.
"""

from __future__ import annotations

import os
import sys
import urllib.parse
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol

# Lab 07's reference provider layer, imported rather than copied.
_LAB07 = Path(__file__).resolve().parents[3] / "labs" / "07" / "solution"
if str(_LAB07) not in sys.path:
    sys.path.insert(0, str(_LAB07))

from chatkit import (
    ALIASES,
    MODELS,
    ChatOptions,
    Effort,
    HttpRequest,
    HttpResponse,
    Message,
    Provider,
    RecordedTransport,
    StopReason,
    Transport,
    Usage,
    api_key,
    parse_sse,
    transport_from_env,
)
from providers import (
    AnthropicProvider,
    CompatibleProvider,
    GeminiProvider,
    OpenAIProvider,
)

__all__ = [
    "ChatOptions",
    "Effort",
    "HttpRequest",
    "HttpResponse",
    "Message",
    "Provider",
    "StopReason",
    "Transport",
    "Usage",
    "parse_sse",
]

Api = Literal["anthropic", "openai", "gemini", "compatible"]


@dataclass(frozen=True)
class ProviderEntry:
    id: str
    label: str
    api: Api  # which of Chapter 7's provider classes speaks to it
    base_url: str  # where its requests go; a loopback host makes the entry local
    models: list[str]  # pinned model IDs; the first is the default
    recording: str  # the Chapter 7 recording replayed when the app runs offline
    key_env: str | None = None  # the key's environment variable for a live run


def _pinned(api: str) -> list[str]:
    return [ALIASES[api]["default"], ALIASES[api]["small"]]


# region registry
PROVIDERS: list[ProviderEntry] = [
    ProviderEntry(
        "anthropic", "Anthropic (Claude)", "anthropic", "https://api.anthropic.com/v1",
        _pinned("anthropic"), "anthropic", "ANTHROPIC_API_KEY",
    ),
    ProviderEntry(
        "openai", "OpenAI", "openai", "https://api.openai.com/v1",
        _pinned("openai"), "openai", "OPENAI_API_KEY",
    ),
    ProviderEntry(
        "gemini", "Google Gemini", "gemini", "https://generativelanguage.googleapis.com/v1beta",
        _pinned("gemini"), "gemini", "GEMINI_API_KEY",
    ),
    ProviderEntry(
        "ollama", "Ollama (this machine)", "compatible", "http://localhost:11434/v1",
        [ALIASES["compatible"]["default"]], "compatible",
    ),
    # OpenRouter speaks the same Chat Completions dialect, but it is a hosted service.
    # "~" slugs are OpenRouter's latest aliases; pin a dated slug in production.
    ProviderEntry(
        "openrouter", "OpenRouter", "compatible", "https://openrouter.ai/api/v1",
        ["~anthropic/claude-sonnet-latest", "~openai/gpt-sol-latest"], "compatible",
        "OPENROUTER_API_KEY",
    ),
]
# endregion registry

# region local
_LOOPBACK = {"localhost", "127.0.0.1", "::1"}


def is_local_url(url: str) -> bool:
    """True only for a URL whose host is this machine."""
    try:
        return urllib.parse.urlsplit(url).hostname in _LOOPBACK
    except ValueError:
        return False


def is_local(entry: ProviderEntry) -> bool:
    return is_local_url(entry.base_url)


class LocalOnlyError(Exception):
    pass


def local_only(transport: Transport) -> Transport:
    """Wrap a transport so a request to any host but this machine fails before it is sent."""

    def guarded(request: HttpRequest) -> HttpResponse:
        if not is_local_url(request["url"]):
            raise LocalOnlyError(f"local-only mode refused a request to {request['url']}")
        return transport(request)

    return guarded
# endregion local


def accepts_effort(model: str) -> bool:
    """Does this model accept a reasoning-effort setting? (Chapter 7's model table.)"""
    profile = MODELS.get(model)
    return bool(profile and profile["effort"])


def build_provider(entry: ProviderEntry, transport: Transport, key: str | None = None) -> Provider:
    """Build Chapter 7's provider for an entry. key is None offline."""
    match entry.api:
        case "anthropic":
            return AnthropicProvider(transport=transport, api_key=key)
        case "openai":
            return OpenAIProvider(transport=transport, api_key=key)
        case "gemini":
            return GeminiProvider(transport=transport, api_key=key)
        case "compatible":
            return CompatibleProvider(transport=transport, api_key=key, base_url=entry.base_url)


Mode = Literal["recorded", "live"]


class Connections(Protocol):
    """How the app reaches each provider: a transport, plus the key for a live run."""

    mode: Mode

    def transport(self, entry: ProviderEntry) -> Transport: ...

    def key(self, entry: ProviderEntry) -> str | None:
        """The key to send, None when none is needed; raises when a live key is missing."""
        ...

    def available(self, entry: ProviderEntry) -> bool:
        """Can this provider be used right now? Offline, always; live, only with its key."""
        ...


@dataclass
class RecordedConnections:
    """Offline: each provider replays its Chapter 7 recording. Requests are kept in .log."""

    mode: Mode = "recorded"
    log: list[dict[str, Any]] = field(default_factory=list[dict[str, Any]])

    def transport(self, entry: ProviderEntry) -> Transport:
        replay = RecordedTransport(entry.recording)

        def logged(request: HttpRequest) -> HttpResponse:
            self.log.append({"provider": entry.id, "url": request["url"], "body": request["body"]})
            return replay(request)

        return logged

    def key(self, entry: ProviderEntry) -> str | None:
        return None

    def available(self, entry: ProviderEntry) -> bool:
        return True


class LiveConnections:
    """LIVE=1: the network, with keys from the environment. Never used by the tests."""

    mode: Mode = "live"

    def __init__(self, env: Mapping[str, str] = os.environ) -> None:
        self.network = transport_from_env(env)  # raises unless LIVE=1
        self.env = env

    def transport(self, entry: ProviderEntry) -> Transport:
        return self.network

    def key(self, entry: ProviderEntry) -> str | None:
        return api_key(entry.key_env, self.env) if entry.key_env else None

    def available(self, entry: ProviderEntry) -> bool:
        return entry.key_env is None or bool(self.env.get(entry.key_env))
