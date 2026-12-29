"""Chapter 28's recorded examples. The TypeScript twin is in ``code/ts/examples/28/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def recorded(name: str) -> str:
    return (ROOT / "examples" / "28" / f"{name}.txt").read_text(encoding="utf-8")


@pytest.mark.parametrize("name", ["inference_scheduler", "kv_cache", "quantise"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "28" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
        cwd=ROOT,
    )
    assert result.stdout == recorded(name)
    assert recorded(name) == (
        ROOT.parent / "ts" / "examples" / "28" / f"{name}.txt"
    ).read_text(encoding="utf-8")


def _last_number(out: str, label: str) -> float:
    line = next(line for line in out.splitlines() if label in line)
    return float(line.split()[-1])


def test_grouped_scales_beat_one_scale_for_the_matrix_at_4_bits() -> None:
    out = recorded("quantise")
    assert _last_number(out, "int4, one scale per 32 weights") < _last_number(
        out, "int4, one scale for the matrix"
    )


def test_gqa_cuts_the_cache_by_the_ratio_of_heads() -> None:
    out = recorded("kv_cache")
    assert "57,344 bytes" in out
    assert "401,408 bytes (7x)" in out
