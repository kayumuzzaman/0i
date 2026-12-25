"""Project A starter: the chatbot service behind the HTTP API. This file is yours.

ChatService holds the state of one conversation (the history, the chosen provider and
model, local-only mode) and turns one user message into a stream of app events: "start",
then "delta" text pieces, then exactly one "done" or "error". app.py sends those events to
the browser as server-sent events.

registry.py (given) has the providers, is_local, local_only, accepts_effort and
build_provider. The types, RequestError and the constructor are done; the steps are:
  1. providers() and select(): the provider switch and local-only mode
  2. effort_for() and chat(): streaming, think harder, the turn joining the history
  3. history() and replace_history()
  4. app.py: the POST /api/chat route
Check with `uv run project A`.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any, Literal, TypedDict

from registry import (
    PROVIDERS,
    Connections,
    Effort,
    ProviderEntry,
    is_local,
)


class RequestError(Exception):
    """A request the client got wrong: app.py answers with this HTTP status and message."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


class Turn(TypedDict):
    role: Literal["user", "assistant"]
    content: str


class ChatEvent(TypedDict):
    event: Literal["start", "delta", "done", "error"]
    data: dict[str, Any]


MAX_MESSAGE = 8000
MAX_TURNS = 200
SYSTEM_PROMPT = "You are a concise, helpful assistant."
# Python's providers are synchronous, so cancellation is coarse: when the browser leaves,
# FastAPI stops reading and closes this generator (which closes a live connection), and
# a provider that stops sending is cut off after this many seconds (Chapter 7's timeout).
REQUEST_TIMEOUT_SECONDS = 120.0


def effort_for(think_harder: bool) -> Effort | None:
    """Step 2. Think harder maps onto Chapter 8's effort ladder: on is "high"; off sends no
    effort setting at all, so each model keeps its own default."""
    raise RequestError(501, "TODO step 2: map think harder to a reasoning effort")


@dataclass
class ChatService:
    connections: Connections
    lock_local_only: bool = False  # start in local-only mode and refuse to leave it
    entries: list[ProviderEntry] = field(default_factory=lambda: list(PROVIDERS))
    turns: list[Turn] = field(default_factory=list[Turn], init=False)

    def __post_init__(self) -> None:
        self.local = self.lock_local_only
        if self.local:
            first = next((e for e in self.entries if is_local(e)), None)
        else:
            first = next((e for e in self.entries if self.connections.available(e)), None)
        if first is None:
            raise RuntimeError("no provider is available")
        self.entry = first
        self.model = first.models[0]

    def providers(self) -> dict[str, Any]:
        """Step 1. The view the page draws its menus from: mode, provider, model, localOnly,
        localOnlyLocked and providers, each {id, label, local, available, models}, every
        model {id, effort} (accepts_effort). In local-only mode list only local providers."""
        raise RequestError(501, "TODO step 1: describe the providers and the current choice")

    def select(self, change: dict[str, Any]) -> dict[str, Any]:
        """Step 1. Change the provider, the model and/or local-only mode, then return
        providers(). Refuse with RequestError: 400 for an unknown provider or model, a
        provider without its key, or a non-boolean localOnly; 403 for a hosted provider in
        local-only mode; 409 for turning local-only off when the server locked it. Turning
        local-only on while a hosted provider is chosen moves to the first local provider.
        A refused change changes nothing."""
        raise RequestError(501, "TODO step 1: switch provider, model and local-only mode")

    def history(self) -> list[Turn]:
        """Step 3. A copy of the conversation so far: user and assistant turns."""
        raise RequestError(501, "TODO step 3: return the history")

    def replace_history(self, messages: Any) -> list[Turn]:
        """Step 3. Replace the conversation (an empty list clears it). 400 unless it is a
        list of at most MAX_TURNS turns, each with role user or assistant and string
        content. A user turn has at most MAX_MESSAGE characters; a reply may be longer."""
        raise RequestError(501, "TODO step 3: replace the history")

    def chat(self, message: Any, think_harder: Any = False) -> Iterator[ChatEvent]:
        """Step 2. Check the request now, raising RequestError 400 for a missing, blank or
        over-long message or a non-boolean think_harder, then return the stream: start
        {provider, model, reasoningEffort}, a delta {text} per text chunk, then done
        {provider, model, reasoningEffort, droppedSettings, stopReason,
        providerStopReason, usage} or, if the provider fails, error {message}. Send the
        system prompt, the history and the new message to the provider chosen now
        (build_provider, with the connection's transport and key; in local-only mode wrap
        the transport in local_only), passing the chosen model, the effort and
        REQUEST_TIMEOUT_SECONDS as the timeout. Add the user turn and the reply to the
        history only when the reply completes, then keep only the newest MAX_TURNS turns by
        dropping the oldest pairs (two turns at a time). If the client leaves, nothing is
        kept and no error event is sent."""
        raise RequestError(501, "TODO step 2: stream a reply")
