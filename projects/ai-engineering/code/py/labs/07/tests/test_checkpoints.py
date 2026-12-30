import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from unittest.mock import patch

import anthropic
import openai
import pytest
from google import genai
from google.genai import types
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage

from bookrun.target import load

kit = load("chatkit")
providers = load("providers")
sdk = load("sdk")
RecordedTransport = kit.RecordedTransport

REPLY = "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
ASK: list[dict[str, str]] = [{"role": "user", "content": kit.STREAMS["prompt"]}]
KEY = "test-only"
CLASSES = {
    "anthropic": "AnthropicProvider",
    "openai": "OpenAIProvider",
    "gemini": "GeminiProvider",
    "compatible": "CompatibleProvider",
}
TOOLS = [
    {
        "name": "lookup_model",
        "description": "Look up the pinned model ID behind an app alias.",
        "parameters": {"type": "object", "properties": {"alias": {"type": "string"}}, "required": ["alias"]},
    }
]


def make(name: str, transport: Any) -> Any:
    return getattr(providers, CLASSES[name])(transport=transport, api_key=KEY)


def raised(error: pytest.ExceptionInfo[Exception]) -> tuple[str, int, str]:
    value: Any = error.value
    return type(value).__name__, value.status, value.type


# checkpoint 1: streaming chat with all providers, by hand


@pytest.mark.parametrize("name", list(CLASSES))
def test_streaming_chat_with_all_providers(name: str) -> None:
    transport = RecordedTransport(name)
    chunks = list(make(name, transport).stream_chat(ASK))
    texts = [c["text"] for c in chunks if c["type"] == "text"]
    assert len(texts) > 1
    assert "".join(texts) == REPLY
    assert chunks[-1]["type"] == "done"
    assert [c["type"] for c in chunks].count("done") == 1
    assert chunks[-1]["result"]["stopReason"] == "stop"
    assert len(transport.requests) == 1
    assert transport.requests[0]["body"]["stream"] is True


def test_chat_returns_joined_text_and_pinned_model() -> None:
    result = make("anthropic", RecordedTransport("anthropic")).chat(ASK)
    assert result["text"] == REPLY
    assert result["toolCalls"] == []
    assert result["model"] == "claude-opus-5-5"
    assert result["responseId"] == "msg_EXAMPLE01"
    assert make("openai", RecordedTransport("openai")).chat(ASK)["model"] == "gpt-6.2-astra"
    gemini = make("gemini", RecordedTransport("gemini")).chat(ASK)
    assert gemini["model"] == "gemini-4-hydrogen"
    # Gemini reports 18 answer tokens and 31 thinking tokens apart, and bills both as output.
    assert gemini["usage"]["outputTokens"] == 49


def test_each_request_uses_its_url_auth_and_system_field() -> None:
    messages = [{"role": "system", "content": "Be brief."}, *ASK]
    a = RecordedTransport("anthropic")
    make("anthropic", a).chat(messages)
    assert a.requests[0]["url"] == "https://api.anthropic.com/v1/messages"
    assert a.requests[0]["headers"] == {"x-api-key": KEY, "anthropic-version": "2026-10-21"}
    assert a.requests[0]["body"]["system"] == "Be brief."
    assert a.requests[0]["body"]["messages"] == ASK
    o = RecordedTransport("openai")
    make("openai", o).chat(messages)
    assert o.requests[0]["url"] == "https://api.openai.com/v1/responses"
    assert o.requests[0]["headers"] == {"authorization": f"Bearer {KEY}"}
    body = o.requests[0]["body"]
    assert (body["instructions"], body["input"], body["store"]) == ("Be brief.", ASK, False)
    g = RecordedTransport("gemini")
    make("gemini", g).chat(messages)
    assert g.requests[0]["url"] == "https://generativelanguage.googleapis.com/v1beta/interactions"
    assert g.requests[0]["headers"] == {"x-goog-api-key": KEY}
    body = g.requests[0]["body"]
    assert (body["system_instruction"], body["input"]) == ("Be brief.", ASK[0]["content"])


