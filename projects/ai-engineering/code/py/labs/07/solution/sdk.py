"""Lab 07 solution, step 5: the same Provider contract on top of each official SDK.

The SDK takes over transport, authentication headers, retries and SSE parsing, and
hands back typed event objects with the same fields as the wire JSON. So each adapter
builds its body with the by-hand request builder and feeds the SDK's events, turned
back into dicts, to the by-hand translator: only the middle changes.

Offline, build the client with the http client from recorded_http_client(...), and
max_retries=0 where the SDK has it.
"""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from typing import Any

import anthropic
import openai
from chatkit import ChatChunk, ChatOptions, ChatResult, Message, collect, resolve_model
from google import genai
from providers import (
    AnthropicTranslator,
    GeminiTranslator,
    OpenAITranslator,
    Translator,
    anthropic_request,
    gemini_request,
    openai_request,
)


def as_dict(event: Any) -> Any:
    """SDK events are pydantic models; dump them back to the wire's field names."""
    return event.model_dump(mode="json", exclude_none=True)


def timeout(options: ChatOptions) -> dict[str, float]:
    """Pass a per-request timeout only when the caller set one."""
    return {"timeout": options["timeout"]} if "timeout" in options else {}


def translate(stream: Iterable[Any], translator: Translator) -> Iterator[ChatChunk]:
    for event in stream:
        yield from translator.feed(as_dict(event))
    yield translator.finish()


class SdkBase:
    id = "base"
    supports_structured_output = False
    supports_prompt_caching = True
    supports_tools = False

    def get_model_id(self, alias: str) -> str:
        return resolve_model(self.id, alias)

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        raise NotImplementedError

    def chat(self, messages: list[Message], options: ChatOptions | None = None) -> ChatResult:
        return collect(self.stream_chat(messages, options))


# region sdk-anthropic
class AnthropicSdkProvider(SdkBase):
    id = "anthropic"
    supports_structured_output = True
    supports_tools = True

    def __init__(self, client: anthropic.Anthropic) -> None:
        self.client = client

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        options = options or {}
        body, model, dropped = anthropic_request(messages, options)
        create: Any = self.client.messages.create
        stream = create(**body, **timeout(options))
        return translate(stream, AnthropicTranslator(model, dropped))


# endregion sdk-anthropic


# region sdk-openai
class OpenAISdkProvider(SdkBase):
    id = "openai"
    supports_structured_output = True
    supports_tools = True

    def __init__(self, client: openai.OpenAI, store: bool = False) -> None:
        self.client = client
        self.store = store

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        options = options or {}
        body, model, dropped = openai_request(messages, options, self.store)
        create: Any = self.client.responses.create
        stream = create(**body, **timeout(options))
        return translate(stream, OpenAITranslator(model, dropped))


# endregion sdk-openai


# region sdk-gemini
class GeminiSdkProvider(SdkBase):
    id = "gemini"

    def __init__(self, client: genai.Client, store: bool = False) -> None:
        self.client = client
        self.store = store

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        options = options or {}
        body, model, dropped = gemini_request(messages, options, self.store)
        create: Any = self.client.interactions.create
        stream = create(**body, **timeout(options))
        return translate(stream, GeminiTranslator(model, dropped))


# endregion sdk-gemini
