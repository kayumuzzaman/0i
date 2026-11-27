"""Tests for Chapter 42 examples (Lore Safe - Capstone v6 Hardening)."""

import subprocess
import sys
from pathlib import Path


def test_chapter42_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "42"
        / "lore_safety.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "42"
        / "lore_safety.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
