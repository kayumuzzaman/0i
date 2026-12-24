"""Tests for Lab 31: Production Observability Pipeline & Root-Cause Playbook."""

from __future__ import annotations

from typing import Any

from bookrun.target import load

obs_mod = load("observability_pipeline")


def test_checkpoint_1_aggregates_trace_metrics() -> None:
    pipeline = obs_mod.ObservabilityPipeline()
    spans = [
        obs_mod.OpenTelemetrySpan(
            span_id="root",
            name="POST /agent",
            service="gateway",
            start_time_ms=1000,
            duration_ms=800,
            status="OK",
        ),
        obs_mod.OpenTelemetrySpan(
            span_id="child1",
            parent_span_id="root",
            name="chat claude-sonnet-5-5",
            service="llm",
            start_time_ms=1200,
            duration_ms=400,
            status="OK",
            attributes={
                "gen_ai.usage.input_tokens": 1200,
                "gen_ai.usage.output_tokens": 300,
            },
        ),
        obs_mod.OpenTelemetrySpan(
            span_id="child2",
            parent_span_id="root",
            name="execute_tool query_database",
            service="tool-runner",
            start_time_ms=1600,
            duration_ms=200,
            status="ERROR",
            attributes={
                "error.type": "ConnectionRefused",
            },
        ),
    ]

    summary = pipeline.aggregate_trace("trace-abc-123", spans)
    assert summary.trace_id == "trace-abc-123"
    assert summary.span_count == 3
    assert summary.error_count == 1
    assert summary.total_tokens == 1500
    assert summary.prompt_tokens == 1200
    assert summary.completion_tokens == 300
    assert summary.estimated_cost_usd == 0.0054
    assert summary.total_duration_ms == 800


def test_checkpoint_2_classifies_planted_faults() -> None:
    pipeline = obs_mod.ObservabilityPipeline()

    # 1. Retrieval empty
    diag1 = pipeline.diagnose_root_cause(
        [
            obs_mod.OpenTelemetrySpan(
                span_id="rag_span",
                name="rag.hybrid_search",
                service="retrieval",
                start_time_ms=100,
                duration_ms=50,
                status="OK",
                attributes={"retrieval.hit_count": 0},
            )
        ]
    )
    assert diag1.stage == "STAGE_2_RETRIEVAL"
    assert diag1.culprit_span_id == "rag_span"

    # 2. Context window overflow / loop thrashing
    diag2 = pipeline.diagnose_root_cause(
        [
            obs_mod.OpenTelemetrySpan(
                span_id="llm_spike",
                name="chat claude-sonnet-5-5",
                service="llm",
                start_time_ms=100,
                duration_ms=2000,
                status="OK",
                attributes={"gen_ai.usage.input_tokens": 35000, "gen_ai.usage.output_tokens": 500},
            )
        ]
    )
    assert diag2.stage == "STAGE_3_PROMPT_CONTEXT"

    # 3. Model inference failure
    diag3 = pipeline.diagnose_root_cause(
        [
            obs_mod.OpenTelemetrySpan(
                span_id="model_err",
                name="chat claude-sonnet-5-5",
                service="llm",
                start_time_ms=100,
                duration_ms=300,
                status="ERROR",
                attributes={"error.type": "RateLimitError"},
            )
        ]
    )
    assert diag3.stage == "STAGE_4_MODEL_INFERENCE"
    assert diag3.culprit_span_id == "model_err"

    # 4. Tool execution failure
    diag4 = pipeline.diagnose_root_cause(
        [
            obs_mod.OpenTelemetrySpan(
                span_id="tool_err",
                name="execute_tool db_query",
                service="tools",
                start_time_ms=100,
                duration_ms=500,
                status="ERROR",
                attributes={"error.type": "TimeoutException"},
            )
        ]
    )
    assert diag4.stage == "STAGE_5_TOOL_EXECUTION"
    assert diag4.culprit_span_id == "tool_err"

    # 5. Tool output parsing failure
    diag5 = pipeline.diagnose_root_cause(
        [
            obs_mod.OpenTelemetrySpan(
                span_id="parse_err",
                name="tool.parse_output",
                service="agent",
                start_time_ms=100,
                duration_ms=20,
                status="ERROR",
                attributes={"error.type": "SyntaxError"},
            )
        ]
    )
    assert diag5.stage == "STAGE_6_TOOL_OUTPUT"

    # 6. Egress guardrail block
    diag6 = pipeline.diagnose_root_cause(
        [
            obs_mod.OpenTelemetrySpan(
                span_id="guard_err",
                name="guardrail.pii_redact",
                service="security",
                start_time_ms=100,
                duration_ms=30,
                status="ERROR",
                attributes={"error.type": "PolicyViolation"},
            )
        ]
    )
    assert diag6.stage == "STAGE_7_GUARDRAIL_EGRESS"


