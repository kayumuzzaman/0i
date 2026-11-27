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
    assert "mcp_access_ide-agent" in token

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

    # 1. tools/list
    list_res = gateway.handle_json_rpc(
        {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
    )
    assert "error" not in list_res
    tools = list_res["result"]["tools"]
    assert len(tools) == 2

    # 2. tools/call with authorized scope
    call_res = gateway.handle_json_rpc(
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": "inspect_topology"},
        },
        bearer_token=token,
    )
    assert "error" not in call_res
    content = call_res["result"]["content"]
    assert "Topology: 3 zones" in content[0]["text"]

    # 3. tools/call lacking scope
    unauth_res = gateway.handle_json_rpc(
        {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "drain_node"},
        },
        bearer_token=token,
    )
    assert unauth_res.get("error", {}).get("code") == -32003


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
