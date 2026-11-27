"""Exercise 16.2 tests (Python)."""

from __future__ import annotations

from typing import Any

from bookrun.target import load
from shared.agents import ToolCall, ToolRegistry

target = load("index")


def test_executes_within_budget():
    registry = ToolRegistry()

    def echo(v: str = "", **_kwargs: Any) -> str:
        return f"echo:{v}"

    registry.register({
        "name": "echo",
        "description": "Echo",
        "parameters": {"type": "object", "properties": {"v": {"type": "string"}}},
        "execute": echo,
    })

    calls: list[ToolCall] = [
        {"id": "c1", "name": "echo", "arguments": {"v": "1"}},
        {"id": "c2", "name": "echo", "arguments": {"v": "2"}},
    ]
    summary = target.execute_with_budget(registry, calls, {"maxCalls": 5})
    assert summary["completedCount"] == 2
    assert summary["abortedEarly"] is False
    assert summary["results"][0]["result"] == "echo:1"
    assert summary["results"][1]["result"] == "echo:2"


def test_halts_when_max_calls_reached():
    registry = ToolRegistry()

    def _inc(**_kwargs: Any) -> int:
        return 1

    registry.register({
        "name": "inc",
        "description": "Increment",
        "parameters": {"type": "object"},
        "execute": _inc,
    })

    calls: list[ToolCall] = [
        {"id": "c1", "name": "inc", "arguments": {}},
        {"id": "c2", "name": "inc", "arguments": {}},
        {"id": "c3", "name": "inc", "arguments": {}},
    ]
    summary = target.execute_with_budget(registry, calls, {"maxCalls": 2})
    assert summary["completedCount"] == 2
    assert summary["abortedEarly"] is True
    assert "Tool call budget exceeded" in (summary.get("abortReason") or "")


def test_halts_when_max_errors_reached():
    registry = ToolRegistry()

    def fail(**_kwargs: Any) -> None:
        raise RuntimeError("Disk full")

    registry.register({
        "name": "faulty",
        "description": "Faulty",
        "parameters": {"type": "object"},
        "execute": fail,
    })

    calls: list[ToolCall] = [
        {"id": "c1", "name": "faulty", "arguments": {}},
        {"id": "c2", "name": "faulty", "arguments": {}},
        {"id": "c3", "name": "faulty", "arguments": {}},
    ]
    summary = target.execute_with_budget(registry, calls, {"maxErrors": 1})
    assert summary["completedCount"] == 1
    assert summary["abortedEarly"] is True
    assert "Error threshold exceeded" in (summary.get("abortReason") or "")
