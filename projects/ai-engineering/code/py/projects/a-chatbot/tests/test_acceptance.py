"""Project A acceptance tests. `uv run project A` runs them against your starter;
`uv run project A --solution` against the reference. Offline: every provider replays its
Chapter 7 EXAMPLE recording, and the network is replaced so any real call fails the test.
"""

import json
import re
import threading
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import anyio
import pytest
from fastapi.testclient import TestClient

from bookrun.target import load

server = load("server")
import chatkit  # Chapter 7 layer: on the path once the registry is loaded

REPLY = "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
PROMPT = "In one sentence: why pin a model version?"
Event = dict[str, Any]


@pytest.fixture(autouse=True)
def no_network(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    calls: list[str] = []

    def refuse(request: Any, *args: Any, **kwargs: Any) -> Any:
        calls.append(str(getattr(request, "full_url", request)))
        raise AssertionError("the network was called during an offline test")

    monkeypatch.setattr("urllib.request.urlopen", refuse)
    yield calls
    assert calls == []


def setup(**options: Any) -> tuple[TestClient, list[dict[str, Any]]]:
    recorded = server.RecordedConnections()
    options.setdefault("connections", recorded)
    service = server.ChatService(**options)
    return TestClient(server.create_app(service)), recorded.log


def post(client: TestClient, path: str, body: Any) -> Any:
    return client.post(path, content=json.dumps(body), headers={"content-type": "application/json"})


def parse(text: str) -> list[Event]:
    return [{"event": e["event"] or "message", "data": json.loads(e["data"])} for e in server.parse_sse([text])]


def chat(client: TestClient, message: str, think_harder: bool | None = None) -> list[Event]:
    body: dict[str, Any] = {"message": message}
    if think_harder is not None:
        body["thinkHarder"] = think_harder
    response = post(client, "/api/chat", body)
    assert response.status_code == 200, response.text
    return parse(response.text)


def done(events: list[Event]) -> dict[str, Any] | None:
    return next((e["data"] for e in events if e["event"] == "done"), None)


def text(events: list[Event]) -> str:
    return "".join(e["data"]["text"] for e in events if e["event"] == "delta")


class GatedConnections:
    """Recorded connections whose replies pause after the first text piece until the test
    sets the gate, so a test can see what reached the client while the provider is still
    streaming. Every request is kept."""

    def __init__(self) -> None:
        self.recorded = server.RecordedConnections()
        self.mode = "recorded"
        self.gate = threading.Event()
        self.requests: list[dict[str, Any]] = []

    def transport(self, entry: Any) -> Any:
        sse = chatkit.to_sse(chatkit.STREAMS["streams"][entry.recording]["events"])
        cut = sse.index("\n\n", sse.index("text_delta")) + 2

        def call(request: Any) -> Any:
            self.requests.append(request)

            def body() -> Iterator[str]:
                yield sse[:cut]
                self.gate.wait(5)
                yield sse[cut:]

            return {"status": 200, "headers": {"content-type": "text/event-stream"}, "body": body()}

        return call

    def key(self, entry: Any) -> None:
        return None

    def available(self, entry: Any) -> bool:
        return True


def stream_over_asgi(app: Any, body: dict[str, Any], gate: threading.Event, *, disconnect: bool = False) -> tuple[str, str]:
    """Call the app as an ASGI server would and read the response body as it is sent.
    Returns what had arrived when the first delta did (within 2 s, while the provider was
    held at the gate) and the whole body. With disconnect, the client leaves at that point."""
    chunks: list[str] = []
    early = ""
    status: list[int] = []

    async def scenario() -> None:
        nonlocal early
        seen_delta = anyio.Event()
        finished = anyio.Event()
        leave = anyio.Event()
        sent = False

        async def receive() -> dict[str, Any]:
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": json.dumps(body).encode(), "more_body": False}
            with anyio.CancelScope():
                await (leave if disconnect else finished).wait()
            return {"type": "http.disconnect"}

        async def send(message: dict[str, Any]) -> None:
            if message["type"] == "http.response.start":
                status.append(message["status"])
            elif message["type"] == "http.response.body":
                chunks.append(message.get("body", b"").decode())
                if "event: delta" in "".join(chunks):
                    seen_delta.set()

        scope: dict[str, Any] = {
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
            "scheme": "http", "path": "/api/chat", "raw_path": b"/api/chat", "query_string": b"",
            "root_path": "", "client": ("127.0.0.1", 50000), "server": ("127.0.0.1", 8787),
            "headers": [(b"host", b"127.0.0.1:8787"), (b"content-type", b"application/json")],
        }

        async def call() -> None:
            await app(scope, receive, send)
            finished.set()

        async with anyio.create_task_group() as tg:
            tg.start_soon(call)
            with anyio.move_on_after(2):
                await seen_delta.wait()
            early = "".join(chunks)
            if disconnect:
                leave.set()
                await anyio.sleep(0.05)
            gate.set()

    anyio.run(scenario)
    assert status == [200]
    return early, "".join(chunks)


# test_streaming_works


def test_streaming_works() -> None:
    connections = GatedConnections()
    client = TestClient(server.create_app(server.ChatService(connections)))
    early, whole = stream_over_asgi(client.app, {"message": PROMPT}, connections.gate)
    assert "event: delta" in early, (
        "no delta reached the client while the provider was still streaming: is the reply buffered?"
    )
    assert "event: start" in early
    assert "event: done" not in early
    events = parse(whole)
    assert events[0]["event"] == "start"
    assert len([e for e in events if e["event"] == "delta"]) > 1
    assert text(events) == REPLY
    assert events[-1]["event"] == "done"
    assert [e["event"] for e in events].count("done") == 1
    result = done(events)
    assert result is not None
    assert result["stopReason"] == "stop"
    assert result["provider"] == "anthropic"
    assert result["usage"]["outputTokens"] > 0


def test_streaming_works_cancelling_sends_no_error_and_keeps_nothing() -> None:
    connections = GatedConnections()
    service = server.ChatService(connections)
    app = server.create_app(service)
    early, whole = stream_over_asgi(app, {"message": PROMPT}, connections.gate, disconnect=True)
    assert "event: delta" in early
    anyio.run(anyio.sleep, 0.1)
    assert "event: error" not in whole
    assert "event: done" not in whole
    assert service.history() == []
    # Python's providers are synchronous: the R13 timeout reaches the transport instead.
    assert connections.requests[0]["timeout"] == 120


def test_streaming_works_sends_an_event_stream() -> None:
    client, _ = setup()
    response = post(client, "/api/chat", {"message": PROMPT})
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/event-stream")


def test_streaming_works_refuses_a_bad_request_before_streaming() -> None:
    client, log = setup()
    for body in ({}, {"message": "   "}, {"message": 42}):
        response = post(client, "/api/chat", body)
        assert response.status_code == 400
        assert response.headers["content-type"].startswith("application/json")
        assert isinstance(response.json()["error"], str)
    plain = client.post("/api/chat", content=json.dumps({"message": PROMPT}), headers={"content-type": "text/plain"})
    assert plain.status_code == 415
    assert log == []


# test_history_persists


def test_history_persists() -> None:
    client, log = setup()
    assert client.get("/api/history").json() == {"messages": []}
    chat(client, "first question")
    first = [{"role": "user", "content": "first question"}, {"role": "assistant", "content": REPLY}]
    assert client.get("/api/history").json() == {"messages": first}

    chat(client, "second question")
    sent = log[-1]["body"]
    assert sent["messages"] == [*first, {"role": "user", "content": "second question"}]
    assert isinstance(sent["system"], str)
    assert len(client.get("/api/history").json()["messages"]) == 4

    restored = [{"role": "user", "content": "restored"}, {"role": "assistant", "content": "from the browser"}]
    assert post(client, "/api/history", {"messages": restored}).json() == {"messages": restored}
    assert client.get("/api/history").json() == {"messages": restored}

    for messages in ("not a list", [{"role": "system", "content": "x"}], [{"role": "user", "content": 7}]):
        assert post(client, "/api/history", {"messages": messages}).status_code == 400
    assert client.get("/api/history").json() == {"messages": restored}

    assert post(client, "/api/history", {"messages": []}).json() == {"messages": []}


def test_history_persists_keeps_the_newest_max_turns() -> None:
    client, log = setup()
    cap = server.MAX_TURNS
    full = [{"role": "user" if i % 2 == 0 else "assistant", "content": f"turn {i}"} for i in range(cap)]
    assert post(client, "/api/history", {"messages": full}).status_code == 200
    over = [*full, {"role": "user", "content": "one too many"}]
    assert post(client, "/api/history", {"messages": over}).status_code == 400

    chat(client, "one more")
    history = client.get("/api/history").json()["messages"]
    assert len(history) == cap
    assert history[0] == {"role": "user", "content": "turn 2"}
    assert history[-2:] == [{"role": "user", "content": "one more"}, {"role": "assistant", "content": REPLY}]
    # The provider got the capped history plus the new message, never more.
    assert len(log[-1]["body"]["messages"]) == cap + 1
    for i in range(3):
        chat(client, f"again {i}")
    after = client.get("/api/history").json()["messages"]
    assert len(after) == cap
    # What GET returns can always be restored (the page does this after a restart).
    assert post(client, "/api/history", {"messages": after}).status_code == 200


def test_history_persists_only_completed_replies() -> None:
    entries = [replace(e, recording="anthropic-overloaded") if e.id == "anthropic" else e for e in server.PROVIDERS]
    client, _ = setup(entries=entries)
    events = chat(client, PROMPT)
    assert events[-1]["event"] == "error"
    assert isinstance(events[-1]["data"]["message"], str)
    assert done(events) is None
    assert client.get("/api/history").json() == {"messages": []}


# test_provider_switch_changes_model


def test_provider_switch_changes_model() -> None:
    client, log = setup()
    view = client.get("/api/providers").json()
    assert (view["provider"], view["model"]) == ("anthropic", "claude-opus-5-5")
    assert [p["id"] for p in view["providers"]] == ["anthropic", "openai", "gemini", "ollama", "openrouter"]
    cases: list[tuple[dict[str, str], str, str]] = [
        ({"provider": "openai"}, "https://api.openai.com/v1/responses", "gpt-6.2-astra"),
        ({"model": "gpt-6-luna"}, "https://api.openai.com/v1/responses", "gpt-6-luna"),
        (
            {"provider": "gemini"},
            "https://generativelanguage.googleapis.com/v1beta/interactions",
            "gemini-4-hydrogen",
        ),
        ({"provider": "ollama"}, "http://localhost:11434/v1/chat/completions", "llama3.2:1b"),
        (
            {"provider": "openrouter", "model": "~openai/gpt-sol-latest"},
            "https://openrouter.ai/api/v1/chat/completions",
            "~openai/gpt-sol-latest",
        ),
        (
            {"provider": "anthropic", "model": "claude-haiku-5-5"},
            "https://api.anthropic.com/v1/messages",
            "claude-haiku-5-5",
        ),
    ]
    for selection, url, model in cases:
        selected = post(client, "/api/providers/select", selection)
        assert selected.status_code == 200
        assert selected.json()["model"] == model
        events = chat(client, PROMPT)
        assert text(events) == REPLY
        assert log[-1]["url"] == url
        assert log[-1]["body"]["model"] == model
        result = done(events)
        assert result is not None and result["model"] == model
    assert client.get("/api/providers").json()["provider"] == "anthropic"


def test_provider_switch_refuses_unknown_choices() -> None:
    client, _ = setup()
    for selection in (
        {"provider": "acme"},
        {"model": "gpt-6.2-astra"},  # an OpenAI model while Anthropic is chosen
        {"provider": "openai", "model": "claude-opus-5-5"},
    ):
        response = post(client, "/api/providers/select", selection)
        assert response.status_code == 400
        assert isinstance(response.json()["error"], str)
    view = client.get("/api/providers").json()
    assert (view["provider"], view["model"]) == ("anthropic", "claude-opus-5-5")


# test_think_harder_sets_effort


def test_think_harder_sets_effort() -> None:
    client, log = setup()
    fields: dict[str, tuple[str, str]] = {
        "anthropic": ("output_config", "effort"),
        "openai": ("reasoning", "effort"),
        "gemini": ("generation_config", "thinking_level"),
    }
    for provider, (outer, inner) in fields.items():
        post(client, "/api/providers/select", {"provider": provider})
        on = chat(client, PROMPT, True)
        assert on[0]["data"]["reasoningEffort"] == "high"
        assert log[-1]["body"].get(outer, {}).get(inner) == "high"
        result = done(on)
        assert result is not None
        assert (result["reasoningEffort"], result["droppedSettings"]) == ("high", [])

        off = chat(client, PROMPT, False)
        assert off[0]["data"]["reasoningEffort"] is None
        assert log[-1]["body"].get(outer, {}).get(inner) is None
        result = done(off)
        assert result is not None and result["droppedSettings"] == []

    view = post(client, "/api/providers/select", {"provider": "ollama"}).json()
    listed = {p["id"]: p for p in view["providers"]}
    assert listed["anthropic"]["models"][0] == {"id": "claude-opus-5-5", "effort": True}
    assert listed["ollama"]["models"] == [{"id": "llama3.2:1b", "effort": False}]
    local = chat(client, PROMPT, True)
    assert not re.search(r"effort|reasoning|thinking", json.dumps(log[-1]["body"]))
    result = done(local)
    assert result is not None
    assert (result["droppedSettings"], result["reasoningEffort"]) == (["reasoningEffort"], "high")

    assert post(client, "/api/chat", {"message": PROMPT, "thinkHarder": "yes"}).status_code == 400


# test_local_only_mode_works


class Tripwire:
    """Recorded connections, except a hosted provider's transport fails the test."""

    def __init__(self) -> None:
        self.recorded = server.RecordedConnections()
        self.mode = "recorded"
        self.hosted: list[str] = []

    def transport(self, entry: Any) -> Any:
        if not server.is_local(entry):
            def called(request: Any) -> Any:
                self.hosted.append(request["url"])
                raise AssertionError(f"hosted provider called: {request['url']}")

            return called
        return self.recorded.transport(entry)

    def key(self, entry: Any) -> None:
        return None

    def available(self, entry: Any) -> bool:
        return True


def test_local_only_mode_works() -> None:
    wire = Tripwire()
    client, _ = setup(connections=wire)
    view = post(client, "/api/providers/select", {"localOnly": True}).json()
    assert view["localOnly"] is True
    assert view["provider"] == "ollama"
    assert [p["id"] for p in view["providers"]] == ["ollama"]
    assert all(p["local"] for p in view["providers"])
    for provider in ("anthropic", "openai", "gemini", "openrouter"):
        assert post(client, "/api/providers/select", {"provider": provider}).status_code == 403
    events = chat(client, PROMPT, True)
    assert text(events) == REPLY
    assert [r["url"] for r in wire.recorded.log] == ["http://localhost:11434/v1/chat/completions"]
    assert wire.hosted == []

    back = post(client, "/api/providers/select", {"localOnly": False}).json()
    assert len(back["providers"]) == 5


def test_local_only_mode_locked_by_the_server() -> None:
    client = TestClient(server.create_app(server.create_service({"LOCAL_ONLY": "1"})))
    view = client.get("/api/providers").json()
    assert (view["localOnly"], view["localOnlyLocked"], view["provider"]) == (True, True, "ollama")
    assert post(client, "/api/providers/select", {"localOnly": False}).status_code == 409
    assert post(client, "/api/providers/select", {"provider": "openrouter"}).status_code == 403

    # The given guard refuses a remote host even if a hosted provider slipped through.
    inner: list[Any] = []
    guarded = server.local_only(inner.append)
    with pytest.raises(Exception, match="local-only"):
        guarded({"url": "https://openrouter.ai/api/v1/chat/completions", "headers": {}, "body": {}})
    assert inner == []


def test_chat_refuses_a_hosted_provider_even_if_one_slipped_into_the_selection() -> None:
    """select() already refuses a hosted provider in local-only mode, so the state below
    cannot be reached through the API. chat() checks again anyway: defence in depth on a
    security boundary. This test builds the state directly so the guard is covered."""
    recorded = server.RecordedConnections()
    service = server.ChatService(recorded, lock_local_only=True)
    hosted = next(e for e in server.PROVIDERS if not server.is_local(e))
    service.entry = hosted
    assert service.providers()["provider"] == hosted.id

    response = post(TestClient(server.create_app(service)), "/api/chat", {"message": PROMPT})
    assert response.status_code == 403, response.text
    assert "local-only" in response.json()["error"]
    # Nothing was sent to the hosted provider.
    assert recorded.log == []


# test_offline_mode_works


def test_offline_mode_works() -> None:
    client = TestClient(server.create_app(server.create_service({})))
    view = client.get("/api/providers").json()
    assert view["mode"] == "recorded"
    assert all(p["available"] for p in view["providers"])
    for p in view["providers"]:
        for m in p["models"]:
            post(client, "/api/providers/select", {"provider": p["id"], "model": m["id"]})
            events = chat(client, PROMPT)
            assert text(events) == REPLY
            result = done(events)
            assert result is not None and result["model"] == m["id"]


def test_offline_mode_live_without_keys_offers_only_what_it_can_reach() -> None:
    client = TestClient(server.create_app(server.create_service({"LIVE": "1"})))
    view = client.get("/api/providers").json()
    assert view["mode"] == "live"
    assert view["provider"] == "ollama"
    refused = post(client, "/api/providers/select", {"provider": "anthropic"})
    assert refused.status_code == 400
    assert "ANTHROPIC_API_KEY" in refused.json()["error"]


def test_project_a_offline_acceptance() -> None:
    """Stream, switch, think harder and local-only, end to end, with no key and no network."""
    client = TestClient(server.create_app(server.create_service({})))
    first = chat(client, PROMPT)
    assert text(first) == REPLY
    assert (done(first) or {})["provider"] == "anthropic"

    post(client, "/api/providers/select", {"provider": "openai"})
    harder = done(chat(client, "think about it", True)) or {}
    assert (harder["provider"], harder["model"], harder["reasoningEffort"], harder["droppedSettings"]) == (
        "openai",
        "gpt-6.2-astra",
        "high",
        [],
    )

    local = post(client, "/api/providers/select", {"localOnly": True}).json()
    assert local["provider"] == "ollama"
    last = done(chat(client, "and locally?", True)) or {}
    assert (last["provider"], last["droppedSettings"]) == ("ollama", ["reasoningEffort"])
    assert len(client.get("/api/history").json()["messages"]) == 6


# server hygiene


def test_body_over_the_limit_is_refused_and_a_full_history_fits() -> None:
    client, log = setup()
    big = json.dumps({"message": "x" * server.MAX_BODY_BYTES, "messages": []})
    for path in ("/api/chat", "/api/history", "/api/providers/select"):
        response = client.post(path, content=big, headers={"content-type": "application/json"})
        assert response.status_code == 413, response.text
        assert isinstance(response.json()["error"], str)

    def chunks() -> Iterator[bytes]:  # no Content-Length: the body arrives chunked
        yield b'{"message": "'
        for _ in range(server.MAX_BODY_BYTES // 65536 + 1):
            yield b"x" * 65536
        yield b'"}'

    chunked = client.post("/api/chat", content=chunks(), headers={"content-type": "application/json"})
    assert chunked.status_code == 413, chunked.text
    assert log == []
    full = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": "é" * 8000} for i in range(server.MAX_TURNS)
    ]
    # Sent as the page sends it: JSON.stringify writes UTF-8, not \u escapes.
    raw = json.dumps({"messages": full}, ensure_ascii=False).encode()
    assert client.post("/api/history", content=raw, headers={"content-type": "application/json"}).status_code == 200


def test_a_message_over_the_limit_is_refused_and_one_of_exactly_the_limit_is_accepted() -> None:
    client, log = setup()
    # The boundary itself is accepted.
    exact = post(client, "/api/chat", {"message": "x" * server.MAX_MESSAGE})
    assert exact.status_code == 200, exact.text
    assert len(log) == 1

    # One character over is refused, and nothing reaches the provider.
    over = post(client, "/api/chat", {"message": "x" * (server.MAX_MESSAGE + 1)})
    assert over.status_code == 400, over.text
    assert over.json()["error"] == f"message is longer than {server.MAX_MESSAGE} characters"
    assert len(log) == 1

    # The same limit applies to a user turn in a restored history.
    history = post(client, "/api/history", {"messages": [{"role": "user", "content": "x" * (server.MAX_MESSAGE + 1)}]})
    assert history.status_code == 400, history.text
    assert isinstance(history.json()["error"], str)
    assert post(client, "/api/history", {"messages": [{"role": "user", "content": "x" * server.MAX_MESSAGE}]}).status_code == 200
    # A model's reply has no such limit, so a conversation with a long one comes back.
    long_reply = [
        {"role": "user", "content": "Explain it in detail"},
        {"role": "assistant", "content": "x" * (server.MAX_MESSAGE + 1)},
    ]
    restored = post(client, "/api/history", {"messages": long_reply})
    assert restored.status_code == 200, restored.text
    assert restored.json()["messages"] == long_reply


def test_the_limit_counts_characters_not_utf16_code_units() -> None:
    client, log = setup()
    # A non-BMP character is one code point but two UTF-16 code units, so this message
    # is 8,000 characters and 16,000 code units. The TypeScript backend counts code points,
    # so both backends accept it and refuse the same 8,001-character message.
    emoji = "\U0001F600"
    assert len(emoji) == 1  # code points

    exact = post(client, "/api/chat", {"message": emoji * server.MAX_MESSAGE})
    assert exact.status_code == 200, exact.text
    assert len(log) == 1

    over = post(client, "/api/chat", {"message": emoji * (server.MAX_MESSAGE + 1)})
    assert over.status_code == 400, over.text
    assert over.json()["error"] == f"message is longer than {server.MAX_MESSAGE} characters"
    assert len(log) == 1


def test_unknown_api_paths_are_404_and_wrong_methods_405() -> None:
    client, _ = setup()
    missing = client.get("/api/nope")
    assert missing.status_code == 404
    assert isinstance(missing.json()["error"], str)
    for method, path in (("GET", "/api/chat"), ("DELETE", "/api/history"), ("POST", "/api/providers")):
        wrong = client.request(method, path)
        assert wrong.status_code == 405, (method, path, wrong.text)
        assert isinstance(wrong.json()["error"], str)


def test_only_this_machines_host_names_are_served() -> None:
    service = server.ChatService(server.RecordedConnections())
    app = server.create_app(service, allowed_hosts=["127.0.0.1:8787", "localhost:8787"])
    for host in ("127.0.0.1:8787", "localhost:8787"):
        assert TestClient(app, base_url=f"http://{host}").get("/api/providers").status_code == 200
    evil = TestClient(app, base_url="http://evil.example:8787").get("/api/providers")
    assert evil.status_code == 403
    assert isinstance(evil.json()["error"], str)


def test_an_unexpected_failure_is_a_generic_500() -> None:
    recorded = server.RecordedConnections()
    service = server.ChatService(recorded)

    def broken(entry: Any) -> bool:
        raise RuntimeError("secret internal detail")

    recorded.available = broken  # pyright: ignore[reportAttributeAccessIssue]
    response = TestClient(server.create_app(service), raise_server_exceptions=False).get("/api/providers")
    assert response.status_code == 500
    assert isinstance(response.json()["error"], str)
    assert "secret" not in response.text


# the web page


def test_the_page_never_parses_text_as_html() -> None:
    client, _ = setup()
    script = client.get("/app.js").text
    assert not re.search(r"innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment", script)


def test_accessibility() -> None:
    client, _ = setup()
    page = client.get("/")
    assert page.status_code == 200
    assert page.headers["content-type"].startswith("text/html")
    html = page.text
    assert re.search(r'<html[^>]*\blang="en"', html)
    ids = re.findall(r'<(?:input|select|textarea)\b[^>]*\bid="([^"]+)"', html)
    assert len(ids) >= 5
    for control in ids:
        assert re.search(rf'<label[^>]*\bfor="{control}"', html), control
    for attrs, inner in re.findall(r"<button\b([^>]*)>([\s\S]*?)</button>", html):
        assert re.search(r'aria-label="[^"]+"', attrs) or re.sub(r"<[^>]+>", "", inner).strip(), attrs
    assert 'role="log"' in html
    assert 'role="status"' in html
    assert not re.search(r'<(?:script|link)\b[^>]*\b(?:src|href)="(?:https?:)?//', html)
    for name in ("app.js", "style.css", "demo-data.js"):
        asset = client.get(f"/{name}")
        assert asset.status_code == 200
        assert not re.search(r"API_KEY|sk-[A-Za-z0-9]", asset.text)


def test_responsive() -> None:
    client, _ = setup()
    assert '<meta name="viewport" content="width=device-width, initial-scale=1">' in client.get("/").text
    css = client.get("/style.css").text
    assert "@media" in css
    # A fixed width (not max-width, not a media query) wider than a phone would scroll.
    for px in re.findall(r"(?<![-\w(])(?:min-)?(?:width|inline-size):\s*(\d+)px", css):
        assert int(px) <= 375


def test_demo_page_lists_the_same_providers_as_the_server() -> None:
    source = (server.WEB_ROOT / "demo-data.js").read_text(encoding="utf-8").strip()
    prefix = "window.CHATBOT_DEMO = "
    assert source.startswith(prefix) and source.endswith(";")
    demo = json.loads(source[len(prefix) : -1])
    service = server.ChatService(server.RecordedConnections())
    assert demo["providers"] == service.providers()["providers"]
    for entry in server.PROVIDERS:
        assert demo["recordings"][entry.id] == entry.recording
