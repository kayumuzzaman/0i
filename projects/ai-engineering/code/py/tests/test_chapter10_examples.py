"""Chapter 10's recorded examples. The TypeScript twin is in ``code/ts/examples/10/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["anatomy", "scoring"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "10" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    expected = (ROOT / "examples" / "10" / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (ROOT.parent / "ts" / "examples" / "10" / f"{name}.txt").read_text()


def test_the_anatomy_example_prints_every_section_in_the_shared_order() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "10" / "anatomy.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    out = result.stdout
    order = [
        "## ROLE",
        "## TASK",
        "## CONTEXT",
        "## EXAMPLES",
        "## CONSTRAINTS",
        "## OUTPUT FORMAT",
    ]
    last = -1
    for heading in order:
        at = out.index(heading)
        assert at > last, heading
        last = at
    assert "Content hash: 1f75cb5f88f71dec" in out


def test_the_scoring_examples_numbers_are_the_ones_you_can_check_on_paper() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "10" / "scoring.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    out = result.stdout
    # 12 tickets, 10 of them right.
    assert "Tickets: 12" in out
    assert "Accuracy: 0.8333" in out
    # 4 of the 5 real bugs were found, and nothing else was called a bug.
    assert "Precision (bug): 1.0000" in out
    assert "Recall (bug): 0.8000" in out
    assert "F1 (bug): 0.8889" in out
    # The confusion matrix's rows are the true labels.
    assert "bug\t4\t0\t1" in out
