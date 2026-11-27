"""Offline check for the chapter 9 browser-model snippet."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_browser_model_snippet_runs_offline() -> None:
    result = subprocess.run(
        [sys.executable, "snippets/09/browser_model.py"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    )
    assert result.stdout == (
        "EXAMPLE: Quantisation stores a model's weights in fewer bits, which shrinks its memory footprint at some cost in accuracy.\n"
    )
