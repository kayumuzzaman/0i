"""Chapter 12's recorded examples. The TypeScript twin is in ``code/ts/examples/12/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["matryoshka", "search"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "12" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
        cwd=ROOT,
    )
    expected = (ROOT / "examples" / "12" / f"{name}.txt").read_text(
        encoding="utf-8"
    )
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (
        ROOT.parent / "ts" / "examples" / "12" / f"{name}.txt"
    ).read_text(encoding="utf-8")
