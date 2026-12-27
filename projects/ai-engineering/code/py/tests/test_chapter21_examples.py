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


def test_resume_example_kills_a_real_worker_and_matches_both_recordings():
    recorded = (EXAMPLES_DIR / "resume.txt").read_text(encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "resume.py")],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout == recorded
    assert "killed by SIGKILL" in recorded
    ts = EXAMPLES_DIR.parent.parent.parent / "ts" / "examples" / "21" / "resume.txt"
    assert recorded == ts.read_text(encoding="utf-8")