def test_a_recorded_run_never_reads_a_key_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "must-not-leak")
    t = RecordedTransport("anthropic")
    providers.AnthropicProvider(transport=t).chat(ASK)
    assert t.requests[0]["headers"]["x-api-key"] != "must-not-leak"


def test_compatible_asks_for_usage_and_reads_the_last_chunk() -> None:
    t = RecordedTransport("compatible")
    result = make("compatible", t).chat(ASK)
    assert t.requests[0]["body"]["stream_options"] == {"include_usage": True}
    assert (result["usage"]["inputTokens"], result["usage"]["outputTokens"]) == (21, 19)


def test_cut_off_replies_become_length() -> None:
    a = make("anthropic", RecordedTransport("anthropic-length")).chat(ASK)
    assert (a["stopReason"], a["providerStopReason"]) == ("length", "max_tokens")
    o = make("openai", RecordedTransport("openai-incomplete")).chat(ASK)
    assert (o["stopReason"], o["providerStopReason"]) == ("length", "max_output_tokens")


def test_error_event_after_http_200_is_raised() -> None:
    provider = make("anthropic", RecordedTransport("anthropic-overloaded"))
    with pytest.raises(Exception) as error:
        provider.chat(ASK)
    assert raised(error) == ("ProviderError", 200, "overloaded_error")


def test_non_2xx_status_is_raised_with_its_code() -> None:
    def failing(_request: Any) -> dict[str, Any]:
        return {"status": 429, "headers": {"retry-after": "3"}, "body": iter(['{"type":"error"}'])}

    with pytest.raises(Exception) as error:
        make("openai", failing).chat(ASK)
    assert raised(error)[:2] == ("ProviderError", 429)


def test_timeout_reaches_the_transport() -> None:
    t = RecordedTransport("anthropic")
    make("anthropic", t).chat(ASK, {"timeout": 2.5})
    assert t.requests[0]["timeout"] == 2.5
    plain = RecordedTransport("anthropic")
    make("anthropic", plain).chat(ASK)
    assert "timeout" not in plain.requests[0]


def test_sends_only_accepted_settings_and_reports_the_rest() -> None:
    options = {"temperature": 0.2, "reasoningEffort": "low"}
    a = RecordedTransport("anthropic")
    result = make("anthropic", a).chat(ASK, options)
    assert result["droppedSettings"] == ["temperature"]
    assert "temperature" not in a.requests[0]["body"]
    assert a.requests[0]["body"]["output_config"] == {"effort": "low"}
    c = RecordedTransport("compatible")
    local = make("compatible", c).chat(ASK, options)
    assert local["droppedSettings"] == ["reasoningEffort"]
    assert c.requests[0]["body"]["temperature"] == 0.2


def test_reports_state_and_a_cache_key_that_the_api_has_no_field_for() -> None:
    options = {"promptCacheKey": "handbook", "previousResponseId": "r_1"}

    def dropped(provider: str) -> list[str]:
        return make(provider, RecordedTransport(provider)).chat(ASK, options)["droppedSettings"]

    # The key turned caching on (see checkpoint 3), so only the earlier response is lost.
    assert dropped("anthropic") == ["previousResponseId"]
    assert dropped("compatible") == ["promptCacheKey", "previousResponseId"]
    assert dropped("openai") == []


def test_aliases_resolve_to_pinned_ids() -> None:
    provider = make("anthropic", RecordedTransport("anthropic"))
    assert provider.get_model_id("small") == "claude-haiku-5-5"
    assert provider.get_model_id("claude-opus-5-5") == "claude-opus-5-5"
    with pytest.raises(ValueError):
        provider.get_model_id("claude-latest")


