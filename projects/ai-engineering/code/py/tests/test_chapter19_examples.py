"""Chapter 19's recorded examples. The TypeScript twin is in ``code/ts/examples/19/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["graph"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "19" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
        cwd=ROOT,
    )
    expected = (ROOT / "examples" / "19" / f"{name}.txt").read_text(
        encoding="utf-8"
    )
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (
        ROOT.parent / "ts" / "examples" / "19" / f"{name}.txt"
    ).read_text(encoding="utf-8")


def test_only_a_yes_pays_the_refund() -> None:
    import asyncio
    import runpy

    mod = runpy.run_path(str(ROOT / "examples" / "19" / "minigraph.py"))

    async def answer(value: object) -> int:
        graph = mod["refund_graph"]()
        before = mod["counts"]["refunds_issued"]
        await graph.invoke({"issue": "KES-ISSUE-007", "amount": 480}, "t")
        await graph.invoke({"resume": value}, "t")
        return mod["counts"]["refunds_issued"] - before

    for value in ("No", "reject", "", "yes, but only half", False):
        assert asyncio.run(answer(value)) == 0, value
    assert asyncio.run(answer("yes")) == 1
