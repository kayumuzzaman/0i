"""Exercise 31.1 Starter: OpenTelemetry Trace Tree Aggregator."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class Span:
    span_id: str
    name: str
    duration_ms: int
    status: str
    parent_span_id: str | None = None
    prompt_tokens: int = 0
    completion_tokens: int = 0


@dataclass
class TraceSummary:
    total_duration_ms: int
    total_tokens: int
    estimated_cost_usd: float
    failed_span_ids: list[str]


def aggregate_trace_tree(spans: list[Span]) -> TraceSummary:
    # TODO: Aggregate trace metrics.
    # Cost at EXAMPLE prices, not a provider's: $2 per million input tokens, $10 per million output.
    return TraceSummary(
        total_duration_ms=0,
        total_tokens=0,
        estimated_cost_usd=0.0,
        failed_span_ids=[],
    )
