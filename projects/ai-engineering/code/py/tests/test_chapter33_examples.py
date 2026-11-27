"""Tests for Chapter 33 examples (Privacy, Governance & Compliance)."""

import subprocess
import sys
from pathlib import Path


def test_chapter33_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "33"
        / "privacy_governance.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "33"
        / "privacy_governance.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
