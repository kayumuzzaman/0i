"""Chapter 18's recorded examples. The TypeScript twin is in ``code/ts/examples/18/``."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from typing import Any, cast

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE_DIR = ROOT / "examples" / "18"
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(EXAMPLE_DIR))

_spec = importlib.util.spec_from_file_location("ch18_recorded", EXAMPLE_DIR / "recorded.py")
assert _spec is not None and _spec.loader is not None
recorded = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(recorded)

_spec2 = importlib.util.spec_from_file_location("ch18_agent", EXAMPLE_DIR / "agent.py")
assert _spec2 is not None and _spec2.loader is not None
agent = importlib.util.module_from_spec(_spec2)
_spec2.loader.exec_module(agent)

from shared.agents import from_responses_items


@pytest.mark.parametrize("name", ["agent"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(EXAMPLE_DIR / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
        cwd=ROOT,
    )
    expected = (EXAMPLE_DIR / f"{name}.txt").read_text(
        encoding="utf-8"
    )
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (
        ROOT.parent / "ts" / "examples" / "18" / f"{name}.txt"
    ).read_text(encoding="utf-8")


def test_planned_tool_calls_execute_from_recorded_wire_items() -> None:
    provider = recorded.RecordedResponsesProvider(recorded.react_script)
    lines = agent.run_example(provider)
    assert len(provider.calls) == 3

    turn1 = recorded.merge_turn_messages(
        from_responses_items(list(recorded.react_script[0]["output"]))
    )
    assert turn1["toolCalls"][0]["name"] == "get_disk_usage"
    assert any('Action: get_disk_usage({"partition":"/data"})' in l for l in lines)

    second_input = cast(
        dict[str, Any], provider.calls[1]
    )["input"]
    assert any(
        i.get("type") == "function_call_output"
        for i in cast(list[dict[str, Any]], second_input)
    )


def test_reflections_come_from_recorded_reasoning() -> None:
    turn = recorded.merge_turn_messages(
        from_responses_items(list(recorded.react_script[1]["output"]))
    )
    thought = recorded.reasoning_text(turn.get("reasoningItems", []))
    assert "76%" in thought
    changed: dict[str, Any] = {
        "output": [
            recorded.reasoning("A completely different observation."),
            recorded.assistant_message("done"),
        ],
        "inputTokens": 1,
        "outputTokens": 1,
    }
    changed_thought = recorded.reasoning_text(
        recorded.merge_turn_messages(
            from_responses_items(list(changed["output"]))
        ).get("reasoningItems", [])
    )
    assert changed_thought == "A completely different observation."


def test_changed_recorded_call_changes_action() -> None:
    changed_script = [
        {
            "output": [
                recorded.function_call("get_disk_usage", "call_x", {"partition": "/other"})
            ],
            "inputTokens": 10,
            "outputTokens": 10,
        },
        {
            "output": [recorded.assistant_message("No such partition.")],
            "inputTokens": 10,
            "outputTokens": 10,
        },
    ]
    lines = agent.run_example(recorded.RecordedResponsesProvider(changed_script))
    joined = "\n".join(lines)
    assert 'get_disk_usage({"partition":"/other"})' in joined
    assert "Partition /other not found" in joined


def test_arguments_that_are_not_an_object_become_an_observation() -> None:
    import runpy

    run_tool = runpy.run_path(str(Path(__file__).resolve().parents[1] / "examples" / "18" / "loop.py"))["run_tool"]
    for args in ("null", "5", "[]", '"issue_id"'):
        ok, text = run_tool("incident_for_issue", args)
        assert not ok, args
        assert "JSON object" in text
