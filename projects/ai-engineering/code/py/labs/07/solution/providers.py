"""Lab 07 solution, steps 2 to 4 and 6: the provider layer by hand, plus LangChain.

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
    check_tool_choice,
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


# region anthropic-build
def anthropic_request(messages: list[Message], options: ChatOptions) -> Built:
    model = resolve_model("anthropic", options.get("model", "default"))
    check_tool_choice(model, options)
    settings = accepted_settings(model, options)
    system, turns = split(messages)
    body: Json = {
        "model": model,
        "max_tokens": options.get("maxTokens", 1024),
        "stream": True,
        "messages": turns,
    }
    if system:
        body["system"] = system
    config: Json = {}
    if "reasoningEffort" in settings:
        config["effort"] = settings["reasoningEffort"]
    if "structuredOutput" in options:
        config["format"] = {"type": "json_schema", "schema": options["structuredOutput"]["schema"]}
    if config:
        body["output_config"] = config
    if options.get("tools"):
        body["tools"] = [
            {"name": t["name"], "description": t["description"], "input_schema": t["parameters"]}
            for t in options.get("tools", [])
        ]
    if "toolChoice" in options:
        choice = options["toolChoice"]
        if isinstance(choice, dict):
            body["tool_choice"] = {"type": "tool", "name": choice["name"]}
        else:
            body["tool_choice"] = {"type": "any" if choice == "required" else choice}
    # Automatic caching: one top-level marker; the API places and moves the breakpoint.
    if "promptCacheKey" in options:
        body["cache_control"] = {"type": "ephemeral"}
    # The Messages API keeps no conversation, so it has no field for an earlier response.
    unsent = ["previousResponseId"] if options.get("previousResponseId") else []
    return Built(body, model, [*settings["dropped"], *unsent])


# endregion anthropic-build


# region anthropic-translate
class AnthropicTranslator:
    def __init__(self, model: str, dropped: list[str]) -> None:
        self.model, self.dropped = model, dropped
        self.usage = empty_usage()
        self.tools: dict[int, dict[str, str]] = {}
        self.response_id: str | None = None
        self.stop = ""

    def feed(self, data: Any) -> list[ChatChunk]:
        if data == "[DONE]":
            return []
        kind = data.get("type")
        if kind == "message_start":
            self.response_id = data["message"]["id"]
            u = data["message"]["usage"]
            self.usage["cacheReadTokens"] = u.get("cache_read_input_tokens") or 0
            self.usage["cacheWriteTokens"] = u.get("cache_creation_input_tokens") or 0
            # input_tokens counts only what follows the last cache breakpoint.
            self.usage["inputTokens"] = (
                u["input_tokens"] + self.usage["cacheReadTokens"] + self.usage["cacheWriteTokens"]
            )
        elif kind == "content_block_start" and data["content_block"]["type"] == "tool_use":
            block = data["content_block"]
            self.tools[data["index"]] = {"id": block["id"], "name": block["name"], "arguments": ""}
        elif kind == "content_block_delta":
            delta = data["delta"]
            if delta["type"] == "text_delta":
                return [{"type": "text", "text": delta["text"]}]
            if data["index"] in self.tools and delta["type"] == "input_json_delta":
                self.tools[data["index"]]["arguments"] += delta["partial_json"]
        elif kind == "content_block_stop" and data["index"] in self.tools:
            # A cut-off call closes its block too: run it only if the stop reason is tool_use.
            tool = self.tools.pop(data["index"])
            return [{"type": "tool_call", "id": tool["id"], "name": tool["name"], "arguments": tool["arguments"] or "{}"}]
        elif kind == "message_delta":
            self.stop = data["delta"].get("stop_reason") or self.stop
            self.usage["outputTokens"] = data["usage"]["output_tokens"]  # cumulative
        elif kind == "error":
            raise ProviderError(data["error"]["message"], 200, data["error"]["type"])
        # ping, thinking blocks and unknown event types are ignored on purpose.
        return []

    def finish(self) -> ChatChunk:
        return done("anthropic", self.stop, self.usage, self.model, self.dropped, self.response_id)


# endregion anthropic-translate

# ---------------------------------------------------------------- OpenAI Responses


def openai_request(messages: list[Message], options: ChatOptions, store: bool = False) -> Built:
    model = resolve_model("openai", options.get("model", "default"))
    check_tool_choice(model, options)
    settings = accepted_settings(model, options)
    system, turns = split(messages)
    previous = options.get("previousResponseId")
    body: Json = {
        "model": model,
        "stream": True,
        "store": store,  # previous_response_id only works if that response was stored
        # With server-side state, send only the new turn: the server has the rest.
        "input": turns[-1:] if previous else turns,
    }
    if system:
        body["instructions"] = system  # instructions never carry over: resend each time
    if previous:
        body["previous_response_id"] = previous
    if "maxTokens" in options:
        body["max_output_tokens"] = options["maxTokens"]
    if "temperature" in settings:
        body["temperature"] = settings["temperature"]
    if "topP" in settings:
        body["top_p"] = settings["topP"]
    if "reasoningEffort" in settings:
        body["reasoning"] = {"effort": settings["reasoningEffort"]}
    if "structuredOutput" in options:
        schema = options["structuredOutput"]
        body["text"] = {
            "format": {"type": "json_schema", "name": schema["name"], "schema": schema["schema"], "strict": True}
        }
    if options.get("tools"):
        body["tools"] = [
            {"type": "function", "name": t["name"], "description": t["description"], "parameters": t["parameters"]}
            for t in options.get("tools", [])
        ]
    if "toolChoice" in options:
        choice = options["toolChoice"]
        body["tool_choice"] = {"type": "function", "name": choice["name"]} if isinstance(choice, dict) else choice
    if "promptCacheKey" in options:
        body["prompt_cache_key"] = options["promptCacheKey"]
    return Built(body, model, settings["dropped"])


class OpenAITranslator:
    def __init__(self, model: str, dropped: list[str]) -> None:
        self.model, self.dropped = model, dropped
        self.usage = empty_usage()
        self.calls: dict[str, dict[str, str]] = {}
        self.response_id: str | None = None
        self.stop = ""
        self.called_tools = False

    def feed(self, data: Any) -> list[ChatChunk]:
        if data == "[DONE]":
            return []
        kind = data.get("type")
        if kind == "response.created":
            self.response_id = data["response"]["id"]
        elif kind == "response.output_text.delta":
            return [{"type": "text", "text": data["delta"]}]
        elif kind == "response.output_item.added" and data["item"]["type"] == "function_call":
            self.calls[data["item"]["id"]] = {"id": data["item"]["call_id"], "name": data["item"]["name"]}
        elif kind == "response.function_call_arguments.done" and data["item_id"] in self.calls:
            self.called_tools = True
            call = self.calls[data["item_id"]]
            return [{"type": "tool_call", "id": call["id"], "name": call["name"], "arguments": data["arguments"]}]
        elif kind in ("response.completed", "response.incomplete", "response.failed"):
            r = obj(data["response"])
            reason = obj(r.get("incomplete_details")).get("reason", "incomplete")
            self.stop = str(reason if r["status"] == "incomplete" else r["status"])
            if counts := obj(r.get("usage")):
                self.usage["inputTokens"] = counts["input_tokens"]  # includes cached tokens
                self.usage["outputTokens"] = counts["output_tokens"]
                details = obj(counts.get("input_tokens_details"))
                self.usage["cacheReadTokens"] = details.get("cached_tokens") or 0
                self.usage["cacheWriteTokens"] = details.get("cache_write_tokens") or 0
        elif kind == "error":
            # Responses stream errors carry code and message at the top level.
            raise ProviderError(str(data.get("message") or "stream error"), 200, str(data.get("code") or "error"))
        return []

    def finish(self) -> ChatChunk:
        # A completed response that called functions ends in tool_calls, not stop.
        override: StopReason | None = "tool_calls" if self.called_tools and self.stop == "completed" else None
        return done("openai", self.stop, self.usage, self.model, self.dropped, self.response_id, override)


# ---------------------------------------------------------------- Gemini Interactions


def gemini_request(messages: list[Message], options: ChatOptions, store: bool = False) -> Built:
    # The Interactions reference names response_format, but its sub-fields could not be
    # confirmed (19 Nov 2026), and its function-tool shape was not checked: refuse both.
    refuse("gemini", options, schema=False, tools=False)
    model = resolve_model("gemini", options.get("model", "default"))
    settings = accepted_settings(model, options)
    system, turns = split(messages)
    body: Json = {"model": model, "stream": True, "store": store}
    previous = options.get("previousResponseId")
    if previous:
        # Server-side state: send only the new message.
        body["previous_interaction_id"] = previous
        body["input"] = turns[-1]["content"] if turns else ""
    elif len(turns) == 1:
        body["input"] = turns[0]["content"]
    else:
        # The step format for a client-held history could not be confirmed, so earlier
        # turns are written out as a labelled transcript in one text input.
        body["input"] = "\n\n".join(
            f"{'User' if t['role'] == 'user' else 'Assistant'}: {t['content']}" for t in turns
        )
    if system:
        body["system_instruction"] = system
    config: Json = {}
    if "maxTokens" in options:
        config["max_output_tokens"] = options["maxTokens"]
    if "reasoningEffort" in settings:
        config["thinking_level"] = settings["reasoningEffort"]
    if config:
        body["generation_config"] = config
    return Built(body, model, settings["dropped"])


class GeminiTranslator:
    def __init__(self, model: str, dropped: list[str]) -> None:
        self.model, self.dropped = model, dropped
        self.usage = empty_usage()
        self.output_steps: set[int] = set()
        self.response_id: str | None = None
        self.stop = ""

    def feed(self, data: Any) -> list[ChatChunk]:
        if data == "[DONE]":
            return []
        kind = data.get("event_type")
        if kind == "interaction.created":
            self.response_id = data["interaction"]["id"]
        elif kind == "step.start" and data["step"]["type"] == "model_output":
            self.output_steps.add(data["index"])
        elif kind == "step.delta" and data["index"] in self.output_steps and data["delta"]["type"] == "text":
            return [{"type": "text", "text": data["delta"]["text"]}]
        elif kind == "interaction.completed":
            self.stop = str(data["interaction"]["status"])
            counts = obj(data["interaction"].get("usage"))
            self.usage["inputTokens"] = counts.get("total_input_tokens") or 0
            # Thinking tokens are counted apart and billed as output.
            self.usage["outputTokens"] = (counts.get("total_output_tokens") or 0) + (
                counts.get("total_thought_tokens") or 0
            )
            self.usage["cacheReadTokens"] = counts.get("total_cached_tokens") or 0
        elif kind == "error":
            error = obj(data.get("error"))
            raise ProviderError(str(error.get("message", "stream error")), 200, str(error.get("code", "error")))
        return []

    def finish(self) -> ChatChunk:
        return done("gemini", self.stop, self.usage, self.model, self.dropped, self.response_id)


# ---------------------------------------------------------------- OpenAI-compatible


# region compatible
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


# endregion compatible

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


# region anthropic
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


# endregion anthropic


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

# region langchain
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

    def _dropped(self, options: ChatOptions) -> list[str]:
        """The built model has its own settings: none is passed on to it."""
        ours = options.get("model") in ("default", self.model_id)
        return [key for key in options if not (key == "model" and ours)]

    def _stream(self, messages: list[Message], options: ChatOptions) -> Iterator[ChatChunk]:
        usage = empty_usage()
        stop = ""
        for chunk in self.model.stream([{"role": m["role"], "content": m["content"]} for m in messages]):
            text = str(chunk.text)
            if text:
                yield {"type": "text", "text": text}
            meta = obj(chunk.response_metadata)
            reason = meta.get("stop_reason") or meta.get("finish_reason")
            if isinstance(reason, str):
                stop = reason
            # Chunks add up: input usually arrives on the first, output on the last.
            tokens = obj(chunk.usage_metadata)
            usage["inputTokens"] += tokens.get("input_tokens", 0)
            usage["outputTokens"] += tokens.get("output_tokens", 0)
        # A model that reports no reason (LangChain's fake models, some packages) finished
        # its stream without an error: call it stop, but say the reason was unreported.
        common: StopReason = LANGCHAIN_STOPS.get(stop.lower(), "error") if stop else "stop"
        yield {
            "type": "done",
            "result": {
                "text": "",
                "toolCalls": [],
                "stopReason": common,
                "providerStopReason": stop or "unreported",
                "usage": usage,
                "model": self.model_id,
                "droppedSettings": self._dropped(options),
            },
        }

    def chat(self, messages: list[Message], options: ChatOptions | None = None) -> ChatResult:
        return collect(self.stream_chat(messages, options))


# endregion langchain
