"""Tests for Lab 40: MCP Server with OAuth & Ambient Digest Gateway."""

import base64
from typing import Any

import pytest

from bookrun.target import load

lab = load("mcp_ambient_gateway")


def test_checkpoint_1_registers_clients_and_issues_scoped_tokens() -> None:
    gateway = lab.McpAmbientGateway()
    gateway.register_client(
        "ide-agent", "secret-agent-key", ["tools:read", "tools:execute"]
    )

    now = 200000
    token = gateway.issue_token(
        "ide-agent", "secret-agent-key", "tools:read", 3600, now
    )
    # The token works until it expires.
    list_request = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
    assert gateway.handle_json_rpc(list_request, token, now + 3599)["status"] == 200
    expired = gateway.handle_json_rpc(list_request, token, now + 3600)
    assert expired["status"] == 401
    assert expired["wwwAuthenticate"].startswith("Bearer ")

    # Random, so a second token of the same second differs; only a hash is kept.
    second = gateway.issue_token(
        "ide-agent", "secret-agent-key", "tools:read", 3600, now
    )
    assert second != token
    # 32 bytes are 43 characters of base64url.
    assert len(token) >= 43
    assert token not in f"{vars(gateway)}"

    with pytest.raises(ValueError, match="Invalid credentials"):
        gateway.issue_token("ide-agent", "wrong-secret", "tools:read", 3600, now)

    with pytest.raises(PermissionError, match="Unauthorized scope"):
        gateway.issue_token("ide-agent", "secret-agent-key", "admin:all", 3600, now)


def test_checkpoint_2_dispatches_json_rpc_tools_list_and_call() -> None:
    gateway = lab.McpAmbientGateway()
    gateway.register_client("client-dev", "sec-123", ["tools:read"])
    token = gateway.issue_token("client-dev", "sec-123", "tools:read")

    def inspect_handler(_args: dict[str, Any]) -> str:
        return "Topology: 3 zones, 12 nodes active."

    def drain_handler(_args: dict[str, Any]) -> str:
        return "Node drained."

    def metrics_handler(_args: dict[str, Any]) -> str:
        raise RuntimeError("metrics store offline")

    gateway.register_tool(
        lab.McpToolDeclaration(
            name="inspect_topology",
            description="Inspect cluster network topology",
            input_schema={"type": "object"},
            required_scope="tools:read",
            handler=inspect_handler,
        )
    )

    gateway.register_tool(
        lab.McpToolDeclaration(
            name="drain_node",
            description="Drain Kubernetes node",
            input_schema={"type": "object"},
            required_scope="tools:admin",
            handler=drain_handler,
        )
    )

    gateway.register_tool(
        lab.McpToolDeclaration(
            name="read_metrics",
            description="Read cluster metrics",
            input_schema={"type": "object"},
            required_scope="tools:read",
            handler=metrics_handler,
        )
    )

    def send(
        method: str,
        params: dict[str, Any] | None = None,
        bearer: str | None = token,
        jsonrpc: str = "2.0",
    ) -> dict[str, Any]:
        request = {"jsonrpc": jsonrpc, "id": 7, "method": method, "params": params or {}}
        return gateway.handle_json_rpc(request, bearer_token=bearer)

    # 1. tools/list
    listed = send("tools/list")
    assert listed["status"] == 200
    result = listed["body"]["result"]
    assert result["resultType"] == "complete"
    assert len(result["tools"]) == 3
    assert result["tools"][0]["inputSchema"] == {"type": "object"}
    assert result["ttlMs"] >= 0
    assert result["cacheScope"] in ("public", "private")

    # 2. tools/call with authorized scope
    called = send("tools/call", {"name": "inspect_topology"})
    assert called["status"] == 200
    assert "error" not in called["body"]
    assert "Topology: 3 zones" in called["body"]["result"]["content"][0]["text"]

    # 3. tools/call lacking scope: HTTP 403 with a challenge
    denied = send("tools/call", {"name": "drain_node"})
    assert denied["status"] == 403
    assert 'error="insufficient_scope"' in denied["wwwAuthenticate"]
    assert 'scope="tools:admin"' in denied["wwwAuthenticate"]

    # 4. no token, or one that was never issued: HTTP 401 with a challenge
    anonymous = send("tools/list", bearer=None)
    assert anonymous["status"] == 401
    assert anonymous["wwwAuthenticate"].startswith("Bearer ")
    assert send("tools/list", bearer="mcp_access_guess")["status"] == 401

    # 5. protocol errors
    unknown_tool = send("tools/call", {"name": "nope"})
    assert unknown_tool["status"] == 200
    assert unknown_tool["body"]["error"]["code"] == -32602
    unknown_method = send("tools/delete")
    assert unknown_method["status"] == 404
    assert unknown_method["body"]["error"]["code"] == -32601
    malformed = send("tools/list", jsonrpc="1.0")
    assert malformed["status"] == 400
    assert malformed["body"]["error"]["code"] == -32600

    # 6. a tool that raises: a result with isError
    failed = send("tools/call", {"name": "read_metrics"})
    assert failed["status"] == 200
    assert "error" not in failed["body"]
    failure = failed["body"]["result"]
    assert failure["isError"] is True
    assert "metrics store offline" in failure["content"][0]["text"]


def test_checkpoint_3_transcribes_audio_and_aggregates_ambient_digests() -> None:
    gateway = lab.McpAmbientGateway()

    # Voice transcription
    fake_audio = base64.b64encode(b"audio-pcm-data").decode("utf-8")
    voice = gateway.transcribe_voice_audio(fake_audio)
    assert "auth-service P99 latency degraded" in voice["text"]
    assert voice["confidence"] > 0.9

    # Ambient digest
    events = [
        lab.AmbientIncidentEvent(
            source="datadog",
            severity="HIGH",
            message="Error spike in payment-gateway",
        ),
        lab.AmbientIncidentEvent(
            source="slack", severity="LOW", message="Oncall rotation scheduled"
        ),
    ]

    digest1 = gateway.generate_ambient_digest(
        "team-payment", events, "key-sched-44"
    )
    assert digest1["isCached"] is False
    assert "2 events processed, 1 critical" in digest1["summary"]

    # Idempotent retry returns cached digest
    digest2 = gateway.generate_ambient_digest(
        "team-payment", events, "key-sched-44"
    )
    assert digest2["isCached"] is True
    assert digest2["digestId"] == digest1["digestId"]

    # The key names the job and the hour, so another team may send the same one.
    other = gateway.generate_ambient_digest("team-search", [], "key-sched-44")
    assert other["isCached"] is False
    assert "Team team-search" in other["summary"]
    assert other["digestId"] != digest1["digestId"]
