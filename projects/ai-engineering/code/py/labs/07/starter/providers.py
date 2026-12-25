"""Lab 07 starter, steps 2 to 4 and 6: the provider layer by hand, plus LangChain.

Implement the functions and classes marked step 2, 3, 4 and the LangChain step 6.
The OpenAI-compatible builder and translator are finished: read them first.

Each API gets two small pieces that the SDK step (sdk.py) reuses unchanged:
- a request builder: messages + options -> the API's JSON body, the pinned model and the
  dropped settings (and it raises for options the provider cannot honour);
- a translator: feed it each parsed event (a dict), it returns the common chunks; at the
  end, finish() returns the one "done" chunk.
The by-hand providers below add only transport: POST, status check, SSE parsing.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any, NamedTuple, Protocol, cast

from chatkit import (
    ChatChunk,
    ChatOptions,
    ChatResult,
    LangChainLike,
    Message,
    ProviderError,
    StopReason,
    Transport,
    Usage,
    accepted_settings,
    api_key,
    collect,
    common_stop,
    empty_usage,
    parse_sse,
    read_all,
    resolve_model,
    transport_from_env,
)

Json = dict[str, Any]


def obj(value: Any) -> Json:
    """A JSON object, or an empty one when the field is missing or null."""
    return cast(Json, value) if isinstance(value, dict) else {}


class Built(NamedTuple):
    body: Json
    model: str
    dropped: list[str]


class Translator(Protocol):
    def feed(self, data: Any) -> list[ChatChunk]: ...
    def finish(self) -> ChatChunk: ...


def todo(step: str) -> NotImplementedError:
    return NotImplementedError(f"not implemented yet: Lab 07 {step}")


def events(
    transport: Transport, url: str, headers: dict[str, str], body: Json, timeout: float | None
) -> Iterator[Any]:
    """POST, fail loudly on a non-2xx status, and yield parsed JSON events ("[DONE]" as is)."""
    request: Any = {"url": url, "headers": headers, "body": body}
    if timeout is not None:
        request["timeout"] = timeout
    response = transport(request)
    if not 200 <= response["status"] < 300:
        text = read_all(response["body"])[:300]
        raise ProviderError(f"HTTP {response['status']}: {text}", response["status"], "http_error")
    for sse in parse_sse(response["body"]):
        yield "[DONE]" if sse["data"] == "[DONE]" else json.loads(sse["data"])


def split(messages: list[Message]) -> tuple[str, list[Message]]:
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    return system, [m for m in messages if m["role"] != "system"]


def refuse(provider: str, options: ChatOptions, *, schema: bool, tools: bool) -> None:
    if "structuredOutput" in options and not schema:
        raise ValueError(f"{provider}: structured output is not supported by this provider")
    if (options.get("tools") or "toolChoice" in options) and not tools:
        raise ValueError(f"{provider}: tools are not supported by this provider")


def done(
    provider: str,
    stop: str,
    usage: Usage,
    model: str,
    dropped: list[str],
    response_id: str | None,
    override: StopReason | None = None,
) -> ChatChunk:
    result: ChatResult = {
        "text": "",
        "toolCalls": [],
        "stopReason": override or common_stop(provider, stop),
        "providerStopReason": stop,
        "usage": usage,
        "model": model,
        "droppedSettings": dropped,
    }
    if response_id is not None:
        result["responseId"] = response_id
    return {"type": "done", "result": result}


# ---------------------------------------------------------------- Claude Messages

# The Messages API keeps no conversation: name previousResponseId in dropped when the
# caller gives one, as compatible_request does below.

def anthropic_request(messages: list[Message], options: ChatOptions) -> Built:
    raise todo("step 2: anthropic_request")



class AnthropicTranslator:
    def __init__(self, model: str, dropped: list[str]) -> None:
        self.model, self.dropped = model, dropped

    def feed(self, data: Any) -> list[ChatChunk]:
        raise todo("step 2: AnthropicTranslator")

    def finish(self) -> ChatChunk:
        raise todo("step 2: AnthropicTranslator")


# ---------------------------------------------------------------- OpenAI Responses


def openai_request(messages: list[Message], options: ChatOptions, store: bool = False) -> Built:
    raise todo("step 3: openai_request")


class OpenAITranslator:
    def __init__(self, model: str, dropped: list[str]) -> None:
        self.model, self.dropped = model, dropped

    def feed(self, data: Any) -> list[ChatChunk]:
        raise todo("step 3: OpenAITranslator")

    def finish(self) -> ChatChunk:
        raise todo("step 3: OpenAITranslator")


# ---------------------------------------------------------------- Gemini Interactions


def gemini_request(messages: list[Message], options: ChatOptions, store: bool = False) -> Built:
    raise todo("step 4: gemini_request")


class GeminiTranslator:
    def __init__(self, model: str, dropped: list[str]) -> None:
        self.model, self.dropped = model, dropped

    def feed(self, data: Any) -> list[ChatChunk]:
        raise todo("step 4: GeminiTranslator")

    def finish(self) -> ChatChunk:
        raise todo("step 4: GeminiTranslator")


# ---------------------------------------------------------------- OpenAI-compatible


def compatible_request(messages: list[Message], options: ChatOptions, model: str) -> Built:
    # Ollama documents tools but not tool_choice, and the streamed tool-call delta format
    # was not checked: refuse tools rather than half-support them.
    refuse("compatible", options, schema=False, tools=False)
    settings = accepted_settings(model, options)
    # include_usage adds a last chunk with empty choices and the usage counts.
    body: Json = {"model": model, "stream": True, "stream_options": {"include_usage": True}, "messages": messages}
    if "maxTokens" in options:
        body["max_tokens"] = options["maxTokens"]
    if "temperature" in settings:
        body["temperature"] = settings["temperature"]
    if "topP" in settings:
        body["top_p"] = settings["topP"]
    # Neither is sent: Chat Completions takes the whole history each time, and not every
    # compatible server knows a cache key.
    unsent = [name for name in ("promptCacheKey", "previousResponseId") if options.get(name)]
    return Built(body, model, [*settings["dropped"], *unsent])


class CompatibleTranslator:
    def __init__(self, model: str, dropped: list[str]) -> None:
        self.model, self.dropped = model, dropped
        self.usage = empty_usage()
        self.stop = ""

    def feed(self, data: Any) -> list[ChatChunk]:
        if data == "[DONE]":
            return []
        if counts := obj(data.get("usage")):
            self.usage["inputTokens"] = counts.get("prompt_tokens") or 0
            self.usage["outputTokens"] = counts.get("completion_tokens") or 0
        choices = data.get("choices") or [None]
        choice = obj(choices[0])
        if choice.get("finish_reason"):
            self.stop = str(choice["finish_reason"])
        content = obj(choice.get("delta")).get("content")
        return [{"type": "text", "text": str(content)}] if content else []

    def finish(self) -> ChatChunk:
        return done("compatible", self.stop, self.usage, self.model, self.dropped, None)


# ---------------------------------------------------------------- the by-hand providers


class Base:
    """transport: RecordedTransport(...) offline; left out, it needs LIVE=1.
    api_key: left out with a recorded transport, a placeholder is sent; live, it is read
    from the provider's environment variable.
    store: keep responses on the provider's servers so a later turn can chain to them
    (OpenAI, Gemini). Off by default: nothing is kept unless you opt in."""

    id = "base"
    supports_structured_output = False
    supports_prompt_caching = False
    supports_tools = False

    def __init__(
        self,
        transport: Transport | None = None,
        api_key: str | None = None,
        base_url: str | None = None,
        store: bool = False,
    ) -> None:
        self.recorded = transport is not None
        self.transport = transport or transport_from_env()
        self.key_value = api_key
        self.base_url = base_url
        self.store = store

    def get_model_id(self, alias: str) -> str:
        return resolve_model(self.id, alias)

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        raise NotImplementedError

    def chat(self, messages: list[Message], options: ChatOptions | None = None) -> ChatResult:
        return collect(self.stream_chat(messages, options))

    def key(self, name: str) -> str:
        """Never read the environment for a recorded run: send a placeholder instead."""
        if self.key_value:
            return self.key_value
        return "recorded-placeholder" if self.recorded else api_key(name)

    def run(
        self, url: str, headers: dict[str, str], built: Built, translator: Translator, options: ChatOptions
    ) -> Iterator[ChatChunk]:
        for data in events(self.transport, url, headers, built.body, options.get("timeout")):
            yield from translator.feed(data)
        yield translator.finish()


class AnthropicProvider(Base):
    id = "anthropic"
    supports_structured_output = True
    supports_prompt_caching = True
    supports_tools = True

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        options = options or {}
        built = anthropic_request(messages, options)  # raises here, before any request
        headers = {"x-api-key": self.key("ANTHROPIC_API_KEY"), "anthropic-version": "2026-10-21"}
        translator = AnthropicTranslator(built.model, built.dropped)
        return self.run("https://api.anthropic.com/v1/messages", headers, built, translator, options)



class OpenAIProvider(Base):
    id = "openai"
    supports_structured_output = True
    supports_prompt_caching = True
    supports_tools = True

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        options = options or {}
        built = openai_request(messages, options, self.store)
        headers = {"authorization": f"Bearer {self.key('OPENAI_API_KEY')}"}
        url = f"{self.base_url or 'https://api.openai.com/v1'}/responses"
        return self.run(url, headers, built, OpenAITranslator(built.model, built.dropped), options)


class GeminiProvider(Base):
    id = "gemini"
    supports_prompt_caching = True  # implicit: nothing to send

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        options = options or {}
        built = gemini_request(messages, options, self.store)
        headers = {"x-goog-api-key": self.key("GEMINI_API_KEY")}
        url = "https://generativelanguage.googleapis.com/v1beta/interactions"
        return self.run(url, headers, built, GeminiTranslator(built.model, built.dropped), options)


class CompatibleProvider(Base):
    """Any server that speaks OpenAI Chat Completions: Ollama, vLLM, OpenRouter, ..."""

    id = "compatible"

    def get_model_id(self, alias: str) -> str:
        # An open model server hosts whatever you pulled: unknown IDs pass through.
        try:
            return resolve_model(self.id, alias)
        except ValueError:
            return alias

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        options = options or {}
        built = compatible_request(messages, options, self.get_model_id(options.get("model", "default")))
        # Ollama ignores the key but client libraries insist on one.
        headers = {"authorization": f"Bearer {self.key_value or 'ollama'}"}
        url = f"{self.base_url or 'http://localhost:11434/v1'}/chat/completions"
        return self.run(url, headers, built, CompatibleTranslator(built.model, built.dropped), options)


# ---------------------------------------------------------------- LangChain

# finish_reason / stop_reason values from LangChain provider packages, lower-cased.
LANGCHAIN_STOPS: dict[str, StopReason] = {
    "end_turn": "stop",
    "stop_sequence": "stop",
    "stop": "stop",
    "max_tokens": "length",
    "length": "length",
    "tool_use": "tool_calls",
    "tool_calls": "tool_calls",
    "refusal": "content_filter",
    "content_filter": "content_filter",
    # Gemini's FinishReason values, as langchain-google reports them.
    "safety": "content_filter",
    "recitation": "content_filter",
    "blocklist": "content_filter",
    "prohibited_content": "content_filter",
    "spii": "content_filter",
}


class LangChainProvider:
    """Wrap any LangChain chat model so it looks like every other Provider."""

    supports_structured_output = False  # use the model's with_structured_output instead
    supports_prompt_caching = False
    supports_tools = False  # use the model's bind_tools instead

    def __init__(
        self, model: LangChainLike, id: str = "langchain", model_id: str = "langchain-model"
    ) -> None:
        self.model = model
        self.id = id
        self.model_id = model_id

    def get_model_id(self, alias: str) -> str:
        if alias != "default":
            raise ValueError("a LangChain model is chosen when you build it")
        return self.model_id

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        refuse("langchain", options or {}, schema=False, tools=False)
        return self._stream(messages, options or {})

    def _stream(self, messages: list[Message], options: ChatOptions) -> Iterator[ChatChunk]:
        """Step 6: pass role/content dicts to self.model.stream(...), yield each
        chunk's text, map response_metadata stop_reason/finish_reason with
        LANGCHAIN_STOPS (lower-cased), and add up usage_metadata. Name every setting
        that the caller gave in droppedSettings: the built model has its own. A model
        that is "default" or self.model_id is not dropped."""
        raise todo("step 6: LangChainProvider")

    def chat(self, messages: list[Message], options: ChatOptions | None = None) -> ChatResult:
        return collect(self.stream_chat(messages, options))


