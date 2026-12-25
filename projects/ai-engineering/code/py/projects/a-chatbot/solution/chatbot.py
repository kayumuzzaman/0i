"""Project A reference solution: the chatbot service behind the HTTP API.

ChatService holds the state of one conversation (the history, the chosen provider and
model, local-only mode) and turns one user message into a stream of app events: "start",
then "delta" text pieces, then exactly one "done" or "error". app.py sends those events to
the browser as server-sent events.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any, Literal, TypedDict, cast

from registry import (
    PROVIDERS,
    ChatOptions,
    Connections,
    Effort,
    Message,
    Provider,
    ProviderEntry,
    accepts_effort,
    build_provider,
    is_local,
    local_only,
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


def message_length(message: str) -> int:
    """How many characters a message has.

    Python's len() counts code points, and an emoji counts once. The TypeScript backend
    counts code points too, so "8,000 characters" means the same thing in both tracks.
    """
    return len(message)


# region effort
def effort_for(think_harder: bool) -> Effort | None:
    """Think harder maps onto Chapter 8's effort ladder. On: "high". Off: no setting at all,
    so each model keeps its own default. Models that take no effort setting get it dropped
    by Chapter 7's accepted_settings and listed in droppedSettings."""
    return "high" if think_harder else None
# endregion effort


