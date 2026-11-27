"""Tests for Chapter 27 examples (Fine-tuning, distillation and dataset engineering)."""

import subprocess
import sys
from pathlib import Path


def test_chapter27_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "27"
        / "dataset_distillation.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "27"
        / "dataset_distillation.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
