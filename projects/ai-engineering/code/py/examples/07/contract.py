"""The provider layer's contract (Chapter 7). Project A builds on exactly these types,
so change them only together with every provider that implements them.

One interface, many wire formats: each provider class translates these shapes to and
from its own API (Claude Messages, OpenAI Responses, Gemini Interactions, an
OpenAI-compatible Chat Completions server, an official SDK, or a LangChain chat model).

Rules every provider keeps:
- stream_chat yields zero or more "text" and "tool_call" chunks, then exactly one "done".
- An option the provider cannot honour at all (structuredOutput, tools) raises before any
  request is sent. A setting the chosen model does not accept (temperature,
  reasoningEffort) is left out and named in droppedSettings.
- An error reported inside a stream after HTTP 200 is raised, never returned as text.

Dictionary keys are camelCase, like the TypeScript track, so both backends of Project A
send the same JSON. Methods and attributes are snake_case. The Python track streams
with a plain (synchronous) iterator; the TypeScript track uses an async iterator. To
cancel, stop iterating (closing the generator closes the connection) or set a timeout.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any, Literal, NotRequired, Protocol, TypedDict

# region contract
Role = Literal["system", "user", "assistant"]


class Message(TypedDict):
    role: Role
    content: str


# The common stop reasons every provider translates its own values into:
# stop (finished normally), length (cut off: treat as incomplete), tool_calls
# (Chapter 16), content_filter (refused or filtered), error (a failure or a state
# this layer does not handle).
StopReason = Literal["stop", "length", "tool_calls", "content_filter", "error"]
Effort = Literal["low", "medium", "high"]


class StructuredOutput(TypedDict):
    name: str
    schema: dict[str, Any]


class Tool(TypedDict):
    """A function the model may ask you to run; parameters is a JSON Schema object."""

    name: str
    description: str
    parameters: dict[str, Any]


class NamedTool(TypedDict):
    name: str


# "required" forces some tool; {"name": ...} forces that tool. Not every model allows it.
ToolChoice = Literal["auto", "none", "required"] | NamedTool


class ToolCall(TypedDict):
    """A complete tool call: arguments is the JSON text the model wrote, not yet parsed."""

    id: str
    name: str
    arguments: str


class ChatOptions(TypedDict, total=False):
    model: str  # an app alias ("default", "small") or a pinned model ID
    temperature: float  # sampling settings go only to models that accept them
    topP: float
    maxTokens: int
    reasoningEffort: Effort
    structuredOutput: StructuredOutput  # raises on providers that cannot
    tools: list[Tool]  # raises on providers that cannot, and for forbidden forced choices
    toolChoice: ToolChoice
    promptCacheKey: str  # turns prompt caching on (OpenAI: prompt_cache_key)
    previousResponseId: str  # OpenAI previous_response_id, Gemini previous_interaction_id
    timeout: float  # seconds; the live transport gives up after this long


class Usage(TypedDict):
    inputTokens: int  # all input tokens, cached or not
    outputTokens: int
    cacheReadTokens: int  # the part of inputTokens read from a prompt cache
    cacheWriteTokens: int  # the part written to a prompt cache (Claude reports this)


class ChatResult(TypedDict):
    text: str
    toolCalls: list[ToolCall]
    stopReason: StopReason
    providerStopReason: str  # the provider's own value, kept for logs
    usage: Usage
    model: str  # the pinned model ID that was sent
    responseId: NotRequired[str]  # server-side state handle, when the API returns one
    droppedSettings: list[str]  # left out of the request instead of causing a 400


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


# What stream_chat yields: text and tool calls as they complete, then exactly one "done".
ChatChunk = TextChunk | ToolCallChunk | DoneChunk


class Provider(Protocol):
    id: str
    supports_structured_output: bool
    supports_prompt_caching: bool
    supports_tools: bool

    def get_model_id(self, alias: str) -> str:
        """Resolve an app alias to a pinned model ID; a known pinned ID passes through."""
        ...

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]: ...

    def chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> ChatResult: ...


# endregion contract
