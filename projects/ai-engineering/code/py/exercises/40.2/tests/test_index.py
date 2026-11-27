"""Tests for Exercise 40.2: JSON-RPC MCP Dispatcher."""

from typing import Any

from bookrun.target import load

ex = load("index")


def test_handles_valid_tools_list_and_call_json_rpc() -> None:
    def schema_handler(args: dict[str, Any]) -> str:
        return f"Schema for {args.get('table')}: 5 columns"

    dispatcher = ex.McpDispatcher()
    dispatcher.register(
        name="fetch_schema",
        description="Get database table schema",
        handler=schema_handler,
    )

    # 1. tools/list
    list_res = dispatcher.dispatch(
        {"jsonrpc": "2.0", "id": 101, "method": "tools/list"}
    )
    assert "error" not in list_res
    assert list_res["result"]["tools"][0]["name"] == "fetch_schema"

    # 2. tools/call
    call_res = dispatcher.dispatch(
        {
            "jsonrpc": "2.0",
            "id": 102,
            "method": "tools/call",
            "params": {"name": "fetch_schema", "arguments": {"table": "users"}},
        }
    )
    assert "error" not in call_res
    assert "Schema for users" in call_res["result"]["content"][0]["text"]


def test_returns_errors_for_malformed_requests_or_missing_tools() -> None:
    dispatcher = ex.McpDispatcher()

    # Invalid version
    invalid_ver = dispatcher.dispatch(
        {"jsonrpc": "1.0", "id": 1, "method": "tools/list"}
    )
    assert invalid_ver["error"]["code"] == -32600

    # Missing tool
    missing = dispatcher.dispatch(
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": "non_existent"},
        }
    )
    assert missing["error"]["code"] == -32601
