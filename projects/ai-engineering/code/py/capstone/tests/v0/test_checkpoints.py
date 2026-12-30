# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v0: real FastAPI surface, scoped credentials, SSE and provider seam."""

from __future__ import annotations

import json
import threading
import time
from typing import Any
from urllib.request import urlopen

from fastapi.testclient import TestClient

from bookrun.target import load
from capstone.tests._harness import (
    NOW,
    TENANT,
    USER,
    auth,
    frames,
    prepare,
    session_for,
)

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


def test_replay_returns_only_the_callers_own_events() -> None:
    prepared = prepare(v0, prompt="salary plan", tokens=["secret answer"])
    prepared.client.post(
        "/chat", headers=auth(prepared.token), json={"prompt": "salary plan"}
    )

    def replay(credential: str):
        res = prepared.client.get("/events?cursor=0", headers=auth(credential))
        assert res.status_code == 200
        return res

    assert "secret answer" in replay(prepared.token).text
    for user_id, tenant_id in [
        ("usr_bob", "team_other"),
        # The same user id in another tenant is another person.
        (USER, "team_other"),
        ("usr_bob", TENANT),
    ]:
        other = session_for(prepared, user_id, tenant_id)
        assert replay(other).json()["events"] == [], (user_id, tenant_id)


def test_a_session_signed_with_a_key_from_the_source_code_is_refused() -> None:
    def sign(manager: Any) -> str:
        return manager.create_session_token(
            USER, TENANT, scopes=["admin"], ttl_seconds=3600, now_seconds=NOW
        )

    unconfigured = v0.LoreService().auth
    for signer in [
        v0.LoreAuthManager("kestrel-secret-key-2026"),
        v0.LoreAuthManager(),
    ]:
        assert unconfigured.verify_session_token(sign(signer), NOW) is None
    own = unconfigured.verify_session_token(sign(unconfigured), NOW)
    assert own is not None and own.user_id == USER


def test_a_session_over_http_needs_the_development_flag() -> None:
    def ask(service: Any) -> int:
        body = {"userId": USER, "tenantId": TENANT, "scopes": ["admin"]}
        client = TestClient(v0.create_app(service))
        return client.post("/auth/session", json=body).status_code

    assert ask(v0.create_service()) == 403
    assert ask(v0.create_service(allow_dev_sessions=True)) == 200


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


def test_a_strange_header_or_body_is_refused_not_a_crash() -> None:
    prepared = prepare(v0, prompt="status", tokens=["ok"])
    for credential in ("lore.a.é", "lore.é.a"):
        assert prepared.service.auth.verify_session_token(credential, NOW) is None
        headers = {b"Authorization": f"Bearer {credential}".encode()}
        assert prepared.client.post("/chat", headers=headers).status_code == 401
    for body in ("null", "[]", '"text"', "{not json", ""):
        res = prepared.client.post("/chat", headers=auth(prepared.token), content=body)
        assert (res.status_code, res.json()) == (400, {"error": "prompt must be a non-empty string"})


def test_an_empty_scope_list_stays_empty() -> None:
    manager = v0.LoreAuthManager("test-secret")
    token = manager.create_session_token(USER, TENANT, access_groups=[], scopes=[], now_seconds=NOW)
    session = manager.verify_session_token(token, NOW)
    assert session is not None
    assert (session.scopes, session.access_groups) == ([], [])
