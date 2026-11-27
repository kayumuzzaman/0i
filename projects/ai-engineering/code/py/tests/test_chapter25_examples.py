"""Tests for Chapter 25 examples (Vision, Images and Video)."""

import subprocess
import sys
from pathlib import Path


def test_chapter25_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "25"
        / "multimodal_extraction.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "25"
        / "multimodal_extraction.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
