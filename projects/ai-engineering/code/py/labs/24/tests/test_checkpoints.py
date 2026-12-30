"""Tests for Lab 24: MCP 2026-07-28 server and client."""

from __future__ import annotations

import json
from typing import Any, cast

from bookrun.target import load

mod = load("server")


def test_checkpoint_1_discover_and_tools_list():
    server = mod.KestrelMcpServer()
    client = mod.KestrelMcpClient(server)

    discovery = client.send_request("server/discover")
    assert discovery.result is not None
    info = cast(dict[str, Any], discovery.result)
    assert info["resultType"] == "complete"
    assert info["supportedVersions"] == ["2026-07-28"]
    assert info["_meta"]["io.modelcontextprotocol/serverInfo"]["name"] == "kestrel-mcp-server"

    tool_list = client.send_request("tools/list")
    assert tool_list.result is not None
    for cacheable in (discovery.result, tool_list.result):
        hints = cast(dict[str, Any], cacheable)
        assert hints["ttlMs"] >= 0
        assert hints["cacheScope"] in ("public", "private")
    tools = cast(dict[str, list[dict[str, str]]], tool_list.result)["tools"]
    assert [t["name"] for t in tools] == ["kestrel_get_incident", "kestrel_escalate_incident"]


def test_checkpoint_2_tools_call():
    server = mod.KestrelMcpServer()
    client = mod.KestrelMcpClient(server)

    get_res = client.send_request(
        "tools/call",
        {"name": "kestrel_get_incident", "arguments": {"incident_id": "INC-551"}},
    )
    assert get_res.result is not None
    res_dict = cast(dict[str, Any], get_res.result)
    assert res_dict["resultType"] == "complete"
    assert res_dict["isError"] is False
    data = json.loads(res_dict["content"][0]["text"])
    assert data["id"] == "INC-551"
    assert data["severity"] == "P2"

    esc_res = client.send_request(
        "tools/call",
        {"name": "kestrel_escalate_incident", "arguments": {"incident_id": "INC-551", "reason": "Customer portal down"}},
    )
    assert esc_res.result is not None
    esc_data = json.loads(cast(dict[str, Any], esc_res.result)["content"][0]["text"])
    assert esc_data["severity"] == "P1"
    assert esc_data["oncallNotified"] is True


def test_checkpoint_3_error_codes():
    server = mod.KestrelMcpServer()
    client = mod.KestrelMcpClient(server)

    err_res = client.send_request("tools/call", {"name": "non_existent_tool", "arguments": {}})
    assert err_res.error is not None
    assert err_res.error["code"] == -32602
    assert "Unknown tool" in err_res.error["message"]

    method_res = client.send_request("no/such/method")
    assert method_res.error is not None
    assert method_res.error["code"] == -32601


def test_checkpoint_4_version_and_meta_validation():
    server = mod.KestrelMcpServer()
    client = mod.KestrelMcpClient(server)

    old = mod.KestrelMcpClient(server, "1900-01-01")
    version_res = old.send_request("tools/list")
    assert version_res.error is not None
    assert version_res.error["code"] == -32022
    assert version_res.error["data"]["supported"] == ["2026-07-28"]

    no_meta = server.handle_request(mod.McpRequest(jsonrpc="2.0", id=9, method="tools/list"))
    assert no_meta.error is not None
    assert no_meta.error["code"] == -32602

    # An argument that the tool's schema requires is missing or empty.
    for name, args in (
        ("kestrel_get_incident", {}),
        ("kestrel_get_incident", {"incident_id": ""}),
        ("kestrel_escalate_incident", {"incident_id": "INC-551"}),
        ("kestrel_escalate_incident", {"incident_id": "INC-551", "reason": ""}),
    ):
        exec_error = client.send_request("tools/call", {"name": name, "arguments": args})
        assert exec_error.result is not None
        assert exec_error.result["isError"] is True, (name, args)
