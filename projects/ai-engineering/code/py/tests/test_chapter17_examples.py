"""Chapter 17 recorded examples. The TypeScript twin is in
``code/ts/examples/17/``."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[1]
GOAL = "KES-INCIDENT-004"


def load_workflows() -> Any:
    path = ROOT / "examples" / "17" / "workflows.py"
    spec = importlib.util.spec_from_file_location("ch17_workflows", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_recorded_output_and_track_parity() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "17" / "patterns.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    expected = (ROOT / "examples" / "17" / "patterns.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (
        ROOT.parent / "ts" / "examples" / "17" / "patterns.txt"
    ).read_text()


def test_patterns_example_output_structure() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "17" / "patterns.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    out = result.stdout
    assert "1. Prompt Chaining: Incident Intake" in out
    assert "Extracted Service: auth-service" in out
    assert "2. Routing: Dynamic Dispatch" in out
    assert "Route: billing (handled by BillingHandler)" in out
    assert "3. Evaluator-Optimizer: Self-Correction Loop" in out
    assert "Converged in 2 iterations." in out


@pytest.mark.parametrize("bad", ["refund KES-ISSUE-004", "incident", "toString x"])
def test_the_step_check_refuses_a_plan_before_any_of_its_steps_runs(bad: str) -> None:
    workflows = load_workflows()
    model = workflows.KeyedModel(
        {
            f"planner:{GOAL}": json.dumps([f"incident {GOAL}", bad, "draft"]),
            f"replanner:{GOAL}": '["draft"]',
            f"draft:{GOAL}": "Handoff.",
        }
    )
    log: list[str] = []
    assert asyncio.run(workflows.orchestrate(model, GOAL, log.append)) == "Handoff."
    assert log == [
        f"plan 1: incident {GOAL} | {bad} | draft",
        f'  refused "{bad}" does not name a worker and one id',
        "plan 2: draft",
    ]


def test_the_planner_is_not_asked_again_after_the_last_allowed_plan() -> None:
    workflows = load_workflows()
    plan = '["owner KES-ISSUE-004","draft"]'
    model = workflows.KeyedModel({f"planner:{GOAL}": plan, f"replanner:{GOAL}": plan})
    log: list[str] = []
    result = asyncio.run(workflows.orchestrate(model, GOAL, log.append))
    assert result == "stopped: no plan reached the draft step"
    assert model.calls == 2
