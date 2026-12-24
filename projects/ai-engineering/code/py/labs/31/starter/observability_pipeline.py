"""Lab 31 Starter: Production Observability Pipeline, Root-Cause Playbook & Drift Detection."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class OpenTelemetrySpan:
    span_id: str
    name: str
    service: str
    start_time_ms: int
    duration_ms: int
    status: str
    parent_span_id: str | None = None
    attributes: dict[str, Any] = field(default_factory=dict[str, Any])


@dataclass
class TraceSummary:
    trace_id: str
    total_duration_ms: int
    span_count: int
    error_count: int
    total_tokens: int
    prompt_tokens: int
    completion_tokens: int
    estimated_cost_usd: float


@dataclass
class RootCauseDiagnosis:
    stage: str
    culprit_span_id: str | None
    summary: str
    remediation_advice: str


@dataclass
class DriftAlert:
    drift_distance: float
    alert_triggered: bool
    threshold: float
    recommendation: str


class ObservabilityPipeline:
    """Production observability, tracing, and diagnostics engine."""

    def aggregate_trace(
        self,
        trace_id: str,
        spans: list[OpenTelemetrySpan],
    ) -> TraceSummary:
        # TODO: Calculate duration, token counts, cost estimate, and errors.
        # Cost at Claude Sonnet 5.5 rates: $2 per million input tokens, $10 per million output.
        return TraceSummary(
            trace_id=trace_id,
            total_duration_ms=0,
            span_count=0,
            error_count=0,
            total_tokens=0,
            prompt_tokens=0,
            completion_tokens=0,
            estimated_cost_usd=0.0,
        )

    def diagnose_root_cause(self, spans: list[OpenTelemetrySpan]) -> RootCauseDiagnosis:
        # TODO: Classify failure into 7 stages (retrieval, context, inference, tools, guardrails).
        # Check the stages in pipeline order (2 first, 7 last) over every span: blame the earliest.
        return RootCauseDiagnosis(
            stage="HEALTHY",
            culprit_span_id=None,
            summary="",
            remediation_advice="",
        )

    def detect_semantic_drift(
        self,
        baseline_centroid: list[float],
        current_centroid: list[float],
        threshold: float = 0.2,
    ) -> DriftAlert:
        # TODO: Compute cosine distance between centroids and fire alert
        return DriftAlert(
            drift_distance=0.0,
            alert_triggered=False,
            threshold=threshold,
            recommendation="",
        )


# TODO: implement an in-memory OTel-style collector with computed drift alerts.
@dataclass
class ExportedSpan:
    trace_id: str
    span: OpenTelemetrySpan
    exported_at_ms: int


@dataclass
class WindowDrift:
    from_window: int
    to_window: int
    distance: float
    alert_triggered: bool


class InMemorySpanCollector:
    def export(self, spans: list[OpenTelemetrySpan], _exported_at_ms: int = 0) -> int:
        return 0

    def get_spans(self) -> list[ExportedSpan]:
        return []

    def get_trace(self, _trace_id: str) -> list[OpenTelemetrySpan]:
        return []

    def centroid(self, _start_ms: int, _end_ms: int) -> list[float]:
        return [0.0, 0.0]

    def monitor_windows(self, _window_size_ms: int, _threshold: float = 0.2) -> list[WindowDrift]:
        return []

    def getSpans(self) -> list[ExportedSpan]:
        return self.get_spans()

    def getTrace(self, trace_id: str) -> list[OpenTelemetrySpan]:
        return self.get_trace(trace_id)

    def monitorWindows(
        self, window_size_ms: int, threshold: float = 0.2
    ) -> list[WindowDrift]:
        return self.monitor_windows(window_size_ms, threshold)
