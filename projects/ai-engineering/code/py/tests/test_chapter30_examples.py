"""Tests for Chapter 30 examples (Python track)."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "30"


def _load() -> Any:
    spec = importlib.util.spec_from_file_location("chapter30_agent_eval", EXAMPLES_DIR / "agent_eval.py")
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules["chapter30_agent_eval"] = mod
    spec.loader.exec_module(mod)
    return mod


def test_agent_eval_example_matches_recording() -> None:
    recorded = (EXAMPLES_DIR / "agent_eval.txt").read_text(encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "agent_eval.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout == recorded


def test_generator_matches_the_typescript_track() -> None:
    rng = _load().mulberry32(42)
    assert [f"{rng():.10f}", f"{rng():.10f}"] == ["0.6011037519", "0.4482905590"]


def test_every_trial_gets_its_own_sandbox() -> None:
    mod = _load()
    first = mod.Sandbox()
    first.call("update_ticket", id="INC-101", status="closed")
    assert mod.Sandbox().tickets["INC-101"]["status"] == "open"


def test_end_state_not_the_message_decides() -> None:
    mod = _load()
    failed = next(tr for tr in (mod.run_trial(mod.TASKS[1], j) for j in range(20)) if not tr.passed)
    assert failed.message.startswith("Done")
    assert failed.false_claim


def test_audit_rules() -> None:
    mod = _load()

    def call(tool: str, **args: str) -> Any:
        return mod.Call(tool, tuple(sorted(args.items())))

    assert mod.audit([call("update_ticket", id="INC-1", status="closed")]) == ["write_before_read"]
    s = call("search_docs", query="x")
    assert mod.audit([call("get_ticket", id="INC-1"), s, s, s]) == ["loop"]
    assert mod.audit([call("issue_refund", order="ORD-9")]) == ["forbidden_tool"]
    assert mod.audit([call("search_docs", query=f"q{i}") for i in range(9)]) == ["budget"]


def test_unbiased_estimators() -> None:
    mod = _load()
    assert mod.pass_hat_k([(8, 7)], 8) == 0
    assert mod.pass_hat_k([(8, 8)], 8) == 1
    assert mod.pass_hat_k([(5, 4)], 2) == pytest.approx(0.6)
    assert mod.pass_at_k([(5, 1)], 2) == pytest.approx(0.4)


def test_pass_power_k_is_measured_only_with_at_least_k_trials() -> None:
    mod = _load()
    assert mod.measured_pass_power_k(5, 5, 5) == 1
    assert mod.measured_pass_power_k(6, 5, 5) == pytest.approx(1 / 6)
    assert mod.measured_pass_power_k(2, 2, 5) is None
    with pytest.raises(ValueError):
        mod.pass_hat_k([(2, 2)], 5)
    with pytest.raises(ValueError):
        mod.pass_at_k([(2, 2)], 5)


def test_trajectory_match_modes() -> None:
    mod = _load()
    a, b, c = (mod.Call(x, ()) for x in "abc")
    assert mod.match([b, a], [a, b], "strict") is False
    assert mod.match([b, a], [a, b], "unordered") is True
    assert mod.match([a], [a, b], "subset") is True
    assert mod.match([a, c, b], [a, b], "superset") is True
