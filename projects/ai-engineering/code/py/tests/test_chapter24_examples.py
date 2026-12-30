"""Tests for Chapter 24 examples (Python track)."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "24"
TS_DIR = Path(__file__).resolve().parents[2] / "ts" / "examples" / "24"


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(f"ex24_{name}", EXAMPLES_DIR / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses look their module up here
    spec.loader.exec_module(module)
    return module


_server = _load("kestrel_server")
handle = _server.handle
handle_line = _server.handle_line

META: dict[str, Any] = {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}


@pytest.mark.parametrize("name", ["stdio_client", "http_auth"])
def test_example_matches_recording_and_ts(name: str) -> None:
    recorded = (EXAMPLES_DIR / f"{name}.txt").read_text(encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / f"{name}.py")],
        capture_output=True, text=True, check=True, timeout=30,
    )
    assert result.stdout == recorded
    assert recorded == (TS_DIR / f"{name}.txt").read_text(encoding="utf-8")


def test_notification_and_parse_error() -> None:
    assert handle({"jsonrpc": "2.0", "method": "notifications/cancelled", "params": {"requestId": 1}}) is None
    assert handle_line("{not json") == {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}


def test_unknown_resource_is_invalid_params() -> None:
    reply = handle({"jsonrpc": "2.0", "id": 1, "method": "resources/read",
                    "params": {"uri": "kestrel://nope", "_meta": META}})
    assert reply is not None
    assert reply["error"] == {"code": -32602, "message": "Resource not found", "data": {"uri": "kestrel://nope"}}


def test_an_id_must_be_a_string_or_an_integer() -> None:
    reply = handle({"jsonrpc": "2.0", "id": 1.5, "method": "tools/list", "params": {"_meta": META}})
    assert (reply["id"], reply["error"]["code"]) == (None, -32600)


def test_escalating_twice_pages_the_team_once_and_says_so() -> None:
    def escalate() -> str:
        arguments = {"id": "KES-INCIDENT-004", "reason": "customers cannot sign in"}
        reply = handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                        "params": {"name": "escalate_incident", "arguments": arguments, "_meta": META}})
        return reply["result"]["content"][0]["text"]

    assert escalate() == "KES-INCIDENT-004 escalated; the owning team has been paged."
    assert escalate() == "KES-INCIDENT-004 already escalated; the owning team was not paged again."
