"""Tests for Exercise 35.3: Shadow Model Comparator for Live Production Traffic."""

from __future__ import annotations

import math

from bookrun.target import load

ex_mod = load("index")


def test_computes_word_jaccard_similarity() -> None:
    s1 = "The quick brown fox"
    s2 = "The fast brown fox"
    assert math.isclose(ex_mod.compute_word_jaccard(s1, s2), 0.6)
    assert math.isclose(
        ex_mod.compute_word_jaccard("Identical text", "identical text"), 1.0
    )
    assert math.isclose(
        ex_mod.compute_word_jaccard("Apple orange", "Banana cherry"), 0.0
    )


def test_evaluates_live_candidate_response() -> None:
    comparator = ex_mod.ShadowComparator(0.5)

    comp = comparator.compare(
        ex_mod.ShadowQuery(
            request_id="req-101",
            prompt="Summarize Q3 earnings",
            baseline_response="Revenue grew by ten percent year over year with steady profits.",
            baseline_latency_ms=450,
            baseline_cost_usd=0.002,
            candidate_response="Revenue grew ten percent year over year with consistent margins.",
            candidate_latency_ms=320,
            candidate_cost_usd=0.0015,
        )
    )

    assert comp.request_id == "req-101"
    assert comp.latency_delta_ms == -130
    assert math.isclose(comp.cost_delta_usd, -0.0005, rel_tol=1e-5)
    assert comp.is_agreement is True


def test_aggregates_metrics_across_queries() -> None:
    comparator = ex_mod.ShadowComparator(0.5)

    comparator.compare(
        ex_mod.ShadowQuery(
            request_id="1",
            prompt="Q1",
            baseline_response="Order confirmed #101",
            baseline_latency_ms=400,
            baseline_cost_usd=0.002,
            candidate_response="Your order confirmed #101",
            candidate_latency_ms=300,
            candidate_cost_usd=0.001,
        )
    )

    comparator.compare(
        ex_mod.ShadowQuery(
            request_id="2",
            prompt="Q2",
            baseline_response="Your flight is on schedule",
            baseline_latency_ms=200,
            baseline_cost_usd=0.001,
            candidate_response="Sorry could not find flight status data",
            candidate_latency_ms=500,
            candidate_cost_usd=0.003,
        )
    )

    metrics = comparator.get_aggregate_metrics()
    assert metrics.total_shadowed == 2
    assert math.isclose(metrics.mean_latency_delta_ms, 100.0)
    assert math.isclose(metrics.net_cost_savings_usd, -0.001, rel_tol=1e-5)
    assert math.isclose(metrics.agreement_rate, 0.5)
