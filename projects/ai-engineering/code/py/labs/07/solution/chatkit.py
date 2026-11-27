"""chatkit: the plumbing every provider in Lab 07 shares. Do not edit it in the lab;
the starter and solution folders hold identical copies.

- the contract types (the same as examples/07/contract.py; a test keeps them equal)
- a server-sent-events (SSE) parser that copes with any network chunking
- transports: a recorded one (offline, the default) and a live one (LIVE=1 only),
  plus recorded_http_client, the same recordings behind an official SDK's HTTP client
- the model table: pinned IDs, app aliases, and which settings each model accepts
- the stop-reason tables that translate each API's values into one common set

Recording format (assets/data/chapter07-stream-formats.js, shared with the page):
    window.CH7_STREAMS = {provenance, prompt, streams: {NAME: {label, request?,
        events: [{event: str | null, data: object | "[DONE]"}]}}};
A NAME starts with the provider it belongs to (anthropic-, openai-, gemini-,
compatible-); a recorded transport refuses a request to another provider's host.
"""

from __future__ import annotations

import codecs
import copy
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Iterable, Iterator, Mapping
from pathlib import Path
from typing import Any, Literal, NotRequired, Protocol, Required, TypedDict

import httpx2

# ---------------------------------------------------------------- the contract

Role = Literal["system", "user", "assistant"]
StopReason = Literal["stop", "length", "tool_calls", "content_filter", "error"]
Effort = Literal["low", "medium", "high"]


class Message(TypedDict):
    role: Role
    content: str


class StructuredOutput(TypedDict):
    name: str
    schema: dict[str, Any]


class Tool(TypedDict):
    name: str
    description: str
    parameters: dict[str, Any]


class NamedTool(TypedDict):
    name: str


ToolChoice = Literal["auto", "none", "required"] | NamedTool


class ToolCall(TypedDict):
    id: str
    name: str
    arguments: str


class ChatOptions(TypedDict, total=False):
    model: str
    temperature: float
    topP: float
    maxTokens: int
    reasoningEffort: Effort
    structuredOutput: StructuredOutput
    tools: list[Tool]
    toolChoice: ToolChoice
    promptCacheKey: str
    previousResponseId: str
    timeout: float


class Usage(TypedDict):
    inputTokens: int
    outputTokens: int
    cacheReadTokens: int
    cacheWriteTokens: int


class ChatResult(TypedDict):
    text: str
    toolCalls: list[ToolCall]
    stopReason: StopReason
    providerStopReason: str
    usage: Usage
    model: str
    responseId: NotRequired[str]
    droppedSettings: list[str]


class TextChunk(TypedDict):
    type: Literal["text"]
    text: str


class ToolCallChunk(TypedDict):
    type: Literal["tool_call"]
    id: str
    name: str
    arguments: str


class DoneChunk(TypedDict):
    type: Literal["done"]
    result: ChatResult


ChatChunk = TextChunk | ToolCallChunk | DoneChunk


class Provider(Protocol):
    id: str
    supports_structured_output: bool
    supports_prompt_caching: bool
    supports_tools: bool

    def get_model_id(self, alias: str) -> str: ...

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]: ...

    def chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> ChatResult: ...


class ProviderError(Exception):
    """status: the HTTP status, or 200 when the error arrived inside a stream.
    type: the provider's error type, such as "overloaded_error"."""

    def __init__(self, message: str, status: int, type: str) -> None:
        super().__init__(message)
        self.status = status
        self.type = type


# region sse
class SseEvent(TypedDict):
    event: str | None
    data: str


def parse_sse(chunks: Iterable[str]) -> Iterator[SseEvent]:
    """Turn text chunks, split anywhere, into SSE events. A blank line ends an event."""
    buffer = ""
    event: str | None = None
    data: list[str] = []
    for chunk in chunks:
        buffer += chunk
        while match := re.search(r"\r\n|\r|\n", buffer):
            # A "\r" at the very end may be half of a "\r\n" split across chunks: wait.
            if match.group() == "\r" and match.end() == len(buffer):
                break
            line, buffer = buffer[: match.start()], buffer[match.end() :]
            if line == "":
                if data:
                    yield {"event": event, "data": "\n".join(data)}
                event, data = None, []
            elif not line.startswith(":"):
                field, _, value = line.partition(":")
                value = value.removeprefix(" ")
                if field == "event":
                    event = value
                elif field == "data":
                    data.append(value)
    if data:
        yield {"event": event, "data": "\n".join(data)}


