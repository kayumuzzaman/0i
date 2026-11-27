"""Tests for Chapter 21 examples (Python track)."""

import subprocess
import sys
from pathlib import Path

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "21"


def test_task_example_matches_recording():
    recorded = (EXAMPLES_DIR / "task.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "task.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded
