"""Tests for Chapter 40 examples (Lore MCP & Ambient Services)."""

import re
import runpy
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any


def test_chapter40_example_output_matches_recorded_txt() -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    py_script = repo_root / "code" / "py" / "examples" / "40" / "lore_mcp.py"
    expected_txt = repo_root / "code" / "py" / "examples" / "40" / "lore_mcp.txt"

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


SCRIPT = Path(__file__).resolve().parent.parent / "examples" / "40" / "lore_mcp.py"


def metrics_service(execute: Callable[[dict[str, Any]], str]) -> tuple[dict[str, Any], Any]:
    example = runpy.run_path(str(SCRIPT))
    service = example["LoreMcpService"]()
    service.register_tool(
        example["McpTool"](
            name="get_metrics",
            description="Read metrics",
            input_schema={"type": "object"},
            required_scope="tools:read",
            execute=execute,
        )
    )
    return example, service


def test_enforces_oauth_scope_restrictions_on_tools_call() -> None:
    example, service = metrics_service(lambda _args: "p99=12ms")
    request = example["mcp_request"](10, "tools/call", {"name": "get_metrics"})

    # Authorized call
    res = service.handle_json_rpc(request, service.issue_token("client-1", ["tools:read"]))
    assert res["status"] == 200
    assert res["body"]["result"] == {
        "resultType": "complete",
        "content": [{"type": "text", "text": "p99=12ms"}],
        "isError": False,
    }

    # Calls without a token, and with one that was never issued
    assert service.handle_json_rpc(request)["status"] == 401
    assert service.handle_json_rpc(request, "mcp_tok_client-1")["status"] == 401


def test_issues_random_tokens_and_stores_only_their_hash() -> None:
    _, service = metrics_service(lambda _args: "p99=12ms")
    first = service.issue_token("client-1", ["tools:read"])
    second = service.issue_token("client-1", ["tools:read"])
    assert first != second
    assert re.fullmatch(r"mcp_tok_[\w-]{43}", first)
    assert first not in f"{vars(service)}"


def test_missing_scope_is_http_403_and_the_digest_is_weekly() -> None:
    example, service = metrics_service(lambda _args: "p99=12ms")
    ran: list[str] = []

    def execute(_args: object) -> str:
        ran.append("x")
        return "cordoned"

    service.register_tool(
        example["McpTool"](
            name="cordon_node",
            description="Cordon a node",
            input_schema={"type": "object"},
            required_scope="tools:admin",
            execute=execute,
        )
    )
    request = example["mcp_request"](12, "tools/call", {"name": "cordon_node"})
    res = service.handle_json_rpc(request, service.issue_token("client-1", ["tools:read"]))
    assert res["status"] == 403
    assert res["wwwAuthenticate"] == 'Bearer error="insufficient_scope", scope="tools:admin"'
    assert "body" not in res
    assert ran == []
    digest = service.trigger_ambient_digest("infra", 15, "k")
    assert "Weekly Digest" in digest["summary"]
    # A retry gets the stored digest; another team with the same key does not.
    assert service.trigger_ambient_digest("infra", 99, "k") is digest
    other = service.trigger_ambient_digest("payments", 3, "k")
    assert "Team payments: Processed 3" in other["summary"]


def test_lists_tools_with_their_schema_and_the_caching_hints() -> None:
    example, service = metrics_service(lambda _args: "p99=12ms")
    token = service.issue_token("client-1", ["tools:read"])
    res = service.handle_json_rpc(example["mcp_request"](1, "tools/list"), token)
    assert res["body"]["result"] == {
        "resultType": "complete",
        "tools": [
            {
                "name": "get_metrics",
                "description": "Read metrics",
                "inputSchema": {"type": "object"},
            }
        ],
        "ttlMs": 300_000,
        "cacheScope": "private",
    }


def test_keeps_protocol_errors_and_tool_failures_apart() -> None:
    def offline(_args: dict[str, Any]) -> str:
        raise RuntimeError("database offline")

    example, service = metrics_service(offline)
    token = service.issue_token("client-1", ["tools:read"])

    def send(
        method: str,
        params: dict[str, Any] | None = None,
        meta: dict[str, Any] | None = None,
    ) -> tuple[int, int]:
        request = example["mcp_request"](1, method, params)
        if meta is not None:
            request["params"]["_meta"] = meta
        res = service.handle_json_rpc(request, token)
        return res["status"], res["body"]["error"]["code"]

    assert send("tools/delete") == (404, -32601)
    assert send("tools/call", {"name": "nope"}) == (200, -32602)
    assert send("tools/list", {}, {}) == (400, -32602)
    old: dict[str, Any] = {
        "io.modelcontextprotocol/protocolVersion": "2025-11-25",
        "io.modelcontextprotocol/clientCapabilities": {},
    }
    assert send("tools/list", {}, old) == (400, -32022)

    failed = service.handle_json_rpc(
        example["mcp_request"](1, "tools/call", {"name": "get_metrics"}), token
    )
    assert failed["status"] == 200
    assert failed["body"]["result"] == {
        "resultType": "complete",
        "content": [{"type": "text", "text": "Tool failed: database offline"}],
        "isError": True,
    }
