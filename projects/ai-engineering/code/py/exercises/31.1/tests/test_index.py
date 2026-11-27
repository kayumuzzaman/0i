"""Tests for Exercise 31.1: OpenTelemetry Trace Tree Aggregator."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def test_aggregates_nominal_trace() -> None:
    spans = [
        ex_mod.Span(span_id="s1", name="root", duration_ms=450, status="OK"),
        ex_mod.Span(
            span_id="s2",
            parent_span_id="s1",
            name="llm",
            duration_ms=300,
            status="OK",
            prompt_tokens=1000,
            completion_tokens=200,
        ),
    ]

    result = ex_mod.aggregate_trace_tree(spans)
    assert result.total_duration_ms == 450
    assert result.total_tokens == 1200
    assert result.estimated_cost_usd == 0.006
    assert result.failed_span_ids == []


def test_identifies_failed_spans() -> None:
    spans = [
        ex_mod.Span(span_id="s1", name="root", duration_ms=1200, status="ERROR"),
        ex_mod.Span(span_id="s2", parent_span_id="s1", name="tool", duration_ms=800, status="ERROR"),
    ]

    result = ex_mod.aggregate_trace_tree(spans)
    assert result.failed_span_ids == ["s1", "s2"]
