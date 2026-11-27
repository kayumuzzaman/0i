"""Tests for Chapter 43 examples (Lore Operations - Capstone v7 Operations Core)."""

import subprocess
import sys
from pathlib import Path


def test_chapter43_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "43"
        / "lore_operations.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "43"
        / "lore_operations.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
