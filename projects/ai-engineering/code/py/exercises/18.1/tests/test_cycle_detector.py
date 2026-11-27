"""Exercise 18.1: Loop and Cycle Detection Tests (Python track).

The Python twin of code/ts/exercises/18.1/tests/index.test.ts.
"""

from __future__ import annotations

import json

from bookrun.target import load
from shared.agents import ToolCall

mod = load("cycle_detector")
canonical_json = mod.canonical_json
canonicalize_call = mod.canonicalize_call
CycleDetector = mod.CycleDetector


def test_canonical_json_sorts_keys() -> None:
    obj_a = {"b": 2, "a": 1, "c": {"z": "last", "y": "first"}}
    obj_b = {"a": 1, "c": {"y": "first", "z": "last"}, "b": 2}
    assert canonical_json(obj_a) == canonical_json(obj_b)
    assert canonical_json(obj_a) == '{"a":1,"b":2,"c":{"y":"first","z":"last"}}'


def test_canonicalize_call_normalizes_string_and_dict_arguments() -> None:
    call_a: ToolCall = {
        "id": "call_1",
        "name": "search_docs",
        "arguments": {"query": "embeddings", "limit": 5},
    }
    call_b: ToolCall = {
        "id": "call_2",
        "name": "search_docs",
        "arguments": json.dumps({"limit": 5, "query": "embeddings"}),
    }
    assert canonicalize_call(call_a) == canonicalize_call(call_b)
    assert canonicalize_call(call_a) == 'search_docs:{"limit":5,"query":"embeddings"}'


def test_detects_immediate_duplicate_tool_invocation() -> None:
    detector = CycleDetector()

    call1: ToolCall = {
        "id": "1",
        "name": "fetch_data",
        "arguments": {"id": "item-42"},
    }
    call2: ToolCall = {
        "id": "2",
        "name": "fetch_data",
        "arguments": {"id": "item-42"},
    }

    assert detector.record(call1)["hasCycle"] is False
    res = detector.record(call2)
    assert res["hasCycle"] is True
    assert res["cycleLength"] == 1
    assert "Immediate duplicate" in res["description"]


def test_detects_alternating_periodic_tool_cycles() -> None:
    detector = CycleDetector()

    call_a: ToolCall = {
        "id": "1",
        "name": "list_files",
        "arguments": {"path": "/tmp"},
    }
    call_b: ToolCall = {
        "id": "2",
        "name": "read_file",
        "arguments": {"path": "/tmp/log.txt"},
    }

    detector.record(call_a)  # A
    detector.record(call_b)  # B
    detector.record(call_a)  # A
    res = detector.record(call_b)  # B -> cycle A, B, A, B

    assert res["hasCycle"] is True
    assert res["cycleLength"] == 2
    assert "Periodic tool cycle" in res["description"]


def test_agent_stops_on_cycle_detection() -> None:
    detector = CycleDetector()

    sequence: list[ToolCall] = [
        {"id": "1", "name": "ping", "arguments": {"host": "1.1.1.1"}},
        {"id": "2", "name": "traceroute", "arguments": {"host": "1.1.1.1"}},
        {"id": "3", "name": "ping", "arguments": {"host": "1.1.1.1"}},
        {"id": "4", "name": "traceroute", "arguments": {"host": "1.1.1.1"}},
    ]

    stopped_early = False
    step_count = 0

    for call in sequence:
        step_count += 1
        cycle_check = detector.record(call)
        if cycle_check["hasCycle"]:
            stopped_early = True
            break

    assert stopped_early is True
    assert step_count == 4