def test_checkpoint_3_detects_semantic_drift() -> None:
    pipeline = obs_mod.ObservabilityPipeline()
    baseline = [0.9, 0.1, 0.0]
    shifted = [0.1, 0.9, 0.0]

    alert = pipeline.detect_semantic_drift(baseline, shifted, 0.15)
    assert alert.alert_triggered is True
    assert alert.drift_distance > 0.5
    assert "Trigger topic re-clustering" in alert.recommendation

    stable = pipeline.detect_semantic_drift(baseline, baseline, 0.15)
    assert stable.alert_triggered is False
    assert stable.drift_distance == 0.0


def test_checkpoint_4_collector_exports_spans_and_alerts_on_measured_drift() -> None:
    def span(span_id: str, start: int, inp: int, out: int) -> Any:
        return obs_mod.OpenTelemetrySpan(
            span_id=span_id,
            name="chat model",
            service="llm",
            start_time_ms=start,
            duration_ms=10,
            status="OK",
            attributes={
                "gen_ai.usage.input_tokens": inp,
                "gen_ai.usage.output_tokens": out,
            },
        )

    collector = obs_mod.InMemorySpanCollector()
    assert collector.export([span("a", 100, 900, 100), span("b", 150, 950, 50)], 1000) == 2
    assert len(collector.get_spans()) == 2
    assert len(collector.get_trace("default")) == 2
    assert collector.centroid(100, 200)[0] > 0.9

    drifted = span("c", 250, 100, 900)
    drifted.trace_id = "drift"
    collector.export([drifted], 2000)
    assert len(collector.get_trace("drift")) == 1
    alerts = collector.monitor_windows(100, 0.2)
    assert len(alerts) == 1
    assert alerts[0].distance > 0.2
    assert alerts[0].alert_triggered is True

    stable = obs_mod.InMemorySpanCollector()
    stable.export([span("s1", 100, 900, 100), span("s2", 250, 950, 50)])
    steady = stable.monitor_windows(100, 0.2)
    assert len(steady) == 1
    assert steady[0].alert_triggered is False

def test_checkpoint_2_blames_the_earliest_stage_looking_at_every_span() -> None:
    pipeline = obs_mod.ObservabilityPipeline()

    def span(span_id: str, name: str, status: str, **attributes: int) -> object:
        return obs_mod.OpenTelemetrySpan(
            span_id=span_id,
            name=name,
            service="s",
            start_time_ms=0,
            duration_ms=1,
            status=status,
            attributes={k.replace("__", "."): v for k, v in attributes.items()},
        )

    retrieval = span("rag", "rag.search", "OK", retrieval__hit_count=0)
    guard = span("guard", "guardrail.egress", "ERROR")
    assert pipeline.diagnose_root_cause([guard, retrieval]).culprit_span_id == "rag"
    # The first span of each kind is fine; the second one failed.
    for name in ("chat m", "execute_tool t"):
        diag = pipeline.diagnose_root_cause(
            [span("first", name, "OK"), span("second", name, "ERROR"), guard]
        )
        assert diag.culprit_span_id == "second"
    first = span("first", "rag.search", "OK", retrieval__hit_count=2)
    assert pipeline.diagnose_root_cause([first, retrieval]).culprit_span_id == "rag"
