"""Tests for Chapter 26 examples (Voice and Realtime Agents)."""

import subprocess
import sys
from pathlib import Path


def test_chapter26_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "26"
        / "voice_pipeline.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "26"
        / "voice_pipeline.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