# endregion sse

# ---------------------------------------------------------------- transports


class HttpRequest(TypedDict):
    url: str
    headers: dict[str, str]
    body: dict[str, Any]
    timeout: NotRequired[float]  # seconds (ChatOptions.timeout)


class HttpResponse(TypedDict):
    status: int
    headers: dict[str, str]
    body: Iterator[str]


Transport = Callable[[HttpRequest], HttpResponse]


def live_transport(request: HttpRequest) -> HttpResponse:
    """The only code path that touches the network. Providers use it only when LIVE=1."""
    outgoing = urllib.request.Request(
        request["url"],
        data=json.dumps(request["body"]).encode(),
        headers={"content-type": "application/json", **request["headers"]},
        method="POST",
    )
    try:
        response = urllib.request.urlopen(outgoing, timeout=request.get("timeout", 120))
    except urllib.error.HTTPError as error:
        text = error.read().decode("utf-8", "replace")
        return {"status": error.code, "headers": dict(error.headers), "body": iter([text])}

    def body() -> Iterator[str]:
        # Closing this generator (the caller stops iterating) closes the connection.
        decoder = codecs.getincrementaldecoder("utf-8")()
        with response:
            for line in response:
                yield decoder.decode(line)
            yield decoder.decode(b"", final=True)

    return {"status": response.status, "headers": dict(response.headers), "body": body()}


def transport_from_env(env: Mapping[str, str] = os.environ) -> Transport:
    if env.get("LIVE") != "1":
        raise RuntimeError(
            "offline by default: pass RecordedTransport(...) or set LIVE=1 with a key"
        )
    return live_transport


def api_key(name: str, env: Mapping[str, str] = os.environ) -> str:
    """Read an API key for a live run; never needed offline."""
    value = env.get(name)
    if not value:
        raise RuntimeError(f"set {name} for a live run")
    return value


def read_all(body: Iterable[str]) -> str:
    return "".join(body)


# ---------------------------------------------------------------- recordings


class RecordedEvent(TypedDict):
    event: str | None
    data: Any


class Recording(TypedDict):
    label: str
    events: list[RecordedEvent]


class StreamFile(TypedDict):
    provenance: str
    prompt: str
    streams: dict[str, Recording]


# The recordings live in one file that also feeds the chapter's stream viewer, so it is
# a classic script (`window.CH7_STREAMS = {...};`). Strip the assignment to get JSON.
STREAM_FILE = (
    Path(__file__).resolve().parents[5] / "assets" / "data" / "chapter07-stream-formats.js"
)
PREFIX = "window.CH7_STREAMS = "


def load_streams() -> StreamFile:
    source = STREAM_FILE.read_text(encoding="utf-8").strip()
    if not source.startswith(PREFIX) or not source.endswith(";"):
        raise ValueError("chapter07-stream-formats.js has an unexpected shape")
    return json.loads(source[len(PREFIX) : -1])


STREAMS = load_streams()


def to_sse(events: list[RecordedEvent]) -> str:
    """Serialise recorded events back into SSE text, exactly as a server would send it."""
    out: list[str] = []
    for e in events:
        data = e["data"]
        text = data if isinstance(data, str) else json.dumps(data, separators=(",", ":"))
        prefix = "" if e["event"] is None else f"event: {e['event']}\n"
        out.append(f"{prefix}data: {text}\n\n")
    return "".join(out)


HOSTS = {
    "anthropic": "api.anthropic.com",
    "openai": "api.openai.com",
    "gemini": "generativelanguage.googleapis.com",
}


