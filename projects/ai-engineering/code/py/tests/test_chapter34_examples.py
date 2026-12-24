"""Tests for Chapter 34 examples (Python track)."""

from __future__ import annotations

import math
import runpy
import subprocess
import sys
from pathlib import Path

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "34"


def test_cost_reliability_example_matches_recording() -> None:
    recorded = (EXAMPLES_DIR / "cost_reliability.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "cost_reliability.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded


def test_prices_estimated_tokens_and_keys_the_cache_on_scope() -> None:
    ex = runpy.run_path(str(EXAMPLES_DIR / "cost_reliability.py"))
    sonnet = ex["ModelTier"]("claude-sonnet-5-5", 2.0, 10.0, 650)
    router = ex["AdaptiveModelRouter"](sonnet, sonnet, ex["ExactPromptCache"]())
    # 400 characters: about 100 input and 80 output tokens at $2 and $10 per million.
    assert math.isclose(router.route("x" * 400, "t1", []).cost_usd, 0.001)

    cache = ex["ExactPromptCache"](500)
    cache.set("az", "t1", ["hr", "staff"], "answer", 10, 0.001, 0)
    assert cache.get("az", "t1", ["staff", "hr"], 1).response == "answer"
    assert cache.get("az", "t1", ["staff"], 1) is None
    assert cache.get("az", "t2", ["hr", "staff"], 1) is None
    # "az" and "b[" collide in a 32-bit multiply-by-31 hash.
    assert cache.get("b[", "t1", ["hr", "staff"], 1) is None