def test_server_side_state_sends_only_the_new_turn() -> None:
    history = [
        *ASK,
        {"role": "assistant", "content": REPLY},
        {"role": "user", "content": "And when should I upgrade?"},
    ]
    o = RecordedTransport("openai")
    providers.OpenAIProvider(transport=o, api_key=KEY, store=True).chat(
        history, {"previousResponseId": "resp_EARLIER"}
    )
    body = o.requests[0]["body"]
    assert (body["previous_response_id"], body["store"], body["input"]) == ("resp_EARLIER", True, [history[2]])
    g = RecordedTransport("gemini")
    make("gemini", g).chat(history, {"previousResponseId": "v1_EARLIER"})
    body = g.requests[0]["body"]
    assert (body["previous_interaction_id"], body["input"]) == ("v1_EARLIER", "And when should I upgrade?")


# checkpoint 2: structured output and tools

SCHEMA = {
    "name": "tip",
    "schema": {
        "type": "object",
        "properties": {"tip": {"type": "string"}, "risk": {"type": "string"}},
        "required": ["tip", "risk"],
        "additionalProperties": False,
    },
}


def test_structured_output_works() -> None:
    t = RecordedTransport("anthropic-json")
    result = make("anthropic", t).chat(ASK, {"structuredOutput": SCHEMA})
    assert t.requests[0]["body"]["output_config"] == {"format": {"type": "json_schema", "schema": SCHEMA["schema"]}}
    assert json.loads(result["text"]) == {"tip": "Pin the model ID and test upgrades", "risk": "low"}
    o = RecordedTransport("openai-json")
    result = make("openai", o).chat(ASK, {"structuredOutput": SCHEMA})
    assert o.requests[0]["body"]["text"] == {
        "format": {"type": "json_schema", "name": "tip", "schema": SCHEMA["schema"], "strict": True}
    }
    assert json.loads(result["text"])["risk"] == "low"


def test_claude_tools_yield_one_complete_call() -> None:
    t = RecordedTransport("anthropic-tool")
    chunks = list(make("anthropic", t).stream_chat(ASK, {"tools": TOOLS, "toolChoice": "auto"}))
    assert t.requests[0]["body"]["tools"] == [
        {"name": "lookup_model", "description": TOOLS[0]["description"], "input_schema": TOOLS[0]["parameters"]}
    ]
    assert t.requests[0]["body"]["tool_choice"] == {"type": "auto"}
    assert [c for c in chunks if c["type"] == "tool_call"] == [
        {"type": "tool_call", "id": "toolu_EXAMPLE01", "name": "lookup_model", "arguments": '{"alias": "default"}'}
    ]
    assert chunks[-1]["result"]["stopReason"] == "tool_calls"
    assert len(make("anthropic", RecordedTransport("anthropic-tool")).chat(ASK, {"tools": TOOLS})["toolCalls"]) == 1


def test_openai_function_tools_yield_the_call_id() -> None:
    t = RecordedTransport("openai-tool")
    result = make("openai", t).chat(ASK, {"tools": TOOLS, "toolChoice": {"name": "lookup_model"}})
    assert t.requests[0]["body"]["tools"] == [
        {
            "type": "function",
            "name": "lookup_model",
            "description": TOOLS[0]["description"],
            "parameters": TOOLS[0]["parameters"],
        }
    ]
    assert t.requests[0]["body"]["tool_choice"] == {"type": "function", "name": "lookup_model"}
    assert result["toolCalls"] == [{"id": "call_EXAMPLE01", "name": "lookup_model", "arguments": '{"alias": "default"}'}]
    assert result["stopReason"] == "tool_calls"


def test_forced_tool_choice_is_refused_where_forbidden() -> None:
    t = RecordedTransport("anthropic-tool")
    with pytest.raises(ValueError, match="forced tool choice"):
        make("anthropic", t).chat(ASK, {"tools": TOOLS, "toolChoice": "required"})
    assert t.requests == []
    small = RecordedTransport("anthropic-tool")
    make("anthropic", small).chat(ASK, {"model": "small", "tools": TOOLS, "toolChoice": "required"})
    assert small.requests[0]["body"]["tool_choice"] == {"type": "any"}