class RecordedTransport:
    """Replay named recordings, one per request, repeating the last. The body arrives in
    awkward 7-character pieces so the SSE parser must buffer across chunk boundaries,
    as it must on a real network. Every request is kept in `.requests` for inspection.
    """

    def __init__(self, *names: str) -> None:
        if not names:
            raise ValueError("name at least one recording")
        for name in names:
            if name not in STREAMS["streams"]:
                raise ValueError(f"no recording named {name}")
        self.names = names
        self.requests: list[HttpRequest] = []

    def __call__(self, request: HttpRequest) -> HttpResponse:
        name = self.names[min(len(self.requests), len(self.names) - 1)]
        host = HOSTS.get(name.split("-")[0])
        actual = urllib.parse.urlparse(request["url"]).netloc
        if host and actual != host:
            raise ValueError(f"recording {name} is for {host}, not {request['url']}")
        self.requests.append(copy.deepcopy(request))
        text = to_sse(STREAMS["streams"][name]["events"])
        pieces = (text[i : i + 7] for i in range(0, len(text), 7))
        return {"status": 200, "headers": {"content-type": "text/event-stream"}, "body": pieces}


def recorded_http_client(*names: str) -> tuple[httpx2.Client, RecordedTransport]:
    """The same recordings behind the HTTP client every official Python SDK accepts
    (`anthropic.Anthropic(http_client=...)`, `openai.OpenAI(http_client=...)`,
    `genai.Client(http_options=types.HttpOptions(httpx_client=...))`). These SDKs use
    the httpx2 package. The SDK builds the request and parses the stream; the mock
    transport answers, so nothing reaches the network."""
    transport = RecordedTransport(*names)

    def handler(request: httpx2.Request) -> httpx2.Response:
        body: dict[str, Any] = json.loads(request.content) if request.content else {}
        reply = transport({"url": str(request.url), "headers": dict(request.headers), "body": body})
        return httpx2.Response(reply["status"], headers=reply["headers"], text=read_all(reply["body"]))

    return httpx2.Client(transport=httpx2.MockTransport(handler)), transport


# ---------------------------------------------------------------- models and settings


# region models
class ModelProfile(TypedDict):
    provider: str
    sampling: bool  # accepts temperature and top_p; false when the docs say to omit them
    effort: bool  # accepts a reasoning-effort setting
    forcedTools: bool  # accepts a forced tool choice ("required" or a named tool)


# Pinned IDs from each provider's documentation, checked 19 Nov 2026 (see Sources).
MODELS: dict[str, ModelProfile] = {
    # Claude: anthropic-version 2026-10-21 rejects temperature, top_p and top_k.
    # Opus 5.5 rejects forced tool use with a 400; Haiku 5.5 accepts it.
    "claude-opus-5-5": {"provider": "anthropic", "sampling": False, "effort": True, "forcedTools": False},
    "claude-haiku-5-5": {"provider": "anthropic", "sampling": False, "effort": True, "forcedTools": True},
    # OpenAI: the GPT-6.2 guide says to omit temperature and top_p. Luna's guidance was
    # not checked, so it is treated the same way: leaving a setting out is always safe.
    "gpt-6.2-astra": {"provider": "openai", "sampling": False, "effort": True, "forcedTools": True},
    "gpt-6-luna": {"provider": "openai", "sampling": False, "effort": True, "forcedTools": True},
    # Gemini: remove temperature, top_p and top_k for Gemini 4 and 3.6+ models.
    "gemini-4-hydrogen": {"provider": "gemini", "sampling": False, "effort": True, "forcedTools": False},
    "gemini-3.6-flash": {"provider": "gemini", "sampling": False, "effort": True, "forcedTools": False},
    # A small local model through Ollama's OpenAI-compatible endpoint (Chapter 5's pin).
    "llama3.2:1b": {"provider": "compatible", "sampling": True, "effort": False, "forcedTools": False},
}

# App aliases: one place to move every caller to a new pinned version.
ALIASES: dict[str, dict[str, str]] = {
    "anthropic": {"default": "claude-opus-5-5", "small": "claude-haiku-5-5"},
    "openai": {"default": "gpt-6.2-astra", "small": "gpt-6-luna"},
    "gemini": {"default": "gemini-4-hydrogen", "small": "gemini-3.6-flash"},
    "compatible": {"default": "llama3.2:1b", "small": "llama3.2:1b"},
}


