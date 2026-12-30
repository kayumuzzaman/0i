"""Your Lore capstone, version 0: the starting point. Nothing here works yet.

`uv run capstone 0` runs the v0 checkpoints against this file, and they fail until you
build what Chapter 38 describes. The types below are the contract the tests and every
later version rely on; each function and method raises until you write it.

Stuck, or want to start further on? `make capstone-catch-up N=0` (or `uv run
capstone-catch-up 0`) replaces this file with the reference v0, and N=1 to N=7 with a
later version. `git restore capstone/mine` brings this empty start back.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, NoReturn

VERSION = "v0"
BASE_CAPABILITIES = [
    "http.sse",
    "auth.scoped-sessions",
    "provider.recorded-fixtures",
    "events.replay",
]
BASE_SCOPES = ["chat:read", "events:read", "admin"]


def _todo(symbol: str, step: str) -> NoReturn:
    """Raised by every part you have not written yet."""
    raise NotImplementedError(f"not implemented yet: {symbol} (Chapter 38, {step})")


@dataclass(frozen=True)
class UserSession:
    user_id: str
    tenant_id: str
    role: str
    access_groups: list[str]
    scopes: list[str]
    expires_at: int


def owner_key(tenant_id: str, user_id: str) -> str:
    """Whose data this is. A user id is only unique inside its tenant."""
    return json.dumps([tenant_id, user_id], separators=(",", ":"), ensure_ascii=False)


class LoreAuthManager:
    """Step 1 (§38.3): a signed, scoped session credential that expires."""

    def __init__(self, secret_key: str | None = None) -> None:
        self.secret_key = secret_key

    def create_session_token(
        self,
        user_id: str,
        tenant_id: str,
        role: str = "member",
        access_groups: list[str] | None = None,
        scopes: list[str] | None = None,
        ttl_seconds: int = 3600,
        now_seconds: int = 0,
    ) -> str:
        _todo("LoreAuthManager.create_session_token", "step 1")

    def verify_session_token(self, token: str, now_seconds: int) -> UserSession | None:
        """None for a token that is tampered with, expired or signed with another key."""
        _todo("LoreAuthManager.verify_session_token", "step 1")


@dataclass(frozen=True)
class StreamEvent:
    id: int
    event: str
    data: str


class LoreStreamingChat:
    """Step 2 (§38.4): one append-only event buffer per user, replayed by cursor."""

    def emit(
        self, owner: UserSession, event: str, payload: dict[str, Any]
    ) -> StreamEvent:
        _todo("LoreStreamingChat.emit", "step 2")

    def frame(self, record: StreamEvent) -> str:
        _todo("LoreStreamingChat.frame", "step 2")

    def get_events_since(self, owner: UserSession, cursor: int) -> list[StreamEvent]:
        _todo("LoreStreamingChat.get_events_since", "step 2")


@dataclass
class ProviderRequest:
    """What a provider is asked. Recordings are keyed by a hash of exactly this."""

    purpose: str
    model: str
    tenant_id: str
    messages: list[dict[str, str]]
    contextual: bool = False


@dataclass
class ProviderResponse:
    provider: str
    model: str
    tokens: list[str]
    usage: dict[str, int]
    retained: bool
    metadata: dict[str, Any] = field(default_factory=dict[str, Any])


def provider_key(request: ProviderRequest) -> str:
    """Step 3 (§38.5): the same request always gives the same key."""
    _todo("provider_key", "step 3")


class ProviderFixtureMissingError(Exception):
    def __init__(self, key: str) -> None:
        super().__init__(f"No recorded provider fixture for request {key}")
        self.key = key


class RecordedProvider:
    """Step 3 (§38.5): answer from recordings; fail loudly for a request never recorded."""

    def __init__(self, recordings: dict[str, ProviderResponse] | None = None) -> None:
        self.recordings = recordings or {}

    def complete(self, request: ProviderRequest) -> ProviderResponse:
        _todo("RecordedProvider.complete", "step 3")


class AccessDeniedError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


@dataclass
class ChatContextInput:
    prompt: str
    tenant_id: str
    session: UserSession
    model: str = "lore-local"


@dataclass
class ChatContext:
    context: str | None = None
    citations: list[dict[str, str]] = field(default_factory=list[dict[str, str]])
    # True when a part of the context is for this user only: such an answer is not cached.
    personal: bool = False


class LoreService:
    """Step 4 (§38.6): the state every later version extends."""

    def __init__(
        self,
        secret_key: str | None = None,
        provider: RecordedProvider | None = None,
        clock: Callable[[], int] | None = None,
        allow_dev_sessions: bool = False,
    ) -> None:
        _todo("LoreService", "step 4")


def create_service(**options: Any) -> LoreService:
    return LoreService(**options)


def create_app(service: LoreService, extend: Any = None) -> Any:
    """Step 5 (§38.7): /health, /capabilities, /chat as SSE and /events with a cursor."""
    _todo("create_app", "step 5")


def start_server(app: Any, port: int = 0) -> Any:
    _todo("start_server", "step 5")
