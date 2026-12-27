"""Exercise 31.1 Solution: OpenTelemetry Trace Tree Aggregator."""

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
    prompt_tokens = 0
    completion_tokens = 0
    failed_span_ids: list[str] = []
    root_duration = 0

    for span in spans:
        if span.parent_span_id is None:
            root_duration = span.duration_ms
        if span.status == "ERROR":
            failed_span_ids.append(span.span_id)
        prompt_tokens += span.prompt_tokens
        completion_tokens += span.completion_tokens

    total_tokens = prompt_tokens + completion_tokens
    # EXAMPLE prices, not a provider's: $2 per million input tokens, $10 per million output
    cost = (prompt_tokens / 1_000_000.0) * 2.0 + (completion_tokens / 1_000_000.0) * 10.0

    return TraceSummary(
        total_duration_ms=root_duration,
        total_tokens=total_tokens,
        estimated_cost_usd=round(cost, 4),
        failed_span_ids=failed_span_ids,
    )
