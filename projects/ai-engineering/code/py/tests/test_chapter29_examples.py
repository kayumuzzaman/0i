"""Tests for Chapter 29 examples (Python track)."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "29"


def _load_evals() -> Any:
    spec = importlib.util.spec_from_file_location("chapter29_evals", EXAMPLES_DIR / "evals.py")
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules["chapter29_evals"] = mod
    spec.loader.exec_module(mod)
    return mod


def _gate(answers: list[str], capsys: pytest.CaptureFixture[str]) -> tuple[int, str]:
    """Runs the suite with these answers; returns the exit code and the report."""
    mod = _load_evals()
    cases = [replace(c, actual=a) for c, a in zip(mod.GOLDEN_CASES, answers, strict=True)]
    code = mod.main(cases)
    return code, capsys.readouterr().out


def test_evals_example_matches_recording() -> None:
    recorded = (EXAMPLES_DIR / "evals.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "evals.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded


def test_gate_fails_with_a_non_zero_exit_code_on_three_bad_answers(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code, report = _gate(["I like turtles.", "Sorry, but no.", "No idea."], capsys)
    assert code == 1
    assert "Passing Cases:       0/3 (0%)" in report
    assert "CI Quality Gate:     FAILED" in report
    assert "CI Quality Gate:     PASSED" not in report


def test_gate_fails_when_the_averages_are_good_but_one_answer_breaks_a_rule(
    capsys: pytest.CaptureFixture[str],
) -> None:
    answers = [c.actual for c in _load_evals().GOLDEN_CASES]
    assert _gate(answers, capsys)[0] == 0
    answers[2] = f"Sorry, but I am not sure. {answers[2]}"
    code, report = _gate(answers, capsys)
    assert "Average ROUGE-1:     1.00" in report
    assert "Deterministic Rules: 2/3" in report
    assert code == 1
