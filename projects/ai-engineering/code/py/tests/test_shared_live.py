"""The live-mode switch, tested against a tiny HTTP stub on 127.0.0.1.

No model and no network: the stub is a ``http.server`` in a thread that
records each request body and answers with a canned Chat Completions reply.
"""

from __future__ import annotations

import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest

from shared.live import (
    DEFAULT_BASE_URL,
    DEFAULT_MODEL,
    LiveAgentProvider,
    LiveError,
    LiveProvider,
    LiveResponsesSeam,
    agent_provider_from_env,
    chat_text,
    is_live,
    live_config,
    live_max_tokens,
    live_timeout,
    parse_json_reply,
    provider_from_env,
    responses_seam_from_env,
)


class Stub:
    def __init__(self) -> None:
        self.bodies: list[dict[str, Any]] = []
        self.paths: list[str] = []
        self.headers: list[dict[str, str]] = []
        self.replies: list[tuple[int, Any]] = []


@pytest.fixture()
def stub() -> Iterator[tuple[Stub, str]]:
    state = Stub()

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            length = int(self.headers.get("content-length", "0"))
            state.bodies.append(json.loads(self.rfile.read(length)))
            state.paths.append(self.path)
            state.headers.append({k.lower(): v for k, v in self.headers.items()})
            status, reply = state.replies.pop(0) if state.replies else (200, text_reply("ok"))
            data = (reply if isinstance(reply, str) else json.dumps(reply)).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, format: str, *args: Any) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield state, f"http://127.0.0.1:{server.server_address[1]}/v1"
    finally:
        server.shutdown()
        server.server_close()


def text_reply(text: str, finish: str = "stop") -> dict[str, Any]:
    return {
        "id": "chatcmpl-1",
        "model": "llama3.2",
        "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": finish}],
        "usage": {"prompt_tokens": 12, "completion_tokens": 3},
    }


def tool_reply(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    return {
        "model": "llama3.2",
        "choices": [
            {
                "index": 0,
                "message": {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {"id": "call_1", "type": "function", "function": {"name": name, "arguments": json.dumps(arguments)}}
                    ],
                },
                "finish_reason": "tool_calls",
            }
        ],
    }


class Recorded:
    id = "recorded"


def test_offline_by_default_returns_the_recorded_provider_unchanged() -> None:
    recorded = Recorded()
    assert provider_from_env(recorded, env={}) is recorded
    assert provider_from_env(recorded, env={"LIVE": "0"}) is recorded
    assert not is_live({})
    with pytest.raises(LiveError, match="LIVE=1"):
        provider_from_env(None, env={})


def test_live_one_switches_to_the_compatible_endpoint() -> None:
    provider = provider_from_env(Recorded(), env={"LIVE": "1"})
    assert isinstance(provider, LiveProvider)
    assert provider.base_url == DEFAULT_BASE_URL == "http://localhost:11434/v1"
    assert provider.model == DEFAULT_MODEL == "llama3.2"
    config = live_config({"LIVE": "1", "LIVE_BASE_URL": "http://h:1/v1/", "LIVE_MODEL": "qwen3"})
    assert config == {"baseUrl": "http://h:1/v1", "model": "qwen3", "apiKey": "ollama"}


def test_live_timeout_and_max_tokens_come_from_the_environment() -> None:
    assert live_timeout({}) == 120.0
    assert live_timeout({"LIVE_TIMEOUT": "600"}) == 600.0
    assert live_max_tokens({}) is None
    assert live_max_tokens({"LIVE_MAX_TOKENS": "256"}) == 256
    with pytest.raises(LiveError, match="LIVE_TIMEOUT"):
        live_timeout({"LIVE_TIMEOUT": "soon"})
    for raw in ("nan", "inf", "-1"):
        with pytest.raises(LiveError, match="LIVE_TIMEOUT"):
            live_timeout({"LIVE_TIMEOUT": raw})
    with pytest.raises(LiveError, match="LIVE_MAX_TOKENS"):
        live_max_tokens({"LIVE_MAX_TOKENS": "0"})
    provider = provider_from_env(
        Recorded(), env={"LIVE": "1", "LIVE_TIMEOUT": "600", "LIVE_MAX_TOKENS": "256"}
    )
    assert isinstance(provider, LiveProvider)
    assert provider.timeout == 600.0
    messages: list[dict[str, Any]] = [{"role": "user", "content": "x"}]
    assert provider.request_body(messages)[0]["max_tokens"] == 256
    assert provider.request_body(messages, {"maxTokens": 64})[0]["max_tokens"] == 64
    assert provider.request_body(messages, {"maxTokens": 4000})[0]["max_tokens"] == 256
    assert "max_tokens" not in LiveProvider().request_body(messages)[0]


