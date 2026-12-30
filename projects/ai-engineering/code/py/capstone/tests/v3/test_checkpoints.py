# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v3 = v2 + MCP over Streamable HTTP with scoped OAuth."""

from __future__ import annotations

import base64
import json
import re
from typing import Any
from urllib.parse import urlencode, urlparse

from bookrun.target import load
from capstone.tests._harness import (
    TENANT,
    auth,
    capabilities,
    prepare,
    session_for,
)

v3 = load("index")


def setup():
    prepared = prepare(v3, prompt="x", tokens=["y"])
    prepared.service.state["oauth"].register_client(
        "reader", "reader-secret", ["tools:read"], TENANT, ["tenant", "sre"]
    )
    prepared.service.state["retriever"].add_document(
        v3.KnowledgeDocument("doc_1", TENANT, "Runbook", "runbook steps", "public")
    )
    issued = request_token(
        prepared.client,
        {
            "grant_type": "client_credentials",
            "client_id": "reader",
            "client_secret": "reader-secret",
            "scope": "tools:read",
        },
    )
    return prepared, issued.json()["access_token"]


def request_token(
    client: Any, fields: dict[str, str], headers: dict[str, str] | None = None
) -> Any:
    """RFC 6749 section 4.4.2: a form-encoded token request."""
    return client.post(
        "/oauth/token",
        content=urlencode(fields),
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            **(headers or {}),
        },
    )


VERSION_KEY = "io.modelcontextprotocol/protocolVersion"
CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities"


def rpc(
    method: str,
    params: dict[str, Any] | None = None,
    meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if meta is None:
        meta = {VERSION_KEY: v3.MCP_PROTOCOL_VERSION, CAPABILITIES_KEY: {}}
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "method": method,
        "params": {**(params or {}), "_meta": meta},
    }


def post(
    client: Any,
    token: str,
    body: dict[str, Any],
    header_version: str | None = v3.MCP_PROTOCOL_VERSION,
) -> Any:
    headers = {**auth(token), "Content-Type": "application/json"}
    if header_version is not None:
        headers["MCP-Protocol-Version"] = header_version
    # The Mcp-Method and Mcp-Name headers a client mirrors from the body.
    if isinstance(body.get("method"), str):
        headers["Mcp-Method"] = body["method"]
    name = (body.get("params") or {}).get("name")
    if isinstance(name, str):
        headers["Mcp-Name"] = name
    return client.post("/mcp", headers=headers, json=body)


def test_capabilities_and_discovery() -> None:
    prepared, token = setup()
    assert {"agent.approval", "mcp.streamable-http", "mcp.scoped-oauth"}.issubset(
        set(capabilities(prepared.client))
    )
    discover = post(prepared.client, token, rpc("server/discover")).json()["result"]
    assert discover["resultType"] == "complete"
    assert discover["supportedVersions"] == [v3.MCP_PROTOCOL_VERSION]
    info = discover["_meta"]["io.modelcontextprotocol/serverInfo"]
    assert info["name"] == "lore-capstone"
    assert discover["ttlMs"] >= 0
    assert discover["cacheScope"] == "public"

    listed = post(prepared.client, token, rpc("tools/list")).json()["result"]
    assert listed["resultType"] == "complete"
    assert [t["name"] for t in listed["tools"]] == ["search_docs", "draft_ticket"]
    assert listed["tools"][0]["inputSchema"]["required"] == ["query"]
    assert listed["ttlMs"] >= 0
    assert listed["cacheScope"] == "private"


def test_search_uses_the_tenant_and_the_groups_of_the_token() -> None:
    prepared, token = setup()
    search = rpc(
        "tools/call", {"name": "search_docs", "arguments": {"query": "runbook"}}
    )
    found = post(prepared.client, token, search)
    assert found.status_code == 200
    result = found.json()["result"]
    assert result["resultType"] == "complete"
    assert result["isError"] is False
    assert "doc_1" in result["content"][0]["text"]

    oauth = prepared.service.state["oauth"]
    oauth.register_client("other", "other-secret", ["tools:read"], "team_other")
    other = oauth.issue_token("other", "other-secret", "tools:read")["accessToken"]
    nothing = post(prepared.client, other, search).json()["result"]
    assert nothing["content"][0]["text"] == "[]"


