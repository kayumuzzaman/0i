"""Tests for Chapter 31 examples (Python track)."""

from __future__ import annotations

import runpy
import subprocess
import sys
from pathlib import Path

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "31"


def test_observability_example_matches_recording() -> None:
    recorded = (EXAMPLES_DIR / "observability.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "observability.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded

def test_blames_the_earliest_stage_and_prices_sonnet() -> None:
    example = runpy.run_path(str(EXAMPLES_DIR / "observability.py"))
    span, diagnose = example["Span"], example["diagnose_trace"]

    def make(span_id: str, name: str, status: str, **attributes: int) -> object:
        return span(
            span_id=span_id, name=name, duration_ms=1, status=status, attributes=attributes
        )

    tool = make("tool", "execute_tool a", "ERROR")
    assert diagnose([tool, make("llm", "chat m", "ERROR")]).culprit_span_id == "llm"
    assert diagnose([make("first", "execute_tool a", "OK"), tool]).culprit_span_id == "tool"
    big = make("big", "chat m", "OK", prompt_tokens=40_000)
    assert diagnose([tool, big]).stage == "STAGE_3_PROMPT_CONTEXT"
    metrics = example["aggregate_trace"](
        [make("c", "chat m", "OK", prompt_tokens=1000, completion_tokens=200)]
    )
    assert metrics.estimated_cost_usd == 0.004
