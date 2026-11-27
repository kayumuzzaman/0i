"""Tests for Chapter 35 examples (Python track)."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "35"


def test_deployment_operations_example_matches_recording() -> None:
    recorded = (
        (EXAMPLES_DIR / "deployment_operations.txt")
        .read_text(encoding="utf-8")
        .strip()
    )
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "deployment_operations.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded
