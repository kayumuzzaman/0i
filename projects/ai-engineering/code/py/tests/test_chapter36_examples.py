"""Tests for Chapter 36 examples (Building AI Products & Human Handover)."""

import subprocess
import sys
from pathlib import Path


def test_chapter36_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "36"
        / "product_scoping.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "36"
        / "product_scoping.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
