"""Exercise 16.1: Parallel tool execution handling tests (Python track).

The TypeScript twin is in ``code/ts/exercises/16.1/tests/index.test.ts``.
"""

from __future__ import annotations

import json
import threading
import time
from typing import Any

from bookrun.target import load
from shared.agents import ToolCall, ToolRegistry

ex = load("index")


def test_preserves_input_order() -> None:
    def tool_slow(val: str = "", **_kwargs: Any) -> str:
        time.sleep(0.03)
        return f"slow:{val}"

    def tool_fast(val: str = "", **_kwargs: Any) -> str:
        return f"fast:{val}"

    registry = (
        ToolRegistry()
        .register({
            "name": "tool_slow",
            "description": "Slow",
            "parameters": {"type": "object", "properties": {"val": {"type": "string"}}},
            "execute": tool_slow,
        })
        .register({
            "name": "tool_fast",
            "description": "Fast",
            "parameters": {"type": "object", "properties": {"val": {"type": "string"}}},
            "execute": tool_fast,
        })
    )

    calls: list[ToolCall] = [
        {"id": "c1", "name": "tool_slow", "arguments": {"val": "first"}},
        {"id": "c2", "name": "tool_fast", "arguments": {"val": "second"}},
        {"id": "c3", "name": "tool_slow", "arguments": {"val": "third"}},
    ]

    results = ex.execute_parallel_with_isolation(registry, calls)
    assert len(results) == 3
    assert results[0]["callId"] == "c1"
    assert results[0]["result"] == "slow:first"
    assert results[1]["callId"] == "c2"
    assert results[1]["result"] == "fast:second"
    assert results[2]["callId"] == "c3"
    assert results[2]["result"] == "slow:third"


def test_isolates_errors_from_siblings() -> None:
    def tool_ok(x: int = 0, **_kwargs: Any) -> int:
        return int(x) * 2

    def tool_crash(**_kwargs: Any) -> None:
        raise RuntimeError("Disk read failure")

    registry = (
        ToolRegistry()
        .register({
            "name": "tool_ok",
            "description": "Succeeds",
            "parameters": {"type": "object", "properties": {"x": {"type": "number"}}},
            "execute": tool_ok,
        })
        .register({
            "name": "tool_crash",
            "description": "Crashes",
            "parameters": {"type": "object", "properties": {}},
            "execute": tool_crash,
        })
    )

    calls: list[ToolCall] = [
        {"id": "call-1", "name": "tool_ok", "arguments": {"x": 5}},
        {"id": "call-2", "name": "tool_crash", "arguments": {}},
        {"id": "call-3", "name": "tool_ok", "arguments": {"x": 10}},
    ]

    results = ex.execute_parallel_with_isolation(registry, calls)
    assert len(results) == 3
    assert results[0].get("isError") is False
    assert results[0]["result"] == 10

    assert results[1].get("isError") is True
    assert "Disk read failure" in str(results[1].get("error"))

    assert results[2].get("isError") is False
    assert results[2]["result"] == 20


def test_formats_tool_results_as_messages() -> None:
    results = [
        {"callId": "c1", "name": "tool_ok", "result": {"data": 123}, "isError": False},
        {"callId": "c2", "name": "tool_fail", "error": "Bad input", "isError": True},
    ]

    messages = ex.format_tool_results_as_messages(results)
    assert len(messages) == 2
    assert messages[0]["role"] == "tool"
    assert messages[0]["content"] == json.dumps({"data": 123})
    assert messages[0]["toolResult"] == results[0]

    assert messages[1]["role"] == "tool"
    assert messages[1]["content"] == json.dumps({"error": "Bad input"})
    assert messages[1]["toolResult"] == results[1]


def test_runs_parallel_turn_end_to_end() -> None:
    def echo(msg: str = "", **_kwargs: Any) -> str:
        return f"echo:{msg}"

    registry = ToolRegistry().register({
        "name": "echo",
        "description": "Echo",
        "parameters": {"type": "object", "properties": {"msg": {"type": "string"}}},
        "execute": echo,
    })

    calls: list[ToolCall] = [
        {"id": "call-a", "name": "echo", "arguments": {"msg": "hello"}},
        {"id": "call-b", "name": "echo", "arguments": {"msg": "world"}},
    ]

    turn = ex.run_parallel_turn(registry, calls)
    assert len(turn["results"]) == 2
    assert len(turn["messages"]) == 2
    assert turn["results"][0]["result"] == "echo:hello"
    assert turn["results"][1]["result"] == "echo:world"


def test_the_calls_run_at_the_same_time() -> None:
    # Each call waits until all three have started, so calls run one by one never get through.
    together = threading.Barrier(3)

    def meet(**_kwargs: Any) -> str:
        together.wait(timeout=5)
        return "met"

    registry = ToolRegistry().register(
        {"name": "meet", "description": "Waits for the others", "parameters": {"type": "object"}, "execute": meet}
    )
    calls: list[ToolCall] = [{"id": f"c{n}", "name": "meet", "arguments": {}} for n in range(3)]
    results = ex.execute_parallel_with_isolation(registry, calls)
    assert [r.get("result") for r in results] == ["met"] * 3
