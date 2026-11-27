"""Chapter 15's recorded examples. The TypeScript twin is in
``code/ts/examples/15/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_recorded_output_and_track_parity() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "15" / "reranker-before-after.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    expected = (ROOT / "examples" / "15" / "reranker-before-after.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (
        ROOT.parent / "ts" / "examples" / "15" / "reranker-before-after.txt"
    ).read_text()


def test_reranking_does_not_change_recall_but_improves_mrr_and_ndcg() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "15" / "reranker-before-after.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    out = result.stdout
    assert "Held-out questions: 12, k = 5" in out
    assert "before      0.5000      0.4236    0.4151" in out
    assert "after       0.5000      0.5833    0.5189" in out