def test_live_is_ignored_inside_a_test_run_unless_asked_for(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LIVE", "1")
    recorded = Recorded()
    assert provider_from_env(recorded) is recorded  # pytest is running: stay offline
    monkeypatch.setenv("LIVE_IN_TESTS", "1")
    assert isinstance(provider_from_env(recorded), LiveProvider)


def test_chat_sends_a_chat_completions_body_and_reads_the_answer(stub: tuple[Stub, str]) -> None:
    state, url = stub
    state.replies.append((200, text_reply("Hello there.")))
    provider = provider_from_env(Recorded(), env={"LIVE": "1", "LIVE_BASE_URL": url, "LIVE_MODEL": "m1"})
    result = provider.chat(
        [{"role": "system", "content": "Be brief."}, {"role": "user", "content": "Hi"}],
        {"model": "default", "maxTokens": 50, "temperature": 0, "toolChoice": "auto"},
    )
    assert state.paths == ["/v1/chat/completions"]
    assert state.headers[0]["authorization"] == "Bearer ollama"
    body = state.bodies[0]
    assert body == {
        "model": "m1",
        "messages": [{"role": "system", "content": "Be brief."}, {"role": "user", "content": "Hi"}],
        "stream": False,
        "max_tokens": 50,
        "temperature": 0,
    }
    assert result["text"] == "Hello there."
    assert result["stopReason"] == "stop"
    assert result["usage"]["inputTokens"] == 12
    assert result["usage"]["outputTokens"] == 3
    assert result["droppedSettings"] == ["toolChoice", "model"]
    chunks = list(provider.stream_chat([{"role": "user", "content": "again"}]))
    assert [c["type"] for c in chunks] == ["text", "done"]
    assert chat_text(provider, "third") == "ok"


def test_structured_output_and_tools_are_sent(stub: tuple[Stub, str]) -> None:
    state, url = stub
    state.replies.append((200, text_reply('```json\n{"label": "bug"}\n```')))
    provider = LiveProvider(url, "m1")
    schema = {"type": "object", "properties": {"label": {"type": "string"}}}
    tool: dict[str, Any] = {
        "name": "search",
        "description": "Search",
        "parameters": {"type": "object", "properties": {}},
    }
    result = provider.chat(
        [{"role": "user", "content": "x"}],
        {"structuredOutput": {"name": "triage", "schema": schema}, "tools": [tool]},
    )
    body = state.bodies[0]
    assert body["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "triage", "schema": schema, "strict": True},
    }
    assert body["tools"] == [{"type": "function", "function": tool}]
    assert parse_json_reply(result["text"]) == {"label": "bug"}


def test_errors_say_what_went_wrong(stub: tuple[Stub, str]) -> None:
    state, url = stub
    state.replies.append((404, {"error": {"message": 'model "nope" not found'}}))
    with pytest.raises(LiveError, match="HTTP 404") as error:
        LiveProvider(url, "nope").chat([{"role": "user", "content": "x"}])
    assert error.value.status == 404
    with pytest.raises(LiveError, match="ollama pull m1"):
        LiveProvider("http://127.0.0.1:9/v1", "m1", timeout=2).chat([{"role": "user", "content": "x"}])
    with pytest.raises(LiveError, match="did not answer with JSON"):
        parse_json_reply("not json")


def test_agent_adapter_turns_tool_calls_into_agent_messages(stub: tuple[Stub, str]) -> None:
    state, url = stub
    state.replies.append((200, tool_reply("search_issues", {"query": "login"})))
    state.replies.append((200, text_reply("Found one issue.")))
    env = {"LIVE": "1", "LIVE_BASE_URL": url}
    tools = [{"name": "search_issues", "description": "Search", "parameters": {"type": "object"}, "execute": print}]
    agent = agent_provider_from_env("recorded", tools, "You triage.", env)
    assert isinstance(agent, LiveAgentProvider)
    first = agent.generate_next([{"role": "user", "content": "login broken?"}])
    assert first.get("toolCalls") == [{"id": "call_1", "name": "search_issues", "arguments": '{"query": "login"}'}]
    second = agent.generate_next(
        [
            {"role": "user", "content": "login broken?"},
            first,
            {"role": "tool", "content": "[1 issue]", "toolResult": {"callId": "call_1", "result": [1]}},
        ]
    )
    assert second == {"role": "assistant", "content": "Found one issue."}
    wire = state.bodies[1]["messages"]
    assert wire[0] == {"role": "system", "content": "You triage."}
    assert wire[2]["tool_calls"][0]["function"]["name"] == "search_issues"
    assert wire[3] == {"role": "tool", "tool_call_id": "call_1", "content": "[1 issue]"}
    assert state.bodies[0]["tools"][0]["function"]["name"] == "search_issues"
    assert agent_provider_from_env("recorded", tools, env={}) == "recorded"


def test_responses_seam_round_trips_items(stub: tuple[Stub, str]) -> None:
    state, url = stub
    state.replies.append((200, tool_reply("route", {"worker": "billing"})))
    seam = responses_seam_from_env("recorded", env={"LIVE": "1", "LIVE_BASE_URL": url})
    assert isinstance(seam, LiveResponsesSeam)
    response = seam.responses.create(
        {
            "model": "recorded-fixture",
            "input": [{"type": "message", "role": "user", "content": "Refund please"}],
            "tools": [{"type": "function", "name": "route", "description": "Route", "parameters": {"type": "object"}, "strict": False}],
        }
    )
    assert response.output == [
        {"type": "function_call", "call_id": "call_1", "name": "route", "arguments": '{"worker": "billing"}'}
    ]
    assert response["output"] == response.output
    assert state.bodies[0]["messages"] == [{"role": "user", "content": "Refund please"}]
    assert state.bodies[0]["tools"][0]["function"]["name"] == "route"
    assert responses_seam_from_env("recorded", env={}) == "recorded"
