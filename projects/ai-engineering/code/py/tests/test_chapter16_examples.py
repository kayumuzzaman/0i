"""Tests for Chapter 16 examples (Python track)."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from typing import Any, cast

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "16"
sys.path.insert(0, str(EXAMPLES_DIR.parent.parent))

from shared.agents import (
    ToolRegistry,
    from_responses_items,
    to_responses_function_call_output,
    to_responses_items,
)

_spec = importlib.util.spec_from_file_location("ch16_tools", EXAMPLES_DIR / "tools.py")
assert _spec is not None and _spec.loader is not None
ch16 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ch16)

RecordedResponsesProvider = ch16.RecordedResponsesProvider
lookup_issue_tool = ch16.lookup_issue_tool
recorded_script = ch16.recorded_script
run_example = ch16.run_example


def test_tools_example_matches_recording():
    recorded = (EXAMPLES_DIR / "tools.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "tools.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded


def test_recorded_function_call_is_executed_not_canned():
    provider = RecordedResponsesProvider([list(t) for t in recorded_script])
    run_example(provider)
    assert len(provider.calls) == 2

    first_messages = from_responses_items(list(recorded_script[0]))
    calls = [c for m in first_messages for c in m.get("toolCalls", [])]
    assert len(calls) == 1
    call = calls[0]
    assert call["name"] == lookup_issue_tool["name"]
    assert call["arguments"] == '{"issue_id":"KES-ISSUE-001"}'

    result = ToolRegistry().register(lookup_issue_tool).execute(call)
    assert result.get("isError") is False
    # The value comes from the tool implementation, so a changed tool changes it.
    assert result.get("result") == lookup_issue_tool["execute"](
        issue_id="KES-ISSUE-001"
    )

    feedback = to_responses_function_call_output(result)
    assert feedback["type"] == "function_call_output"
    assert feedback["call_id"] == call["id"]
    assert "Status filter hides open workspaces" in feedback["output"]

    second_request = cast(dict[str, Any], provider.calls[1])
    items = cast(list[dict[str, Any]], second_request["input"])
    assert any(i.get("type") == "function_call_output" for i in items)


def test_opaque_reasoning_survives_round_trip():
    messages = from_responses_items(list(recorded_script[0]))
    round_trip = to_responses_items(messages)
    assert [i for i in round_trip if i.get("type") == "reasoning"]
    assert any(i.get("type") == "function_call" for i in round_trip)
