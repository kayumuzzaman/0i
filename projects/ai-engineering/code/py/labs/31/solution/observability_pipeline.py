"""Lab 31 Solution: Production Observability Pipeline, Root-Cause Playbook & Drift Detection."""

from __future__ import annotations

import math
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
        prompt_tokens = 0
        completion_tokens = 0
        error_count = 0
        max_end_time = 0
        min_start_time = spans[0].start_time_ms if spans else 0

        for span in spans:
            min_start_time = min(min_start_time, span.start_time_ms)
            end_time = span.start_time_ms + span.duration_ms
            max_end_time = max(max_end_time, end_time)

            if span.status == "ERROR":
                error_count += 1

            pt = int(span.attributes.get("gen_ai.usage.input_tokens", 0))
            ct = int(span.attributes.get("gen_ai.usage.output_tokens", 0))
            prompt_tokens += pt
            completion_tokens += ct

        total_tokens = prompt_tokens + completion_tokens
        # Claude Sonnet 5.5: $2 per million input tokens, $10 per million output
        cost = (prompt_tokens / 1_000_000.0) * 2.0 + (completion_tokens / 1_000_000.0) * 10.0

        return TraceSummary(
            trace_id=trace_id,
            total_duration_ms=max(0, max_end_time - min_start_time),
            span_count=len(spans),
            error_count=error_count,
            total_tokens=total_tokens,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            estimated_cost_usd=round(cost, 4),
        )

    def diagnose_root_cause(self, spans: list[OpenTelemetrySpan]) -> RootCauseDiagnosis:
        """Stages are checked in pipeline order: the earliest anomaly is blamed."""
        # Stage 2: Retrieval
        for span in spans:
            if span.name.startswith("rag."):
                hits = span.attributes.get("retrieval.hit_count", -1)
                if hits == 0 or span.status == "ERROR":
                    return RootCauseDiagnosis(
                        stage="STAGE_2_RETRIEVAL",
                        culprit_span_id=span.span_id,
                        summary="Vector retrieval returned zero documents or query failed.",
                        remediation_advice="Review similarity search thresholds, query expansion, and collection health.",
                    )

        # Stage 3: Prompt & Context Window (over 32k tokens)
        total_tokens = sum(
            int(s.attributes.get("gen_ai.usage.input_tokens", 0))
            + int(s.attributes.get("gen_ai.usage.output_tokens", 0))
            for s in spans
        )
        if total_tokens > 32_000:
            return RootCauseDiagnosis(
                stage="STAGE_3_PROMPT_CONTEXT",
                culprit_span_id=None,
                summary=f"Context window overflow or token thrashing ({total_tokens} tokens).",
                remediation_advice="Add trajectory deduplication, loop breakers, and message truncation.",
            )

        # Stage 4: Model Inference
        for span in spans:
            if span.name.startswith("chat ") and span.status == "ERROR":
                err = str(span.attributes.get("error.type", "InferenceError"))
                return RootCauseDiagnosis(
                    stage="STAGE_4_MODEL_INFERENCE",
                    culprit_span_id=span.span_id,
                    summary=f"Model generation failed: {err}.",
                    remediation_advice="Check provider rate limits, API quotas, or structured decoding grammars.",
                )

        # Stage 5: Tool Execution
        for span in spans:
            if span.name.startswith("execute_tool") and span.status == "ERROR":
                err = str(span.attributes.get("error.type", "ExecutionError"))
                return RootCauseDiagnosis(
                    stage="STAGE_5_TOOL_EXECUTION",
                    culprit_span_id=span.span_id,
                    summary=f"Tool execution failed: {err}.",
                    remediation_advice="Check external system network timeouts, credentials, and error status.",
                )

        # Stage 6: Tool Output Ingestion
        for span in spans:
            if span.name.startswith("tool.parse_output") and span.status == "ERROR":
                return RootCauseDiagnosis(
                    stage="STAGE_6_TOOL_OUTPUT",
                    culprit_span_id=span.span_id,
                    summary="Agent failed to parse or deserialize tool output observation.",
                    remediation_advice="Verify downstream API JSON contract and truncation limits.",
                )

        # Stage 7: Guardrail / Egress Policy check
        for span in spans:
            if span.name.startswith("guardrail.") and span.status == "ERROR":
                return RootCauseDiagnosis(
                    stage="STAGE_7_GUARDRAIL_EGRESS",
                    culprit_span_id=span.span_id,
                    summary="Egress guardrail policy violation or sensitive data leakage blocked.",
                    remediation_advice="Inspect filtered output for PII or prohibited instruction patterns.",
                )

        return RootCauseDiagnosis(
            stage="HEALTHY",
            culprit_span_id=None,
            summary="Trace succeeded with no pipeline faults detected.",
            remediation_advice="No remediation required.",
        )

    def detect_semantic_drift(
        self,
        baseline_centroid: list[float],
        current_centroid: list[float],
        threshold: float = 0.2,
    ) -> DriftAlert:
        if len(baseline_centroid) != len(current_centroid):
            return DriftAlert(
                drift_distance=1.0,
                alert_triggered=True,
                threshold=threshold,
                recommendation="Dimension mismatch between embedding vectors.",
            )

        dot = sum(a * b for a, b in zip(baseline_centroid, current_centroid))
        norm_a = sum(a * a for a in baseline_centroid)
        norm_b = sum(b * b for b in current_centroid)

        distance = 1.0
        if norm_a > 0 and norm_b > 0:
            cosine_sim = dot / (math.sqrt(norm_a) * math.sqrt(norm_b))
            distance = max(0.0, 1.0 - cosine_sim)

        drift_distance = round(distance, 4)
        alert_triggered = drift_distance > threshold

        recommendation = (
            "Semantic drift exceeds threshold. Trigger topic re-clustering and update golden evaluation sets."
            if alert_triggered
            else "Semantic distribution stable within nominal boundaries."
        )

        return DriftAlert(
            drift_distance=drift_distance,
            alert_triggered=alert_triggered,
            threshold=threshold,
            recommendation=recommendation,
        )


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
    """An in-memory OTLP-style collector with measured, not authored, drift alerts."""

    def __init__(self) -> None:
        self._exported: list[ExportedSpan] = []

    def export(self, spans: list[OpenTelemetrySpan], exported_at_ms: int = 0) -> int:
        for span in spans:
            trace_id = str(getattr(span, "trace_id", "default") or "default")
            self._exported.append(ExportedSpan(trace_id, span, exported_at_ms))
        return len(spans)

    def get_spans(self) -> list[ExportedSpan]:
        return list(self._exported)

    def get_trace(self, trace_id: str) -> list[OpenTelemetrySpan]:
        return [e.span for e in self._exported if e.trace_id == trace_id]

    def centroid(self, start_ms: int, end_ms: int) -> list[float]:
        inp = out = 0.0
        for e in self._exported:
            if start_ms <= e.span.start_time_ms < end_ms:
                inp += float(e.span.attributes.get("gen_ai.usage.input_tokens", 0))
                out += float(e.span.attributes.get("gen_ai.usage.output_tokens", 0))
        total = inp + out
        return [inp / total, out / total] if total else [0.0, 0.0]

    def monitor_windows(
        self, window_size_ms: int, threshold: float = 0.2
    ) -> list[WindowDrift]:
        if not self._exported:
            return []
        times = [e.span.start_time_ms for e in self._exported]
        low, high = min(times), max(times)
        pipeline = ObservabilityPipeline()
        alerts: list[WindowDrift] = []
        previous: list[float] | None = None
        index = 0
        start = low
        while start <= high:
            current = self.centroid(start, start + window_size_ms)
            if any(current):
                if previous is not None:
                    drift = pipeline.detect_semantic_drift(previous, current, threshold)
                    alerts.append(
                        WindowDrift(
                            from_window=index - 1,
                            to_window=index,
                            distance=drift.drift_distance,
                            alert_triggered=drift.alert_triggered,
                        )
                    )
                previous = current
            start += window_size_ms
            index += 1
        return alerts

    def getSpans(self) -> list[ExportedSpan]:
        return self.get_spans()

    def getTrace(self, trace_id: str) -> list[OpenTelemetrySpan]:
        return self.get_trace(trace_id)

    def monitorWindows(
        self, window_size_ms: int, threshold: float = 0.2
    ) -> list[WindowDrift]:
        return self.monitor_windows(window_size_ms, threshold)
