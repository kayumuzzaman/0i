"""Tests for Exercise 34.2: Model Router with Latency Budget & Circuit Breaker."""

from __future__ import annotations

import math

from bookrun.target import load

ex_mod = load("index")


def test_routes_to_fast_model_when_budget_is_tight() -> None:
    fast = ex_mod.ModelSpec("claude-haiku-5-5", 200, 0.0005)
    reasoning = ex_mod.ModelSpec("claude-sonnet-5-6", 800, 0.01)
    router = ex_mod.LatencyBudgetRouter(fast, reasoning)

    decision = router.route(1000, 400)
    assert decision.selected_model == "claude-haiku-5-5"
    assert decision.fallback_used is False
    assert math.isclose(decision.estimated_cost, 0.0005)


def test_routes_to_reasoning_model_when_budget_is_generous() -> None:
    fast = ex_mod.ModelSpec("claude-haiku-5-5", 200, 0.0005)
    reasoning = ex_mod.ModelSpec("claude-sonnet-5-6", 800, 0.01)
    router = ex_mod.LatencyBudgetRouter(fast, reasoning)

    decision = router.route(1000, 1000)
    assert decision.selected_model == "claude-sonnet-5-6"
    assert decision.fallback_used is False
    assert math.isclose(decision.estimated_cost, 0.01)


def test_falls_back_when_reasoning_circuit_trips() -> None:
    fast = ex_mod.ModelSpec("claude-haiku-5-5", 200, 0.0005)
    reasoning = ex_mod.ModelSpec("claude-sonnet-5-6", 800, 0.01)
    router = ex_mod.LatencyBudgetRouter(fast, reasoning)

    # Fail 1
    d1 = router.route(1000, 1000, False, True, 100)
    assert d1.selected_model == "claude-haiku-5-5"
    assert d1.fallback_used is True

    # Fail 2 -> trips reasoning breaker to OPEN
    _ = router.route(1000, 1000, False, True, 200)
    assert router.reasoning_breaker.state == "OPEN"

    # Next request routes directly to fallback without trying reasoning
    d3 = router.route(1000, 1000, False, False, 300)
    assert d3.selected_model == "claude-haiku-5-5"
    assert d3.fallback_used is True


def test_a_failure_of_the_fallback_is_recorded_too() -> None:
    fast = ex_mod.ModelSpec("claude-haiku-5-5", 200, 0.0005)
    reasoning = ex_mod.ModelSpec("claude-sonnet-5-6", 800, 0.01)
    router = ex_mod.LatencyBudgetRouter(fast, reasoning)

    # Both tiers fail twice: each breaker opens, whichever tier was the fallback.
    assert router.route(1000, 1000, True, True, 100).selected_model == "none"
    assert router.route(1000, 1000, True, True, 200).selected_model == "none"
    assert router.reasoning_breaker.state == "OPEN"
    assert router.fast_breaker.state == "OPEN"