_UNSET: Any = object()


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

    # region providers
    def providers(self) -> dict[str, Any]:
        """GET /api/providers and POST /api/providers/select both return this view."""
        return {
            "mode": self.connections.mode,
            "provider": self.entry.id,
            "model": self.model,
            "localOnly": self.local,
            "localOnlyLocked": self.lock_local_only,
            "providers": [
                {
                    "id": e.id,
                    "label": e.label,
                    "local": is_local(e),
                    "available": self.connections.available(e),
                    "models": [{"id": m, "effort": accepts_effort(m)} for m in e.models],
                }
                for e in self.entries
                if not self.local or is_local(e)
            ],
        }

    def select(self, change: dict[str, Any]) -> dict[str, Any]:
        wanted_local = change.get("localOnly", _UNSET)
        if wanted_local is not _UNSET:
            if not isinstance(wanted_local, bool):
                raise RequestError(400, "localOnly must be true or false")
            if self.lock_local_only and not wanted_local:
                raise RequestError(409, "the server was started with LOCAL_ONLY=1; local-only mode stays on")
        local = self.local if wanted_local is _UNSET else cast(bool, wanted_local)
        entry = self.entry
        if "provider" in change:
            found = next((e for e in self.entries if e.id == change["provider"]), None)
            if found is None:
                raise RequestError(400, f"unknown provider {_quote(change['provider'])}")
            entry = found
        elif local and not is_local(entry):
            # Turning local-only on moves a hosted choice to the first local provider.
            entry = next((e for e in self.entries if is_local(e)), entry)
        if local and not is_local(entry):
            raise RequestError(403, f"local-only mode: {entry.id} is a hosted provider")
        if not self.connections.available(entry):
            raise RequestError(400, f"{entry.id} is not available: set {entry.key_env} for a live run")
        model = self.model if entry is self.entry else entry.models[0]
        if "model" in change:
            wanted = change["model"]
            if not isinstance(wanted, str) or wanted not in entry.models:
                raise RequestError(400, f"unknown model {_quote(wanted)} for {entry.id}")
            model = wanted
        self.local, self.entry, self.model = local, entry, model
        return self.providers()
    # endregion providers

    # region history
    def history(self) -> list[Turn]:
        return [Turn(role=t["role"], content=t["content"]) for t in self.turns]

    def replace_history(self, messages: Any) -> list[Turn]:
        """POST /api/history: replace the conversation (an empty list clears it)."""
        if not isinstance(messages, list) or len(cast(list[Any], messages)) > MAX_TURNS:
            raise RequestError(400, f"messages must be a list of at most {MAX_TURNS} turns")
        turns: list[Turn] = []
        for item in cast(list[Any], messages):
            m: dict[str, Any] = cast(dict[str, Any], item) if isinstance(item, dict) else {}
            role, content = m.get("role"), m.get("content")
            if role not in ("user", "assistant") or not isinstance(content, str):
                raise RequestError(400, "each message needs role user or assistant and string content")
            # Only what a user types has a limit: a model's reply may be longer than that.
            if role == "user" and message_length(content) > MAX_MESSAGE:
                raise RequestError(400, f"message is longer than {MAX_MESSAGE} characters")
            turns.append(Turn(role=role, content=content))
        self.turns = turns
        return self.history()
    # endregion history

    # region chat
    def chat(self, message: Any, think_harder: Any = False) -> Iterator[ChatEvent]:
        """Check the request now (so the HTTP layer can answer 400 before any stream
        starts), then return the stream. The turn joins the history only when the reply
        completes."""
        if not isinstance(message, str) or not message.strip():
            raise RequestError(400, "message must be a non-empty string")
        if message_length(message) > MAX_MESSAGE:
            raise RequestError(400, f"message is longer than {MAX_MESSAGE} characters")
        if not isinstance(think_harder, bool):
            raise RequestError(400, "thinkHarder must be true or false")
        entry = self.entry
        if self.local and not is_local(entry):
            raise RequestError(403, f"local-only mode: {entry.id} is hosted")
        provider = self._provider(entry)
        turn = Turn(role="user", content=message)
        messages: list[Message] = [
            {"role": "system", "content": SYSTEM_PROMPT},
            *({"role": t["role"], "content": t["content"]} for t in self.turns),
            {"role": "user", "content": message},
        ]
        return self._stream(provider, entry.id, self.model, messages, turn, effort_for(think_harder))

    def _provider(self, entry: ProviderEntry) -> Provider:
        transport = self.connections.transport(entry)
        try:
            key = self.connections.key(entry)
        except RuntimeError as error:
            raise RequestError(503, str(error)) from error
        # Defence in depth: in local-only mode even the transport refuses a remote host.
        return build_provider(entry, local_only(transport) if self.local else transport, key)

    def _stream(
        self,
        provider: Provider,
        provider_id: str,
        model: str,
        messages: list[Message],
        turn: Turn,
        effort: Effort | None,
    ) -> Iterator[ChatEvent]:
        yield {"event": "start", "data": {"provider": provider_id, "model": model, "reasoningEffort": effort}}
        options: ChatOptions = {"model": model, "timeout": REQUEST_TIMEOUT_SECONDS}
        if effort is not None:
            options["reasoningEffort"] = effort
        text = ""
        try:
            for chunk in provider.stream_chat(messages, options):
                if chunk["type"] == "text":
                    text += chunk["text"]
                    yield {"event": "delta", "data": {"text": chunk["text"]}}
                elif chunk["type"] == "done":
                    r = chunk["result"]
                    self.turns += [turn, Turn(role="assistant", content=text)]
                    # Keep the newest MAX_TURNS turns: drop the oldest pairs (a question
                    # and its answer) first, so the history, and what the provider is
                    # sent, stays bounded.
                    while len(self.turns) > MAX_TURNS:
                        del self.turns[:2]
                    yield {
                        "event": "done",
                        "data": {
                            "provider": provider_id,
                            "model": r["model"],
                            "reasoningEffort": effort,
                            "droppedSettings": r["droppedSettings"],
                            "stopReason": r["stopReason"],
                            "providerStopReason": r["providerStopReason"],
                            "usage": r["usage"],
                        },
                    }
        except Exception as error:  # noqa: BLE001 -- any provider failure becomes the last event
            yield {"event": "error", "data": {"message": str(error)}}
    # endregion chat


def _quote(value: Any) -> str:
    return json.dumps(value)
