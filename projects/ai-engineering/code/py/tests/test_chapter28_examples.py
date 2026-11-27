"""Tests for Chapter 28 examples (Serving and Inference Engineering)."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path


def test_chapter28_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "28"
        / "inference_scheduler.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "28"
        / "inference_scheduler.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
