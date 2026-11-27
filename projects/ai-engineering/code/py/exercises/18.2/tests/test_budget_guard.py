"""Exercise 18.2: Execution Budget Guards Tests (Python track).

The Python twin of code/ts/exercises/18.2/tests/index.test.ts.
"""

from __future__ import annotations

import pytest

from bookrun.target import load

mod = load("budget_guard")
BudgetGuard = mod.BudgetGuard


def test_tracks_steps_and_token_counts_accurately() -> None:
    guard = BudgetGuard({"maxSteps": 5, "maxTokens": 10_000, "maxCost": 0.5})
    assert guard.is_exceeded() is False

    guard.record_step(100, 50)
    u1 = guard.get_usage()
    assert u1["steps"] == 1
    assert u1["inputTokens"] == 100
    assert u1["outputTokens"] == 50
    assert u1["totalTokens"] == 150
    assert u1["isExceeded"] is False


def test_calculates_cost_using_token_pricing() -> None:
    guard = BudgetGuard(
        {
            "maxCost": 1.0,
            "maxTokens": 500_000,
            "inputTokenPricePerMillion": 3.0,
            "outputTokenPricePerMillion": 15.0,
        }
    )

    guard.record_step(100_000, 20_000)
    usage = guard.get_usage()
    assert pytest.approx(usage["totalCost"], abs=1e-4) == 0.6
    assert usage["isExceeded"] is False


def test_agent_respects_token_budget() -> None:
    guard = BudgetGuard({"maxTokens": 1_000})

    guard.record_step(600, 200)  # 800 total
    assert guard.is_exceeded() is False

    guard.record_step(200, 100)  # 1,100 total -> exceeded!
    assert guard.is_exceeded() is True
    assert "Token limit reached" in (guard.get_usage()["exceededReason"] or "")


def test_stops_execution_when_dollar_cost_limit_exceeded() -> None:
    guard = BudgetGuard(
        {
            "maxCost": 0.05,
            "inputTokenPricePerMillion": 10.0,
            "outputTokenPricePerMillion": 30.0,
        }
    )

    guard.record_step(2_000, 2_000)
    assert guard.is_exceeded() is True
    assert "Cost limit reached" in (guard.get_usage()["exceededReason"] or "")


def test_generates_graceful_fallback_with_partial_findings() -> None:
    guard = BudgetGuard({"maxSteps": 2})
    guard.record_step(50, 25)
    guard.record_step(50, 25)

    assert guard.is_exceeded() is True

    fallback = guard.generate_fallback(
        "Find database bottlenecks",
        [
            "Query cache hit rate is 42%",
            "Indexed queries average 1.2ms latency",
        ],
    )

    assert "Execution stopped early due to budget guardrail" in fallback
    assert "Step limit reached" in fallback
    assert "Query cache hit rate is 42%" in fallback
    assert "Find database bottlenecks" in fallback
