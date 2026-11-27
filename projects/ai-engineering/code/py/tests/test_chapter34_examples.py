"""Tests for Chapter 34 examples (Python track)."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "34"


def test_cost_reliability_example_matches_recording() -> None:
    recorded = (EXAMPLES_DIR / "cost_reliability.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "cost_reliability.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded
