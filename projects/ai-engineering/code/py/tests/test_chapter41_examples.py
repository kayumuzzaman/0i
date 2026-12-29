"""Tests for the Chapter 41 example: retrieval metrics, pass^k, triage, drift."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from types import ModuleType

EXAMPLE = Path(__file__).resolve().parent.parent / "examples" / "41" / "lore_evals.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("lore_evals_41", EXAMPLE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["lore_evals_41"] = module
    spec.loader.exec_module(module)
    return module


def test_output_matches_the_recording_and_the_typescript_track() -> None:
    out = subprocess.run(
        [sys.executable, str(EXAMPLE)], capture_output=True, text=True, check=True
    ).stdout
    assert out == EXAMPLE.with_suffix(".txt").read_text(encoding="utf-8")
    ts = EXAMPLE.parents[3] / "ts" / "examples" / "41" / "lore_evals.txt"
    assert out == ts.read_text(encoding="utf-8")


def test_pass_at_1_and_pass_hat_k_differ() -> None:
    m = _load()
    cases = [[True, False], [True, True]]
    assert m.pass_at_1(cases) == 0.75
    assert m.pass_hat_k(cases, 2) == 0.5
    # C(3, 2) / C(4, 2): the same, whichever trial failed.
    assert m.pass_hat_k([[False, True, True, True]], 2) == 0.5
    assert m.pass_hat_k([[True, True, True, False]], 2) == 0.5


def test_the_wilson_interval_stays_inside_zero_and_one() -> None:
    m = _load()
    assert m.wilson(0, 8)[0] == 0
    assert abs(m.wilson(10, 10)[1] - 1) < 1e-10


def test_triage_names_the_half_that_failed() -> None:
    m = _load()
    base = {"expected": "200", "retrieved": ["a"], "relevant": "a", "handed": "capped at 200", "answer": "500"}  # fmt: skip
    assert m.triage(base) == "generation"
    assert m.triage({**base, "retrieved": ["b"]}) == "retrieval_miss"
    assert m.triage({**base, "handed": "no number"}) == "context_lost"
    assert m.drift(0.5, [0.9], 0.15)["alert"] is False
