"""Tests for Exercise 24.1: MCP JSON-RPC 2.0 Validator."""

from __future__ import annotations

from typing import Any

from bookrun.target import load

ex = load("index")

META: dict[str, Any] = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
}


def validate(**request: Any) -> Any:
    base: dict[str, Any] = {"jsonrpc": "2.0", "id": 1, "params": {"_meta": META}}
    return ex.JsonRpcValidator().validate({**base, **request})


def test_approves_the_methods_of_the_revision() -> None:
    for method in ["server/discover", "tools/list", "tools/call"]:
        assert validate(method=method) is None, method


def test_malformed_envelope() -> None:
    assert validate(method="tools/list", jsonrpc="1.0").code == -32600
    assert validate(method="tools/list", id=None).code == -32600
    assert validate(method="").code == -32600


def test_unknown_methods() -> None:
    for method in ["system/shutdown", "tools/delete"]:
        assert validate(method=method).code == -32601, method


def test_refuses_initialize_and_names_the_version_that_it_speaks() -> None:
    # As an old client sends it: without the _meta fields.
    error = validate(method="initialize", params={"protocolVersion": "2025-11-25", "capabilities": {}})
    assert error.code == -32601
    assert error.data == {"supported": ["2026-07-28"]}


def test_non_object_params() -> None:
    assert validate(method="tools/call", params="invalid_string").code == -32602


def test_missing_meta_fields() -> None:
    without_params = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
    assert ex.JsonRpcValidator().validate(without_params).code == -32602
    assert validate(method="tools/list", params={}).code == -32602
    for key in META:
        meta = {k: v for k, v in META.items() if k != key}
        assert validate(method="tools/list", params={"_meta": meta}).code == -32602, key
