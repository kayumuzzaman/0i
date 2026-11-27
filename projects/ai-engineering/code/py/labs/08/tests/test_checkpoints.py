import copy
import importlib.util
import math
from pathlib import Path
from typing import Any

import pytest

from bookrun.target import load

LAB = Path(__file__).parents[1]
spec = importlib.util.spec_from_file_location(
    "chapter08_recordings", LAB / "recordings.py"
)
assert spec and spec.loader
recordings = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recordings)

lab = load("index")
QUESTIONS: list[Any] = recordings.QUESTIONS

POLICY: dict[str, Any] = {
    "thresholds": {"low": 0.2, "medium": 0.5, "high": 0.8},
    "multi_step": 3,
    "max_cost_usd": 1,
    "max_latency_ms": 60_000,
    "estimates": {
        "none": {"cost_usd": 0.0003, "latency_ms": 500},
        "low": {"cost_usd": 0.004, "latency_ms": 1100},
        "medium": {"cost_usd": 0.009, "latency_ms": 2000},
        "high": {"cost_usd": 0.02, "latency_ms": 3600},
    },
}


def test_compare_reasoning_outputs_differ():
    assert "not model measurements" in recordings.PROVENANCE
    assert lab.answers_differ(QUESTIONS, "none", "high") == [
        "decimals",
        "bat-and-ball",
        "weekdays",
        "schedule",
    ]
    assert lab.answers_differ(QUESTIONS, "medium", "high") == ["schedule"]
    assert lab.answers_differ(QUESTIONS, "low", "low") == []


def test_answers_are_normalised():
    assert lab.is_correct("  canberra. ", "Canberra")
    assert lab.is_correct("New  York\n", "new york")
    assert not lab.is_correct("9.11", "9.1")
    assert not lab.is_correct("5..", "5")
    q = copy.deepcopy(QUESTIONS[1])
    q["runs"]["high"]["answer"] = " CANBERRA."
    assert lab.answers_differ([q], "none", "high") == []


def test_cost_latency_tracked():
    rows = lab.compare_reasoning(
        QUESTIONS, recordings.EFFORTS, recordings.EXAMPLE_PRICE
    )
    assert [(r["effort"], r["correct"], r["total"]) for r in rows] == [
        ("none", 2, 6),
        ("low", 4, 6),
        ("medium", 5, 6),
        ("high", 6, 6),
    ]
    expected = [
        (0.00138, 408.333, 0),
        (0.01968, 1016.667, 1220),
        (0.05148, 1866.667, 3340),
        (0.11058, 3483.333, 7280),
    ]
    for row, (cost, latency, reasoning) in zip(rows, expected, strict=True):
        assert row["accuracy"] == pytest.approx(row["correct"] / 6)
        assert row["cost_usd"] == pytest.approx(cost, abs=1e-9)
        assert row["mean_latency_ms"] == pytest.approx(latency, abs=1e-2)
        assert row["reasoning_tokens"] == reasoning


def test_order_and_reasoning_billed_as_output():
    high, none = lab.compare_reasoning(
        [QUESTIONS[5]],
        ["high", "none"],
        {"input_per_mtok": 0, "output_per_mtok": 1_000_000},
    )
    assert high["effort"] == "high"
    assert high["cost_usd"] == pytest.approx(3204)
    assert none["cost_usd"] == pytest.approx(4)


def test_rejects_empty_or_incomplete_inputs():
    with pytest.raises(ValueError):
        lab.compare_reasoning([], recordings.EFFORTS, recordings.EXAMPLE_PRICE)
    with pytest.raises(ValueError):
        lab.compare_reasoning(QUESTIONS, [], recordings.EXAMPLE_PRICE)
    missing = copy.deepcopy(QUESTIONS[0])
    del missing["runs"]["high"]
    with pytest.raises(ValueError):
        lab.compare_reasoning([missing], ["high"], recordings.EXAMPLE_PRICE)


def route(complexity: float, steps: int = 1, **changes: Any) -> str:
    return lab.route_effort(
        {"complexity": complexity, "steps": steps}, {**POLICY, **changes}
    )


def test_effort_router_routes_correctly():
    assert route(0) == "none"
    assert route(0.1) == "none"
    assert route(0.2) == "low"
    assert route(0.3) == "low"
    assert route(0.5) == "medium"
    assert route(0.79) == "medium"
    assert route(0.8) == "high"
    assert route(1) == "high"
    assert route(0.3, 3) == "medium"
    assert route(0.1, 4) == "medium"
    assert route(0.9, 5) == "high"


def test_router_respects_budget():
    assert route(0.9, max_latency_ms=2500) == "medium"
    assert route(0.9, max_latency_ms=3600) == "high"
    assert route(0.9, max_cost_usd=0.005) == "low"
    with pytest.raises(ValueError):
        route(0.9, max_cost_usd=0.0001)


def test_router_rejects_invalid_analysis():
    for complexity in (-0.1, 1.2, math.nan):
        with pytest.raises(ValueError):
            route(complexity)
    for steps in (0, 1.5, -2, True):
        with pytest.raises(ValueError):
            route(0.5, steps)  # type: ignore[arg-type]
