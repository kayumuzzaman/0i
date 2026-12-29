"""Live mode: one switch between the recordings and a free local model.

Every lab and project from Chapter 10 on runs offline by default, from recorded
answers. Set ``LIVE=1`` and the same code asks a real model instead: any server
that speaks OpenAI's Chat Completions API, by default Ollama on this machine.

    LIVE=1                      ask a model instead of replaying a recording
    LIVE_BASE_URL               default http://localhost:11434/v1 (Ollama)
    LIVE_MODEL                  default llama3.2
    LIVE_API_KEY                default "ollama" (Ollama ignores it; clients must send one)
    LIVE_TIMEOUT                default 120: seconds to wait for one answer
    LIVE_MAX_TOKENS             default unset: a cap on the tokens of each answer

The switch is :func:`provider_from_env`. It returns Chapter 7's ``Provider``
contract either way, so the code that calls it cannot tell which one it got:

- offline (``LIVE`` unset): the recorded provider you pass in, unchanged;
- live (``LIVE=1``): a :class:`LiveProvider` pointed at ``LIVE_BASE_URL``.

Two adapters put the same live model behind the seams the agent chapters use:
:class:`LiveAgentProvider` (``generate_next``, like ``shared.agents``'
``MockAgentProvider``) and :class:`LiveResponsesSeam` (``responses.create``).

**Tests stay offline.** While pytest is running, ``LIVE=1`` in the shell is
ignored, so a suite never calls a model by accident. Set ``LIVE_IN_TESTS=1`` as
well to override that on purpose.

The HTTP is the standard library's ``urllib``: live mode adds no dependency.
The TypeScript twin is ``code/ts/shared/live/index.ts``.
"""

from __future__ import annotations

import json
import math
import os
import sys
import urllib.error
import urllib.request
from collections.abc import Iterator, Mapping
from typing import Any, TypedDict, cast

from shared.agents import (
    AgentMessage,
    ResponsesItem,
    ToolDefinition,
    from_responses_items,
    to_responses_items,
)

DEFAULT_BASE_URL = "http://localhost:11434/v1"
DEFAULT_MODEL = "llama3.2"
DEFAULT_API_KEY = "ollama"
DEFAULT_TIMEOUT = 120.0

#: What a recorded run says when it has no recording for a request.
NO_RECORDING_HINT = "run with LIVE=1 against a local model (see Run the code)"

Json = dict[str, Any]


class LiveConfig(TypedDict):
    baseUrl: str
    model: str
    apiKey: str


class LiveError(Exception):
    """The live model could not be reached, or answered with something unusable."""

    def __init__(self, message: str, status: int = 0) -> None:
        super().__init__(message)
        self.status = status


def _environment(env: Mapping[str, str] | None) -> tuple[Mapping[str, str], bool]:
    """The environment to read, and whether it is the real process environment."""
    return (os.environ, True) if env is None else (env, False)


def under_test(env: Mapping[str, str] | None = None) -> bool:
    """True while a test runner is running this process (pytest, or vitest's twin)."""
    source, real = _environment(env)
    if not real:
        return False
    return "PYTEST_CURRENT_TEST" in source or "pytest" in sys.modules


def is_live(env: Mapping[str, str] | None = None) -> bool:
    """``LIVE=1`` and not inside a test run (unless ``LIVE_IN_TESTS=1``)."""
    source, _ = _environment(env)
    if source.get("LIVE") != "1":
        return False
    return not under_test(env) or source.get("LIVE_IN_TESTS") == "1"


def _positive(source: Mapping[str, str], name: str) -> float | None:
    """A positive number from the environment, ``None`` when unset or empty."""
    raw = source.get(name)
    if not raw:
        return None
    try:
        value = float(raw)
    except ValueError:
        raise LiveError(f"{name} must be a positive number, not {raw!r}") from None
    if not math.isfinite(value) or value <= 0:
        raise LiveError(f"{name} must be a positive number, not {raw!r}")
    return value


def live_timeout(env: Mapping[str, str] | None = None) -> float:
    """Seconds to wait for one answer: ``LIVE_TIMEOUT``, else 120.

    A small model on a laptop CPU can take longer than that for a long prompt.
    """
    source, _ = _environment(env)
    return _positive(source, "LIVE_TIMEOUT") or DEFAULT_TIMEOUT


def live_max_tokens(env: Mapping[str, str] | None = None) -> int | None:
    """``LIVE_MAX_TOKENS``: a cap on each answer's tokens, or ``None`` for no cap."""
    source, _ = _environment(env)
    value = _positive(source, "LIVE_MAX_TOKENS")
    return None if value is None else max(1, int(value))


