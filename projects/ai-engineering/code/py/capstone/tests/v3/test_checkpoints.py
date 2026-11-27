# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v3 = v2 + MCP over Streamable HTTP with scoped OAuth."""

from __future__ import annotations

from typing import Any

from bookrun.target import load
from capstone.tests._harness import TENANT, auth, capabilities, prepare

v3 = load("index")


def setup():
    prepared = prepare(v3, prompt="x", tokens=["y"])
    prepared.service.state["oauth"].register_client(
        "reader", "reader-secret", ["tools:read"], TENANT, ["tenant", "sre"]
    )
    prepared.service.state["retriever"].add_document(
        v3.KnowledgeDocument("doc_1", TENANT, "Runbook", "runbook steps", "public")
    )
    issued = prepared.client.post(
        "/oauth/token",
        json={
            "grantType": "client_credentials",
            "clientId": "reader",
            "clientSecret": "reader-secret",
            "scope": "tools:read",
        },
    )
    return prepared, issued.json()["accessToken"]


def rpc(method: str, params: dict[str, object] | None = None) -> dict[str, object]:
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "method": method,
        "params": params or {},
        "_meta": {"io.modelcontextprotocol/protocolVersion": v3.MCP_PROTOCOL_VERSION},
    }


def post(client: Any, token: str, body: dict[str, object]):
    return client.post(
        "/mcp",
        headers={
            **auth(token),
            "Content-Type": "application/json",
            "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
        },
        json=body,
    )


def test_capabilities_and_discovery() -> None:
    prepared, token = setup()
    assert {"agent.approval", "mcp.streamable-http", "mcp.scoped-oauth"}.issubset(
        set(capabilities(prepared.client))
    )
    discover = post(prepared.client, token, rpc("server/discover")).json()
    assert discover["result"]["supportedVersions"] == [v3.MCP_PROTOCOL_VERSION]
    listed = post(prepared.client, token, rpc("tools/list")).json()
    assert [t["name"] for t in listed["result"]["tools"]] == [
        "search_docs",
        "draft_ticket",
    ]


def test_http_scope_denial_and_protocol_errors() -> None:
    prepared, token = setup()
    denied = post(
        prepared.client,
        token,
        rpc("tools/call", {"name": "draft_ticket", "arguments": {"title": "x"}}),
    )
    assert denied.status_code == 403
    assert "insufficient_scope" in denied.headers["WWW-Authenticate"]
    assert post(prepared.client, "bad", rpc("tools/list")).status_code == 401
    unknown = post(prepared.client, token, rpc("tools/call", {"name": "nope"})).json()
    assert unknown["error"]["code"] == -32602
    old = post(
        prepared.client,
        token,
        {
            **rpc("tools/list"),
            "_meta": {"io.modelcontextprotocol/protocolVersion": "2025-11-25"},
        },
    ).json()
    assert old["error"]["code"] == -32022


def test_tool_failures_are_iserror_results() -> None:
    prepared, token = setup()
    tool = prepared.service.state["mcp"].tools["search_docs"]

    def failing_handler(args: dict[str, Any]) -> None:
        raise RuntimeError("backend offline")

    tool["handler"] = failing_handler
    body = post(
        prepared.client,
        token,
        rpc("tools/call", {"name": "search_docs", "arguments": {"query": "x"}}),
    ).json()
    assert body["result"]["isError"] is True
    assert "backend offline" in body["result"]["content"][0]["text"]