def test_providers_without_the_feature_refuse_before_sending() -> None:
    for name in ("gemini", "compatible"):
        t = RecordedTransport(name)
        provider = make(name, t)
        assert provider.supports_tools is False
        with pytest.raises(ValueError, match="tools"):
            provider.chat(ASK, {"tools": TOOLS})
        assert t.requests == []
    g = RecordedTransport("gemini")
    gemini = make("gemini", g)
    assert gemini.supports_structured_output is False
    with pytest.raises(ValueError, match="structured output"):
        gemini.chat(ASK, {"structuredOutput": SCHEMA})
    assert g.requests == []


# checkpoint 3: prompt caching demo

CONVERSATION = [{"role": "system", "content": "(a 6,000-token team handbook)"}, *ASK]


def test_prompt_caching_demo() -> None:
    t = RecordedTransport("anthropic-cache-1", "anthropic-cache-2")
    provider = make("anthropic", t)
    first = provider.chat(CONVERSATION, {"promptCacheKey": "handbook"})
    second = provider.chat(CONVERSATION, {"promptCacheKey": "handbook"})
    assert t.requests[0]["body"]["cache_control"] == {"type": "ephemeral"}
    assert first["usage"] == {"inputTokens": 6020, "outputTokens": 41, "cacheReadTokens": 0, "cacheWriteTokens": 6020}
    assert second["usage"] == {"inputTokens": 6085, "outputTokens": 41, "cacheReadTokens": 6020, "cacheWriteTokens": 65}


def test_prompt_caching_demo_openai_and_no_key() -> None:
    t = RecordedTransport("openai-cache-1", "openai-cache-2")
    provider = make("openai", t)
    first = provider.chat(CONVERSATION, {"promptCacheKey": "handbook"})
    second = provider.chat(CONVERSATION, {"promptCacheKey": "handbook"})
    assert t.requests[1]["body"]["prompt_cache_key"] == "handbook"
    assert first["usage"]["cacheReadTokens"] == 0
    assert (second["usage"]["inputTokens"], second["usage"]["cacheReadTokens"]) == (6085, 6020)
    plain = RecordedTransport("anthropic")
    make("anthropic", plain).chat(ASK)
    assert "cache_control" not in plain.requests[0]["body"]


# checkpoint 4: the SDK way gives the same chunks


def sdk_provider(name: str, client: Any) -> Any:
    if name == "anthropic":
        return sdk.AnthropicSdkProvider(anthropic.Anthropic(api_key=KEY, http_client=client, max_retries=0))
    if name == "openai":
        return sdk.OpenAISdkProvider(openai.OpenAI(api_key=KEY, http_client=client, max_retries=0))
    http_options = types.HttpOptions(httpx_client=client)
    return sdk.GeminiSdkProvider(genai.Client(api_key=KEY, http_options=http_options))


@pytest.mark.parametrize(
    ("name", "recording", "options"),
    [
        ("anthropic", "anthropic", {}),
        ("anthropic", "anthropic-cache-2", {"promptCacheKey": "handbook"}),
        ("openai", "openai", {}),
        ("openai", "openai-tool", {"tools": TOOLS, "toolChoice": "auto"}),
        ("gemini", "gemini", {}),
    ],
)
def test_sdk_matches_the_by_hand_provider(name: str, recording: str, options: dict[str, Any]) -> None:
    client, fake = kit.recorded_http_client(recording)
    via_sdk = list(sdk_provider(name, client).stream_chat(ASK, options))
    hand = RecordedTransport(recording)
    by_hand = list(make(name, hand).stream_chat(ASK, options))
    assert via_sdk == by_hand
    # The SDK sent the same JSON body, with no network involved.
    assert len(fake.requests) == 1
    assert fake.requests[0]["body"] == hand.requests[0]["body"]