def live_config(env: Mapping[str, str] | None = None) -> LiveConfig:
    """The endpoint, model and key a live run uses."""
    source, _ = _environment(env)
    return {
        "baseUrl": (source.get("LIVE_BASE_URL") or DEFAULT_BASE_URL).rstrip("/"),
        "model": source.get("LIVE_MODEL") or DEFAULT_MODEL,
        "apiKey": source.get("LIVE_API_KEY") or DEFAULT_API_KEY,
    }


# ---------------------------------------------------------------- the live provider


def _stop_reason(finish: str) -> str:
    return {
        "stop": "stop",
        "length": "length",
        "tool_calls": "tool_calls",
        "content_filter": "content_filter",
    }.get(finish, "error")


class LiveProvider:
    """Chapter 7's ``Provider`` over an OpenAI-compatible ``/chat/completions``.

    One request per call, with ``stream: false``: the answer arrives whole, and
    :meth:`stream_chat` yields it as one text chunk, the tool calls, then the
    one ``done`` chunk the contract promises. Structured output is sent as
    ``response_format`` with a JSON schema, and tools in the Chat Completions
    shape. ``toolChoice`` is not sent, because Ollama's compatibility page
    lists it as unsupported; it is named in ``droppedSettings`` instead.
    """

    id = "live"
    supports_structured_output = True
    supports_prompt_caching = False
    supports_tools = True

    def __init__(
        self,
        base_url: str = DEFAULT_BASE_URL,
        model: str = DEFAULT_MODEL,
        api_key: str = DEFAULT_API_KEY,
        timeout: float = DEFAULT_TIMEOUT,
        max_tokens: int | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.api_key = api_key
        self.timeout = timeout
        #: ``LIVE_MAX_TOKENS``: no answer is longer, whatever the caller asked for.
        self.max_tokens = max_tokens
        #: Every request body sent, so a caller can see what the model was asked.
        self.requests: list[Json] = []

    def get_model_id(self, alias: str) -> str:
        """Every alias means the one model the live run was started with."""
        return self.model

    def request_body(
        self, messages: list[Json], options: Mapping[str, Any] | None = None
    ) -> tuple[Json, list[str]]:
        """The JSON body for one request, and the settings left out of it."""
        opts = dict(options or {})
        body: Json = {"model": self.model, "messages": messages, "stream": False}
        dropped: list[str] = []
        if "maxTokens" in opts:
            body["max_tokens"] = opts["maxTokens"]
        cap = self.max_tokens
        if cap is not None:
            body["max_tokens"] = min(body.get("max_tokens", cap), cap)
        if "temperature" in opts:
            body["temperature"] = opts["temperature"]
        if "topP" in opts:
            body["top_p"] = opts["topP"]
        structured = opts.get("structuredOutput")
        if structured:
            body["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": structured["name"],
                    "schema": structured["schema"],
                    "strict": True,
                },
            }
        tools = opts.get("tools")
        if tools:
            body["tools"] = [
                {
                    "type": "function",
                    "function": {
                        "name": t["name"],
                        "description": t["description"],
                        "parameters": t["parameters"],
                    },
                }
                for t in tools
            ]
        for name in ("toolChoice", "reasoningEffort", "promptCacheKey", "previousResponseId"):
            if name in opts:
                dropped.append(name)
        if "model" in opts and opts["model"] != self.model:
            dropped.append("model")
        return body, dropped

    def post(self, body: Json, timeout: float | None = None) -> Json:
        """POST one body and return the parsed JSON answer, or raise LiveError."""
        self.requests.append(body)
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(body).encode("utf-8"),
            headers={
                "content-type": "application/json",
                "authorization": f"Bearer {self.api_key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout or self.timeout) as response:
                text = response.read().decode("utf-8")
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", "replace")[:300]
            raise LiveError(f"HTTP {error.code} from {self.base_url}: {detail}", error.code) from error
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise LiveError(
                f"cannot reach the live model at {self.base_url} ({error}). Is Ollama "
                f"running (ollama serve) and the model pulled (ollama pull {self.model})?"
            ) from error
        try:
            answer = json.loads(text)
        except json.JSONDecodeError as error:
            raise LiveError(f"the live endpoint did not answer with JSON: {text[:200]}") from error
        if not isinstance(answer, dict):
            raise LiveError("the live endpoint's answer is not a JSON object")
        return cast(Json, answer)

    def complete(
        self, messages: list[Json], options: Mapping[str, Any] | None = None
    ) -> Json:
        """Send wire messages (any Chat Completions role) and return a ChatResult."""
        body, dropped = self.request_body(messages, options)
        answer = self.post(body, (options or {}).get("timeout"))
        if "error" in answer:
            raise LiveError(f"the live model reported an error: {json.dumps(answer['error'])[:300]}")
        choices = answer.get("choices")
        if not isinstance(choices, list) or not choices:
            raise LiveError("the live answer has no choices")
        choice = cast(Json, choices[0])
        message = cast(Json, choice.get("message") or {})
        calls: list[Json] = []
        for raw in cast(list[Json], message.get("tool_calls") or []):
            function = cast(Json, raw.get("function") or {})
            arguments: Any = function.get("arguments", "{}")
            calls.append(
                {
                    "id": str(raw.get("id") or f"call_{len(calls)}"),
                    "name": str(function.get("name", "")),
                    "arguments": arguments if isinstance(arguments, str) else json.dumps(arguments),
                }
            )
        finish = str(choice.get("finish_reason") or "")
        usage = cast(Json, answer.get("usage") or {})
        return {
            "text": message.get("content") or "",
            "toolCalls": calls,
            "stopReason": "tool_calls" if calls else _stop_reason(finish),
            "providerStopReason": finish,
            "usage": {
                "inputTokens": int(usage.get("prompt_tokens") or 0),
                "outputTokens": int(usage.get("completion_tokens") or 0),
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
            },
            "model": str(answer.get("model") or self.model),
            "droppedSettings": dropped,
        }

    def stream_chat(
        self, messages: list[Any], options: Any = None
    ) -> Iterator[Any]:
        result = self.complete([dict(m) for m in messages], options)
        if result["text"]:
            yield {"type": "text", "text": result["text"]}
        for call in result["toolCalls"]:
            yield {"type": "tool_call", **call}
        yield {"type": "done", "result": result}

    def chat(self, messages: list[Any], options: Any = None) -> Any:
        return self.complete([dict(m) for m in messages], options)


def live_provider(env: Mapping[str, str] | None = None) -> LiveProvider | None:
    """The live provider when live mode is on, else ``None``."""
    if not is_live(env):
        return None
    config = live_config(env)
    return LiveProvider(
        config["baseUrl"],
        config["model"],
        config["apiKey"],
        live_timeout(env),
        live_max_tokens(env),
    )


def provider_from_env(recorded: Any = None, env: Mapping[str, str] | None = None) -> Any:
    """The switch: a live provider with ``LIVE=1``, else the recorded one.

    ``recorded`` is returned unchanged offline, so offline behaviour is exactly
    what it was before the switch existed. Offline with nothing recorded is an
    error that says how to go live.
    """
    live = live_provider(env)
    if live is not None:
        return live
    if recorded is None:
        raise LiveError(f"offline by default and nothing is recorded here: {NO_RECORDING_HINT}")
    return recorded


# ---------------------------------------------------------------- small helpers


def chat_text(
    provider: Any, prompt: str, system: str | None = None, options: Mapping[str, Any] | None = None
) -> str:
    """Ask once and return the answer's text."""
    messages: list[Json] = []
    if system:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt})
    return str(provider.chat(messages, dict(options or {}))["text"])


