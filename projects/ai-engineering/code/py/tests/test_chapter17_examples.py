"""Chapter 17 recorded examples. The TypeScript twin is in
``code/ts/examples/17/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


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
