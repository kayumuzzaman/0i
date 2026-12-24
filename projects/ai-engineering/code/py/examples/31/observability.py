"""Chapter 31 Example: Production Observability, Tracing, and Root-Cause Analysis.

Demonstrates:
1. OpenTelemetry span aggregation (latency, tokens, estimated cost).
2. 7-Stage Root-Cause diagnostic classifier.
3. Sliding-window semantic drift detection.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any


@dataclass
class Span:
    span_id: str
    name: str
    duration_ms: int
    status: str
    parent_span_id: str | None = None
    attributes: dict[str, Any] = field(default_factory=dict[str, Any])


@dataclass
class TraceMetrics:
    total_duration_ms: int
    total_tokens: int
    prompt_tokens: int
    completion_tokens: int
    estimated_cost_usd: float
    error_count: int


def aggregate_trace(spans: list[Span]) -> TraceMetrics:
    total_tokens = 0
    prompt_tokens = 0
    completion_tokens = 0
    error_count = 0
    total_duration_ms = 0

    for span in spans:
        if span.parent_span_id is None:
            total_duration_ms = span.duration_ms
        pt = int(span.attributes.get("prompt_tokens", 0))
        ct = int(span.attributes.get("completion_tokens", 0))
        prompt_tokens += pt
        completion_tokens += ct
        total_tokens += pt + ct
        if span.status == "ERROR":
            error_count += 1

    # Claude Sonnet 5.5: $2 per million input tokens, $10 per million output
    estimated_cost_usd = (prompt_tokens / 1_000_000.0) * 2.0 + (
        completion_tokens / 1_000_000.0
    ) * 10.0

    return TraceMetrics(
        total_duration_ms=total_duration_ms,
        total_tokens=total_tokens,
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
        estimated_cost_usd=round(estimated_cost_usd, 4),
        error_count=error_count,
    )


@dataclass
class DiagnosticResult:
    stage: str
    culprit_span_id: str | None
    summary: str


def diagnose_trace(spans: list[Span]) -> DiagnosticResult:
    """Stages are checked in pipeline order: the earliest anomaly is blamed."""
    # Check Stage 2: Retrieval
    for span in spans:
        if span.name.startswith("rag."):
            hits = span.attributes.get("retrieval_hits", None)
            if hits == 0 or span.status == "ERROR":
                return DiagnosticResult(
                    stage="STAGE_2_RETRIEVAL",
                    culprit_span_id=span.span_id,
                    summary="Zero documents returned from vector search or retrieval index error.",
                )

    # Check Stage 3: Prompt & Context Window (over 32,000 tokens)
    total_tokens = sum(
        int(s.attributes.get("prompt_tokens", 0)) + int(s.attributes.get("completion_tokens", 0))
        for s in spans
    )
    if total_tokens > 32_000:
        return DiagnosticResult(
            stage="STAGE_3_PROMPT_CONTEXT",
            culprit_span_id=None,
            summary=f"Excessive token budget consumption ({total_tokens} tokens) indicating context thrashing or loop.",
        )

    # Check Stage 4: Model Inference
    for span in spans:
        if span.name.startswith("chat ") and span.status == "ERROR":
            err_type = span.attributes.get("error_type", "inference exception")
            return DiagnosticResult(
                stage="STAGE_4_MODEL_INFERENCE",
                culprit_span_id=span.span_id,
                summary=f"Model generation failed: {err_type}.",
            )

    # Check Stage 5: Tool Execution
    for span in spans:
        if span.name.startswith("execute_tool") and span.status == "ERROR":
            tool_name = span.attributes.get("tool_name", "unknown")
            err_type = span.attributes.get("error_type", "unhandled error")
            return DiagnosticResult(
                stage="STAGE_5_TOOL_EXECUTION",
                culprit_span_id=span.span_id,
                summary=f"Tool '{tool_name}' failed execution: {err_type}.",
            )

    return DiagnosticResult(
        stage="HEALTHY",
        culprit_span_id=None,
        summary="All spans succeeded within operational limits.",
    )


def compute_semantic_drift(
    baseline_centroid: list[float],
    current_centroid: list[float],
) -> float:
    if len(baseline_centroid) != len(current_centroid):
        return 1.0
    dot_product = sum(a * b for a, b in zip(baseline_centroid, current_centroid))
    norm_a = sum(a * a for a in baseline_centroid)
    norm_b = sum(b * b for b in current_centroid)
    if norm_a == 0 or norm_b == 0:
        return 1.0
    cosine_sim = dot_product / (math.sqrt(norm_a) * math.sqrt(norm_b))
    distance = max(0.0, 1.0 - cosine_sim)
    return round(distance, 4)


def run_observability_pipeline() -> None:
    print("=== AI Observability & Quality Monitoring Pipeline ===")

    # Trace A: Nominal Healthy Run
    trace_a = [
        Span(
            span_id="span_101",
            name="POST /agent/run",
            duration_ms=1420,
            status="OK",
        ),
        Span(
            span_id="span_102",
            parent_span_id="span_101",
            name="rag.hybrid_search",
            duration_ms=110,
            status="OK",
            attributes={"retrieval_hits": 5},
        ),
        Span(
            span_id="span_103",
            parent_span_id="span_101",
            name="chat claude-sonnet-5-5",
            duration_ms=820,
            status="OK",
            attributes={
                "prompt_tokens": 850,
                "completion_tokens": 120,
                "model": "claude-sonnet-5-5",
            },
        ),
        Span(
            span_id="span_104",
            parent_span_id="span_101",
            name="execute_tool query_database",
            duration_ms=240,
            status="OK",
            attributes={"tool_name": "query_database"},
        ),
    ]

    metrics_a = aggregate_trace(trace_a)
    diag_a = diagnose_trace(trace_a)

    print("Trace A (Nominal):")
    print(f"- Duration: {metrics_a.total_duration_ms}ms")
    print(
        f"- Tokens: {metrics_a.total_tokens} (Prompt: {metrics_a.prompt_tokens}, Completion: {metrics_a.completion_tokens})"
    )
    print(f"- Estimated Cost: ${metrics_a.estimated_cost_usd:.4f}")
    print(f"- Diagnosis: {diag_a.stage} - {diag_a.summary}")

    # Trace B: Planted Fault: Tool Execution Timeout
    trace_b = [
        Span(
            span_id="span_201",
            name="POST /agent/run",
            duration_ms=5100,
            status="ERROR",
        ),
        Span(
            span_id="span_202",
            parent_span_id="span_201",
            name="rag.hybrid_search",
            duration_ms=95,
            status="OK",
            attributes={"retrieval_hits": 3},
        ),
        Span(
            span_id="span_203",
            parent_span_id="span_201",
            name="execute_tool query_database",
            duration_ms=5000,
            status="ERROR",
            attributes={
                "tool_name": "deploy_service",
                "error_type": "ETIMEDOUT",
            },
        ),
    ]

    metrics_b = aggregate_trace(trace_b)
    diag_b = diagnose_trace(trace_b)

    print("\nTrace B (Planted Tool Fault):")
    print(f"- Duration: {metrics_b.total_duration_ms}ms")
    print(f"- Errors: {metrics_b.error_count}")
    print(f"- Diagnosis: {diag_b.stage} (Culprit: {diag_b.culprit_span_id})")
    print(f"- Summary: {diag_b.summary}")

    # Semantic Drift Calculation across sliding 24h window
    baseline_centroid = [0.85, 0.12, 0.05, 0.02]
    current_centroid_shifted = [0.45, 0.65, 0.15, 0.08]

    drift_dist = compute_semantic_drift(baseline_centroid, current_centroid_shifted)
    drift_alert = drift_dist > 0.15

    print("\nSemantic Drift Monitoring (24h Window):")
    print(f"- Centroid Cosine Distance: {drift_dist:.4f}")
    print(f"- Alert Triggered: {str(drift_alert).lower()} (Threshold: 0.1500)")


if __name__ == "__main__":
    run_observability_pipeline()