def parse_json_reply(text: str) -> Any:
    """Parse a JSON answer, allowing the Markdown fence small models often add."""
    body = text.strip()
    if body.startswith("```"):
        body = body.split("\n", 1)[1] if "\n" in body else ""
        body = body.rsplit("```", 1)[0]
    try:
        return json.loads(body)
    except json.JSONDecodeError as error:
        raise LiveError(f"the live model did not answer with JSON: {text[:200]}") from error


# ---------------------------------------------------------------- agent adapters


def to_chat_messages(history: list[AgentMessage]) -> list[Json]:
    """The shared agent layer's messages in Chat Completions' wire shape."""
    wire: list[Json] = []
    for message in history:
        role = message.get("role", "user")
        if role == "tool" or "toolResult" in message:
            result = message.get("toolResult", {})
            content = message.get("content") or ""
            if not content:
                value = result.get("error") if result.get("isError") else result.get("result")
                content = value if isinstance(value, str) else json.dumps(value)
            wire.append(
                {"role": "tool", "tool_call_id": result.get("callId", ""), "content": content}
            )
            continue
        entry: Json = {"role": role, "content": message.get("content", "")}
        calls = message.get("toolCalls") or []
        if calls:
            entry["tool_calls"] = [
                {
                    "id": call["id"],
                    "type": "function",
                    "function": {
                        "name": call["name"],
                        "arguments": call["arguments"]
                        if isinstance(call["arguments"], str)
                        else json.dumps(call["arguments"]),
                    },
                }
                for call in calls
            ]
        wire.append(entry)
    return wire


