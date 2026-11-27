"""Tests for Chapter 39 examples (Lore Agent & Idempotency)."""

import subprocess
import sys
from pathlib import Path


def test_chapter39_example_output_matches_recorded_txt() -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    py_script = repo_root / "code" / "py" / "examples" / "39" / "lore_agent.py"
    expected_txt = repo_root / "code" / "py" / "examples" / "39" / "lore_agent.txt"

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