def test_a_ticket_waits_for_a_person_of_the_tenant() -> None:
    prepared, _token = setup()
    oauth = prepared.service.state["oauth"]
    oauth.register_client("writer", "writer-secret", ["tools:execute"], TENANT)
    writer = oauth.issue_token("writer", "writer-secret", "tools:execute")
    ticket = {"title": "Follow up", "body": "Details"}
    asked = post(
        prepared.client,
        writer["accessToken"],
        rpc("tools/call", {"name": "draft_ticket", "arguments": ticket}),
    ).json()["result"]
    assert asked["isError"] is False
    waiting = json.loads(asked["content"][0]["text"])
    assert waiting["status"] == "paused_for_approval"

    def approve(credential: str) -> Any:
        return prepared.client.post(
            "/agent/approve",
            headers=auth(credential),
            json={
                "callId": waiting["callId"],
                "approved": True,
                "idempotencyKey": "k1",
            },
        )

    assert approve(session_for(prepared, tenant_id="team_other")).status_code == 409
    approved = approve(prepared.token)
    assert approved.status_code == 200
    assert approved.json()["step"]["result"]["result"] == "ticket:Follow up"


def test_issues_random_tokens_and_stores_only_their_hash() -> None:
    prepared, token = setup()
    oauth = prepared.service.state["oauth"]

    def issue() -> str:
        return oauth.issue_token("reader", "reader-secret", "tools:read", 60, 1)[
            "accessToken"
        ]

    # Same client, same scope, same second: still two different tokens.
    assert issue() != issue()
    # 32 bytes are 43 characters of base64url.
    assert len(token) >= 43
    assert token not in f"{vars(oauth)}"


def test_scopes_are_enforced_at_http() -> None:
    prepared, token = setup()
    draft = rpc("tools/call", {"name": "draft_ticket", "arguments": {"title": "x"}})
    denied = post(prepared.client, token, draft)
    assert denied.status_code == 403
    assert 'error="insufficient_scope"' in denied.headers["WWW-Authenticate"]
    assert 'scope="tools:execute"' in denied.headers["WWW-Authenticate"]
    assert (
        'resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"'
        in denied.headers["WWW-Authenticate"]
    )
    assert "code" not in denied.json()["error"]
    anonymous = post(prepared.client, "bad", draft)
    assert anonymous.status_code == 401
    assert anonymous.headers["WWW-Authenticate"].startswith("Bearer ")


def test_each_protocol_error_has_its_code_and_its_http_status() -> None:
    prepared, token = setup()

    def outcome(
        body: dict[str, Any], header: str | None = v3.MCP_PROTOCOL_VERSION
    ) -> tuple[int, int]:
        res = post(prepared.client, token, body, header)
        return res.status_code, res.json()["error"]["code"]

    old: dict[str, Any] = {VERSION_KEY: "2025-11-25", CAPABILITIES_KEY: {}}
    malformed = {"jsonrpc": "1.0", "id": 1, "method": "tools/list"}
    assert outcome(malformed) == (400, -32600)
    assert outcome(rpc("tools/delete")) == (404, -32601)
    assert outcome(rpc("tools/call", {"name": "nope"})) == (200, -32602)
    assert outcome(rpc("tools/list", {}, old), "2025-11-25") == (400, -32022)


