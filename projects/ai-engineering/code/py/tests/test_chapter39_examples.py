"""Tests for the Chapter 39 example: the agent loop, its budget and its approval pause."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

EXAMPLE = Path(__file__).resolve().parent.parent / "examples" / "39" / "lore_agent.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("lore_agent_39", EXAMPLE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["lore_agent_39"] = module
    spec.loader.exec_module(module)
    return module


def test_output_matches_the_recording_and_the_typescript_track() -> None:
    out = subprocess.run(
        [sys.executable, str(EXAMPLE)], capture_output=True, text=True, check=True
    ).stdout
    assert out == EXAMPLE.with_suffix(".txt").read_text(encoding="utf-8")
    ts = EXAMPLE.parents[3] / "ts" / "examples" / "39"
    assert out == (ts / "lore_agent.txt").read_text(encoding="utf-8")
    assert (EXAMPLE.parent / "recordings.json").read_text() == (
        ts / "recordings.json"
    ).read_text()


class Scripted:
    """A model that gives the next reply of a list, whatever it is asked."""

    def __init__(self, replies: list[str]) -> None:
        self.replies = replies
        self.seen: list[list[dict[str, str]]] = []

    def reply(self, messages: list[dict[str, str]]) -> str:
        self.seen.append([dict(m) for m in messages])
        return self.replies.pop(0)


def test_the_tool_result_goes_back_to_the_model() -> None:
    m = _load()
    model = Scripted(
        [
            json.dumps({"tool": "query_metrics", "arguments": {"service": "a"}}),
            json.dumps({"answer": "ok"}),
        ]
    )
    turn = m.AgentLoop(model, m.kestrel_tools({}), "q").run()
    assert turn.status == "completed"
    assert "p99_ms" in model.seen[1][-1]["content"]


def test_a_write_waits_and_an_approval_counts_once() -> None:
    m = _load()
    counts: dict[str, Any] = {}
    model = Scripted(
        [
            json.dumps({"tool": "restart_service", "arguments": {"deployment": "x"}}),
            json.dumps({"answer": "done"}),
        ]
    )
    agent = m.AgentLoop(model, m.kestrel_tools(counts), "q")
    assert agent.run().status == "paused_for_approval"
    assert counts == {}
    first = agent.decide(True, "k")
    assert agent.decide(True, "k") is first
    assert counts == {"restart_service": 1}


def test_the_budget_stops_a_model_that_never_answers() -> None:
    m = _load()
    call = json.dumps({"tool": "search_docs", "arguments": {"query": "x"}})
    turn = m.AgentLoop(Scripted([call] * 9), m.kestrel_tools({}), "q", 3).run()
    assert turn.status == "budget_exhausted"
    assert len(turn.steps) == 3


def test_a_recording_does_not_answer_a_changed_transcript() -> None:
    m = _load()
    recorded = m.RecordedModel({})
    try:
        recorded.reply([{"role": "user", "content": "anything"}])
    except LookupError:
        return
    raise AssertionError("an unrecorded request must fail")
