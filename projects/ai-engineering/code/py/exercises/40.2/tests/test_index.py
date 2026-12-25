"""Tests for Exercise 40.2: JSON-RPC MCP Dispatcher."""

from collections.abc import Callable
from typing import Any

from bookrun.target import load

ex = load("index")

SCHEMA_TOOL: dict[str, Any] = {
    "name": "fetch_schema",
    "description": "Get database table schema",
    "input_schema": {
        "type": "object",
        "properties": {"table": {"type": "string"}},
        "required": ["table"],
    },
}


def dispatcher_with(handler: Callable[[dict[str, Any]], str]) -> Any:
    dispatcher = ex.McpDispatcher()
    dispatcher.register(**SCHEMA_TOOL, handler=handler)
    return dispatcher


def test_handles_valid_tools_list_and_call_json_rpc() -> None:
    def schema_handler(args: dict[str, Any]) -> str:
        return f"Schema for {args.get('table')}: 5 columns"

    dispatcher = dispatcher_with(schema_handler)

    # 1. tools/list
    listed = dispatcher.dispatch({"jsonrpc": "2.0", "id": 101, "method": "tools/list"})
    assert listed["status"] == 200
    assert listed["body"]["id"] == 101
    assert "error" not in listed["body"]
    result = listed["body"]["result"]
    assert result["resultType"] == "complete"
    assert result["tools"] == [
        {
            "name": SCHEMA_TOOL["name"],
            "description": SCHEMA_TOOL["description"],
            "inputSchema": SCHEMA_TOOL["input_schema"],
        }
    ]
    assert result["ttlMs"] >= 0
    assert result["cacheScope"] in ("public", "private")

    # 2. tools/call
    called = dispatcher.dispatch(
        {
            "jsonrpc": "2.0",
            "id": 102,
            "method": "tools/call",
            "params": {"name": "fetch_schema", "arguments": {"table": "users"}},
        }
    )
    assert called["status"] == 200
    assert "error" not in called["body"]
    result = called["body"]["result"]
    assert result["resultType"] == "complete"
    assert "Schema for users" in result["content"][0]["text"]
    assert result.get("isError", False) is False


def test_keeps_the_three_protocol_errors_apart() -> None:
    dispatcher = ex.McpDispatcher()

    # Malformed envelope
    invalid_version = dispatcher.dispatch(
        {"jsonrpc": "1.0", "id": 1, "method": "tools/list"}
    )
    assert invalid_version["status"] == 400
    assert invalid_version["body"]["error"]["code"] == -32600

    # Unknown method
    unknown_method = dispatcher.dispatch(
        {"jsonrpc": "2.0", "id": 2, "method": "tools/delete"}
    )
    assert unknown_method["status"] == 404
    assert unknown_method["body"]["error"]["code"] == -32601

    # Unknown tool: the method is known, its params are not valid
    unknown_tool = dispatcher.dispatch(
        {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "non_existent"},
        }
    )
    assert unknown_tool["status"] == 200
    assert unknown_tool["body"]["error"]["code"] == -32602


def test_reports_a_tool_that_raises_as_a_result_with_is_error() -> None:
    def offline(_args: dict[str, Any]) -> str:
        raise RuntimeError("database offline")

    failed = dispatcher_with(offline).dispatch(
        {
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {"name": "fetch_schema", "arguments": {"table": "users"}},
        }
    )
    assert failed["status"] == 200
    assert "error" not in failed["body"]
    result = failed["body"]["result"]
    assert result["isError"] is True
    assert "database offline" in result["content"][0]["text"]
