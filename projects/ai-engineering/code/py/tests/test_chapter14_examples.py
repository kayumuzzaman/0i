"""Chapter 14's recorded examples. The TypeScript twin is in ``code/ts/examples/14/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["pipeline", "graph", "chunking"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "14" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
        cwd=ROOT,
    )
    expected = (ROOT / "examples" / "14" / f"{name}.txt").read_text(
        encoding="utf-8"
    )
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (
        ROOT.parent / "ts" / "examples" / "14" / f"{name}.txt"
    ).read_text(encoding="utf-8")


def test_the_chunking_example_shows_the_cut_deciding_the_evidence() -> None:
    out = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "14" / "chunking.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
        cwd=ROOT,
    ).stdout
    # The passage is long enough to split, so the cut changes the chunks...
    assert "fixed, chunk size 120, overlap 40: 8 chunks" in out
    # ...and whether the chunk ranked first carries the whole answer.
    verdicts = [
        line.rsplit(": ", 1)[1]
        for line in out.splitlines()
        if "the model is handed the whole answer" in line
    ]
    assert "yes" in verdicts and "no" in verdicts
