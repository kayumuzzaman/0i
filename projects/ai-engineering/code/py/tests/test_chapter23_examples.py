"""Tests for Chapter 23 examples (Computer Use and Browser Agents)."""

import subprocess
import sys
from pathlib import Path


def test_chapter23_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "23"
        / "browser_agent.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "23"
        / "browser_agent.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