def test_requires_both_meta_fields_and_a_header_that_says_the_same() -> None:
    prepared, token = setup()

    def outcome(
        body: dict[str, Any], header: str | None = v3.MCP_PROTOCOL_VERSION
    ) -> tuple[int, int]:
        res = post(prepared.client, token, body, header)
        return res.status_code, res.json()["error"]["code"]

    missing = (400, -32602)
    assert outcome(rpc("tools/list", {}, {})) == missing
    version = {VERSION_KEY: v3.MCP_PROTOCOL_VERSION}
    assert outcome(rpc("tools/list", {}, version)) == missing
    # _meta next to params instead of inside it does not count.
    body = rpc("tools/list")
    body["_meta"] = body.pop("params")["_meta"]
    assert outcome(body) == missing

    mismatch = (400, -32020)
    old: dict[str, Any] = {VERSION_KEY: "2025-11-25", CAPABILITIES_KEY: {}}
    assert outcome(rpc("tools/list", {}, old)) == mismatch
    assert outcome(rpc("tools/list"), "2025-11-25") == mismatch
    assert outcome(rpc("tools/list"), None) == mismatch


def test_a_header_that_differs_from_the_body_is_refused() -> None:
    import base64

    prepared, token = setup()
    call = rpc("tools/call", {"name": "search_docs", "arguments": {"query": "x"}})

    def outcome(
        extra: dict[str, str], body: dict[str, Any] | None = None
    ) -> tuple[int, int]:
        headers = {
            **auth(token),
            "Content-Type": "application/json",
            "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
            **extra,
        }
        res = prepared.client.post("/mcp", headers=headers, json=body or call)
        return res.status_code, (res.json().get("error") or {}).get("code", 0)

    assert outcome({"Mcp-Name": "search_docs"}) == (400, -32020)
    assert outcome({"Mcp-Method": "tools/list", "Mcp-Name": "search_docs"}) == (
        400,
        -32020,
    )
    assert outcome({"Mcp-Method": "tools/call", "Mcp-Name": "draft_ticket"}) == (
        400,
        -32020,
    )
    # A name sent in the base64 form is decoded before the comparison.
    encoded = "=?base64?" + base64.b64encode(b"search_docs").decode() + "?="
    assert outcome({"Mcp-Method": "tools/call", "Mcp-Name": encoded}) == (200, 0)
    # An inconsistent request is refused as inconsistent, even in a version v3
    # does not speak: -32020 comes before -32022.
    old: dict[str, Any] = {VERSION_KEY: "2025-11-25", CAPABILITIES_KEY: {}}
    old_list = rpc("tools/list", {}, old)
    stale = {"MCP-Protocol-Version": "2025-11-25", "Mcp-Method": "tools/call"}
    assert outcome(stale, old_list) == (400, -32020)


def test_a_request_from_another_origin_is_refused() -> None:
    prepared, token = setup()
    headers = {
        **auth(token),
        "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
        "Mcp-Method": "tools/list",
    }

    def status(origin: str) -> int:
        res = prepared.client.post(
            "/mcp", headers={**headers, "Origin": origin}, json=rpc("tools/list")
        )
        return res.status_code

    assert status("https://evil.example") == 403
    assert status("http://localhost") == 200


def test_a_rebound_host_name_is_refused() -> None:
    # In a DNS rebinding attack the attacker's name points at your server, so the page's
    # Origin and the request's Host are the same wrong name.
    prepared, token = setup()
    rebound = {"Host": "evil.example", "Origin": "http://evil.example"}
    headers = {
        **auth(token),
        "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
        "Mcp-Method": "tools/list",
    }
    call = lambda: prepared.client.post("/mcp", headers={**headers, **rebound}, json=rpc("tools/list"))
    assert call().status_code == 403
    metadata = prepared.client.get("/.well-known/oauth-authorization-server", headers=rebound)
    assert metadata.status_code == 403
    # A name you set yourself is yours.
    prepared.service.state["public_hosts"].add("evil.example")
    assert call().status_code == 200


def test_tool_failures_are_iserror_results() -> None:
    prepared, token = setup()
    tool = prepared.service.state["mcp"].tools["search_docs"]

    def failing_handler(_args: dict[str, Any], _record: Any) -> None:
        raise RuntimeError("backend offline")

    tool["handler"] = failing_handler
    failed = post(
        prepared.client,
        token,
        rpc("tools/call", {"name": "search_docs", "arguments": {"query": "x"}}),
    )
    assert failed.status_code == 200
    body = failed.json()
    assert body["result"]["isError"] is True
    assert "backend offline" in body["result"]["content"][0]["text"]