@pytest.mark.parametrize("name", ["anthropic", "openai", "gemini"])
def test_sdk_forwards_the_per_request_timeout(name: str) -> None:
    """Every SDK adapter passes the caller's timeout on to the SDK client.

    Without it a request can hang for as long as the SDK's own default allows.
    """
    client, _ = kit.recorded_http_client(name)
    provider = sdk_provider(name, client)
    seen: dict[str, Any] = {}

    def record(**kwargs: Any) -> Any:
        seen.update(kwargs)
        raise RuntimeError("stop here: the timeout was recorded")

    if name == "anthropic":
        holder = provider.client.messages
    elif name == "openai":
        holder = provider.client.responses
    else:
        holder = provider.client.interactions
    with (
        patch.object(holder, "create", record),
        pytest.raises(RuntimeError, match="the timeout was recorded"),
    ):
        list(provider.stream_chat(ASK, {"timeout": 12.5}))
    assert seen["timeout"] == 12.5


def test_sdk_sends_no_timeout_when_the_caller_sets_none() -> None:
    client, _ = kit.recorded_http_client("gemini")
    provider = sdk_provider("gemini", client)
    seen: dict[str, Any] = {}

    def record(**kwargs: Any) -> Any:
        seen.update(kwargs)
        raise RuntimeError("stop here")

    with (
        patch.object(provider.client.interactions, "create", record),
        pytest.raises(RuntimeError, match="stop here"),
    ):
        list(provider.stream_chat(ASK))
    assert "timeout" not in seen


# checkpoint 5: LangChain wrapper


def test_langchain_wrapper_equivalence() -> None:
    model = GenericFakeChatModel(messages=iter([AIMessage(content=REPLY)]))
    with patch.object(GenericFakeChatModel, "stream", autospec=True, side_effect=GenericFakeChatModel.stream) as spy:
        chunks: list[Any] = list(providers.LangChainProvider(model).stream_chat(ASK))
    assert len([c for c in chunks if c["type"] == "text"]) > 1
    direct = make("anthropic", RecordedTransport("anthropic")).chat(ASK)
    assert "".join(c["text"] for c in chunks if c["type"] == "text") == direct["text"]
    result = chunks[-1]["result"]
    assert (result["stopReason"], result["providerStopReason"]) == ("stop", "unreported")
    assert spy.call_args.args[1] == ASK


def test_langchain_names_every_setting_that_it_does_not_pass_on() -> None:
    def dropped(options: Any) -> list[str]:
        model = GenericFakeChatModel(messages=iter([AIMessage(content=REPLY)]))
        provider = providers.LangChainProvider(model, "langchain", "my-model")
        return provider.chat(ASK, options)["droppedSettings"]

    settings = {
        "temperature": 0.1,
        "topP": 0.9,
        "maxTokens": 5,
        "reasoningEffort": "low",
        "promptCacheKey": "k",
        "previousResponseId": "r",
        "timeout": 3.0,
    }
    assert sorted(dropped(settings)) == sorted(settings)
    assert dropped({}) == []
    assert dropped({"model": "default"}) == []
    assert dropped({"model": "my-model"}) == []
    assert dropped({"model": "small"}) == ["model"]


def test_langchain_stop_reasons_are_case_insensitive() -> None:
    class Chunk:
        def __init__(self, reason: str) -> None:
            self.text = "x"
            self.response_metadata = {"finish_reason": reason}
            self.usage_metadata = None

    class Stub:
        def __init__(self, reason: str) -> None:
            self.reason = reason

        def stream(self, input: Any, /) -> Iterator[Any]:
            yield Chunk(self.reason)

    def stop_of(reason: str) -> str:
        return providers.LangChainProvider(Stub(reason)).chat(ASK)["stopReason"]

    assert stop_of("end_turn") == "stop"
    assert stop_of("STOP") == "stop"
    assert stop_of("MAX_TOKENS") == "length"
    assert stop_of("SAFETY") == "content_filter"
    assert stop_of("SOMETHING_NEW") == "error"


def test_starter_and_solution_share_identical_chatkit_copies() -> None:
    lab = Path(__file__).resolve().parents[1]
    assert (lab / "starter" / "chatkit.py").read_text() == (lab / "solution" / "chatkit.py").read_text()