def resolve_model(provider: str, alias: str) -> str:
    pinned = ALIASES.get(provider, {}).get(alias)
    if pinned:
        return pinned
    if alias in MODELS and MODELS[alias]["provider"] == provider:
        return alias
    raise ValueError(
        f"unknown model {json.dumps(alias)} for {provider}: use an alias or add a pinned ID to MODELS"
    )


class Settings(TypedDict, total=False):
    temperature: float
    topP: float
    reasoningEffort: str
    dropped: Required[list[str]]


UNKNOWN: ModelProfile = {"provider": "unknown", "sampling": False, "effort": False, "forcedTools": False}


def accepted_settings(model: str, options: ChatOptions) -> Settings:
    """Keep only the settings this model accepts; name the rest instead of sending a 400."""
    profile = MODELS.get(model, UNKNOWN)
    out: Settings = {"dropped": []}
    dropped: list[str] = []
    if "temperature" in options:
        if profile["sampling"]:
            out["temperature"] = options["temperature"]
        else:
            dropped.append("temperature")
    if "topP" in options:
        if profile["sampling"]:
            out["topP"] = options["topP"]
        else:
            dropped.append("topP")
    if "reasoningEffort" in options:
        if profile["effort"]:
            out["reasoningEffort"] = options["reasoningEffort"]
        else:
            dropped.append("reasoningEffort")
    out["dropped"] = dropped
    return out


def check_tool_choice(model: str, options: ChatOptions) -> None:
    """A forced tool choice is an instruction, not a hint: refuse it rather than drop it."""
    choice = options.get("toolChoice")
    forced = choice == "required" or isinstance(choice, dict)
    if forced and not MODELS.get(model, UNKNOWN)["forcedTools"]:
        raise ValueError(f'{model} does not accept a forced tool choice; use "auto"')
    if choice is not None and not options.get("tools"):
        raise ValueError("toolChoice needs tools")


# endregion models

# ---------------------------------------------------------------- stop reasons

# region stops
STOP_REASONS: dict[str, dict[str, StopReason]] = {
    "anthropic": {
        "end_turn": "stop",
        "stop_sequence": "stop",
        "max_tokens": "length",
        "model_context_window_exceeded": "length",
        "tool_use": "tool_calls",
        "refusal": "content_filter",
        "pause_turn": "error",  # a server-tool loop paused: this layer does not resume it
    },
    "openai": {
        "completed": "stop",
        "max_output_tokens": "length",
        "content_filter": "content_filter",
        "failed": "error",
    },
    "gemini": {
        "completed": "stop",
        "incomplete": "length",
        "requires_action": "tool_calls",
        "failed": "error",
        "cancelled": "error",
    },
    "compatible": {
        "stop": "stop",
        "length": "length",
        "tool_calls": "tool_calls",
        "content_filter": "content_filter",
    },
}


def common_stop(provider: str, value: str) -> StopReason:
    """Unknown values become "error": never guess that an unfamiliar state is a success."""
    return STOP_REASONS.get(provider, {}).get(value, "error")


# endregion stops


def empty_usage() -> Usage:
    return {"inputTokens": 0, "outputTokens": 0, "cacheReadTokens": 0, "cacheWriteTokens": 0}


def collect(chunks: Iterable[ChatChunk]) -> ChatResult:
    """chat() is stream_chat() collected: text joined, tool calls listed, the result kept."""
    text = ""
    tool_calls: list[ToolCall] = []
    for chunk in chunks:
        if chunk["type"] == "text":
            text += chunk["text"]
        elif chunk["type"] == "tool_call":
            tool_calls.append({"id": chunk["id"], "name": chunk["name"], "arguments": chunk["arguments"]})
        else:
            return {**chunk["result"], "text": text, "toolCalls": tool_calls}
    raise RuntimeError("stream ended without a final chunk")


# ---------------------------------------------------------------- LangChain's shape


class LangChainChunk(Protocol):
    """The part of an AIMessageChunk this layer reads."""

    @property
    def text(self) -> str: ...
    @property
    def response_metadata(self) -> Mapping[str, Any]: ...
    @property
    def usage_metadata(self) -> Mapping[str, Any] | None: ...


class LangChainLike(Protocol):
    """Any LangChain chat model: stream() yields chunks."""

    def stream(self, input: Any, /) -> Iterator[Any]: ...
