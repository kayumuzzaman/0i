# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v0: real FastAPI surface, scoped credentials, SSE and provider seam."""

from __future__ import annotations

import json
import threading
import time
from urllib.request import urlopen

from bookrun.target import load
from capstone.tests._harness import TENANT, USER, auth, frames, prepare

v0 = load("index")


def test_scoped_token_lifecycle() -> None:
    manager = v0.LoreAuthManager("test-secret")
    token = manager.create_session_token(
        USER,
        TENANT,
        role="admin",
        access_groups=["sre"],
        scopes=["chat:read"],
        ttl_seconds=3600,
        now_seconds=1000,
    )
    session = manager.verify_session_token(token, 2000)
    assert session is not None
    assert session.scopes == ["chat:read"]
    assert manager.verify_session_token(token, 5000) is None
    assert manager.verify_session_token(f"{token}x", 2000) is None
    assert manager.verify_session_token(token.replace("lore.", "evil."), 2000) is None


def test_sse_stream_and_cursor_replay() -> None:
    prepared = prepare(v0, prompt="status", tokens=["He", "llo"])
    res = prepared.client.post(
        "/chat", headers=auth(prepared.token), json={"prompt": "status"}
    )
    assert res.status_code == 200
    parsed = frames(res.text)
    assert [f["event"] for f in parsed] == ["meta", "token", "token", "usage", "finish"]
    assert parsed[0]["data"]["requestKey"] == prepared.key
    assert [f["data"]["token"] for f in parsed[1:3]] == ["He", "llo"]
    assert parsed[3]["data"]["outputTokens"] == 2
    replay = prepared.client.get("/events?cursor=1", headers=auth(prepared.token))
    assert [e["id"] for e in replay.json()["events"]] == [2, 3, 4, 5]


def test_access_denial() -> None:
    prepared = prepare(v0, prompt="status", tokens=["ok"])
    limited = prepared.service.auth.create_session_token(
        USER,
        TENANT,
        scopes=["events:read"],
        ttl_seconds=3600,
        now_seconds=1_000_000,
    )

    def chat(token: str, tenant: str):
        return prepared.client.post(
            "/chat", headers=auth(token), json={"prompt": "status", "tenantId": tenant}
        )

    assert chat(limited, TENANT).status_code == 403
    assert chat(prepared.token, "other-tenant").status_code == 403
    assert chat("bogus", TENANT).status_code == 401


def test_real_uvicorn_loopback_server() -> None:
    prepared = prepare(v0, prompt="x", tokens=["y"])
    server = v0.start_server(prepared.app, port=0)

    def serve() -> None:
        server.run()

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.02)
    assert server.started
    sock = server.servers[0].sockets[0]
    port = sock.getsockname()[1]
    try:
        with urlopen(f"http://127.0.0.1:{port}/capabilities", timeout=5) as res:
            body = json.loads(res.read())
            assert "auth.scoped-sessions" in body["capabilities"]
    finally:
        server.should_exit = True
        thread.join(timeout=5)


def test_missing_fixture_fails_at_the_typed_seam() -> None:
    service = v0.LoreService()
    request = service.build_chat_request(model="m", prompt="p", tenant_id=TENANT)
    import pytest

    with pytest.raises(v0.ProviderFixtureMissingError):
        v0.RecordedProvider().complete(request)
