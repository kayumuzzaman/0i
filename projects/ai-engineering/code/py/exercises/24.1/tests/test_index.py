"""Tests for Exercise 24.1: MCP JSON-RPC 2.0 Validator."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_jsonrpc_validator_valid():
    validator = ex.JsonRpcValidator()
    err = validator.validate({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert err is None


def test_jsonrpc_validator_invalid_version():
    validator = ex.JsonRpcValidator()
    err = validator.validate({"jsonrpc": "1.0", "id": 1, "method": "tools/list"})
    assert err is not None
    assert err.code == -32600


def test_jsonrpc_validator_unknown_method():
    validator = ex.JsonRpcValidator()
    err = validator.validate({"jsonrpc": "2.0", "id": 2, "method": "system/shutdown"})
    assert err is not None
    assert err.code == -32601


def test_jsonrpc_validator_invalid_params():
    validator = ex.JsonRpcValidator()
    err = validator.validate({
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": "invalid_string",
    })
    assert err is not None
    assert err.code == -32602