def _tool_specs(tools: list[ToolDefinition] | list[Json]) -> list[Json]:
    """Tool definitions (shared, Responses-flat or Chat-nested) as contract Tools."""
    specs: list[Json] = []
    for tool in tools:
        spec = cast(Json, tool.get("function")) if "function" in tool else cast(Json, tool)
        specs.append(
            {
                "name": spec["name"],
                "description": spec.get("description", ""),
                "parameters": spec.get("parameters", {"type": "object", "properties": {}}),
            }
        )
    return specs


class LiveAgentProvider:
    """A live model behind ``generate_next``, the shared agent layer's seam."""

    def __init__(
        self,
        provider: LiveProvider,
        tools: list[ToolDefinition] | list[Json] | None = None,
        system: str | None = None,
    ) -> None:
        self.provider = provider
        self.tools = _tool_specs(tools or [])
        self.system = system

    def complete(self, history: list[AgentMessage]) -> Json:
        """One request for the next turn, as the contract's ChatResult."""
        wire = to_chat_messages(history)
        if self.system and not any(m["role"] == "system" for m in wire):
            wire.insert(0, {"role": "system", "content": self.system})
        options: Json = {"tools": self.tools} if self.tools else {}
        return self.provider.complete(wire, options)

    def generate_next(self, history: list[AgentMessage]) -> AgentMessage:
        return self.to_message(self.complete(history))

    @staticmethod
    def to_message(result: Json) -> AgentMessage:
        """A ChatResult as the shared agent layer's assistant message."""
        reply: AgentMessage = {"role": "assistant", "content": result["text"]}
        if result["toolCalls"]:
            reply["toolCalls"] = [
                {"id": c["id"], "name": c["name"], "arguments": c["arguments"]}
                for c in result["toolCalls"]
            ]
        return reply

    def reset(self) -> None:
        """Nothing to rewind: a live model has no script."""


def agent_provider_from_env(
    recorded: Any,
    tools: list[ToolDefinition] | list[Json] | None = None,
    system: str | None = None,
    env: Mapping[str, str] | None = None,
) -> Any:
    """``generate_next`` from a live model with ``LIVE=1``, else ``recorded``."""
    live = live_provider(env)
    return recorded if live is None else LiveAgentProvider(live, tools, system)


class LiveResponse(dict[str, Any]):
    """A Responses-style answer: ``response.output`` and ``response["output"]`` both work,
    because the book's seams read it both ways."""

    def __getattr__(self, name: str) -> Any:
        try:
            return self[name]
        except KeyError as error:
            raise AttributeError(name) from error


class LiveResponsesSeam:
    """A live model behind ``responses.create(params)``, the Responses-shaped seam.

    The params' Responses input items are turned into Chat Completions
    messages, the model's answer back into Responses output items
    (``message`` and ``function_call``), so a loop written against the
    Responses seam runs unchanged.
    """

    def __init__(self, provider: LiveProvider, system: str | None = None) -> None:
        self.provider = provider
        self.system = system
        self.calls: list[Any] = []
        self.responses = self

    def create(self, params: Mapping[str, Any] | None = None, **kwargs: Any) -> Any:
        merged: Json = {**dict(params or {}), **kwargs}
        self.calls.append(merged)
        items = merged.get("input", [])
        if isinstance(items, str):
            items = [{"type": "message", "role": "user", "content": items}]
        # Some seams pass plain {"role", "content"} messages as the input.
        items = [i if "type" in i else {"type": "message", **i} for i in items]
        history = from_responses_items(cast(list[ResponsesItem], items))
        agent = LiveAgentProvider(self.provider, merged.get("tools") or [], self.system)
        result = agent.complete(history)
        return LiveResponse(
            output=to_responses_items([agent.to_message(result)]),
            inputTokens=result["usage"]["inputTokens"],
            outputTokens=result["usage"]["outputTokens"],
        )


def responses_seam_from_env(
    recorded: Any, system: str | None = None, env: Mapping[str, str] | None = None
) -> Any:
    """``responses.create`` from a live model with ``LIVE=1``, else ``recorded``."""
    live = live_provider(env)
    return recorded if live is None else LiveResponsesSeam(live, system)


__all__ = [
    "DEFAULT_API_KEY",
    "DEFAULT_BASE_URL",
    "DEFAULT_MODEL",
    "NO_RECORDING_HINT",
    "LiveAgentProvider",
    "LiveConfig",
    "LiveError",
    "LiveProvider",
    "LiveResponse",
    "LiveResponsesSeam",
    "agent_provider_from_env",
    "chat_text",
    "is_live",
    "live_config",
    "live_max_tokens",
    "live_provider",
    "live_timeout",
    "parse_json_reply",
    "provider_from_env",
    "responses_seam_from_env",
    "to_chat_messages",
    "under_test",
]