def test_issues_tokens_the_way_rfc_6749_asks_and_refuses_the_rest() -> None:
    prepared, _token = setup()
    reader = {
        "grant_type": "client_credentials",
        "client_id": "reader",
        "client_secret": "reader-secret",
        "scope": "tools:read",
    }
    ok = request_token(prepared.client, reader)
    assert ok.status_code == 200
    assert ok.headers["Cache-Control"] == "no-store"
    body = ok.json()
    assert body["token_type"] == "Bearer"
    assert body["expires_in"] == 3600
    assert body["scope"] == "tools:read"
    assert body["access_token"].startswith("mcp_")

    # The same client, authenticated with HTTP Basic instead of the body.
    basic = base64.b64encode(b"reader:reader-secret").decode()
    via_basic = request_token(
        prepared.client,
        {"grant_type": "client_credentials", "scope": "tools:read"},
        {"Authorization": f"Basic {basic}"},
    )
    assert via_basic.status_code == 200

    def error(res: Any) -> tuple[int, str]:
        return res.status_code, res.json()["error"]

    # A JSON body is not a token request.
    as_json = prepared.client.post(
        "/oauth/token", json={"grant_type": "client_credentials"}
    )
    assert error(as_json) == (400, "invalid_request")
    password = {**reader, "grant_type": "password"}
    assert error(request_token(prepared.client, password)) == (
        400,
        "unsupported_grant_type",
    )
    wrong = {**reader, "client_secret": "wrong"}
    assert error(request_token(prepared.client, wrong)) == (401, "invalid_client")
    too_much = {**reader, "scope": "tools:execute"}
    assert error(request_token(prepared.client, too_much)) == (400, "invalid_scope")


def test_get_and_delete_on_the_endpoint_get_405() -> None:
    prepared, _token = setup()
    for method in ("GET", "DELETE"):
        res = prepared.client.request(method, "/mcp")
        assert res.status_code == 405, method
        assert "POST" in res.headers.get("allow", "")


def test_names_its_protected_resource_metadata_in_the_401() -> None:
    prepared, _token = setup()
    anonymous = post(prepared.client, "bad-token", rpc("tools/list"))
    assert anonymous.status_code == 401
    match = re.search(
        r'resource_metadata="([^"]+)"', anonymous.headers["WWW-Authenticate"]
    )
    assert match, "the 401 names no resource_metadata"
    path = urlparse(match.group(1)).path
    assert path == "/.well-known/oauth-protected-resource/mcp"

    metadata = prepared.client.get(path).json()
    assert urlparse(metadata["resource"]).path == "/mcp"
    assert "tools:read" in metadata["scopes_supported"]
    root = prepared.client.get("/.well-known/oauth-protected-resource").json()
    assert root == metadata

    # The authorization server it names says where its token endpoint is.
    server = prepared.client.get("/.well-known/oauth-authorization-server").json()
    assert server["issuer"] == metadata["authorization_servers"][0]
    assert urlparse(server["token_endpoint"]).path == "/oauth/token"


def test_broken_encodings_are_refused_not_a_crash() -> None:
    prepared = prepare(v3, prompt="x", tokens=["y"])
    for value in ("=?base64?a?=", "=?base64?/w==?=", "=?base64?é?="):
        assert v3.decode_mcp_header(value) == value

    def token(basic: str, body: bytes = b"grant_type=client_credentials&scope=tools%3Aread") -> Any:
        return prepared.client.post(
            "/oauth/token",
            content=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Authorization": f"Basic {basic}",
            },
        )

    stray_percent = base64.b64encode(b"client%:50%zz").decode()
    for basic in (stray_percent, "***", "/w=="):
        assert token(basic).status_code == 401
    assert token("", b"grant_type=\xff\xfe").status_code == 400


def test_advertises_only_scopes_that_a_route_uses() -> None:
    prepared = prepare(v3, prompt="x", tokens=["y"])
    scopes = prepared.client.get("/capabilities").json()["scopes"]
    assert "tools:read" in scopes
    assert "mcp:register" not in scopes
