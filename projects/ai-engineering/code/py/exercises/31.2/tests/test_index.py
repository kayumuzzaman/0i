"""Tests for Exercise 31.2: 7-Stage Root-Cause Diagnostic Classifier."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def test_diagnoses_retrieval_stage_failure() -> None:
    spans = [
        ex_mod.SpanRecord(span_id="r1", name="rag.query", status="OK", attributes={"hits": 0})
    ]
    report = ex_mod.classify_root_cause(spans)
    assert report.stage == "STAGE_2_RETRIEVAL"
    assert report.culprit_span_id == "r1"


def test_diagnoses_tool_and_guardrail_stages() -> None:
    tool_spans = [
        ex_mod.SpanRecord(
            span_id="t1",
            name="execute_tool action",
            status="ERROR",
            attributes={"error.type": "Timeout"},
        )
    ]
    assert ex_mod.classify_root_cause(tool_spans).stage == "STAGE_5_TOOL_EXECUTION"

    guard_spans = [
        ex_mod.SpanRecord(
            span_id="g1",
            name="guardrail.verify",
            status="ERROR",
            attributes={"error.type": "PIIBlock"},
        )
    ]
    assert ex_mod.classify_root_cause(guard_spans).stage == "STAGE_7_GUARDRAIL_EGRESS"

def test_blames_the_earliest_stage_in_pipeline_order() -> None:
    def span(span_id: str, name: str, status: str = "ERROR", **attributes: int) -> object:
        return ex_mod.SpanRecord(span_id=span_id, name=name, status=status, attributes=attributes)

    # Listed downstream first: the order of the stages decides, not the list.
    spans = [
        span("g1", "guardrail.verify"),
        span("p1", "tool.parse_output"),
        span("t1", "execute_tool a"),
        span("m1", "chat m"),
        span("c1", "chat m", "OK", tokens=40_000),
        span("r1", "rag.query", "OK", hits=0),
    ]
    stages = [ex_mod.classify_root_cause(spans[:n]).stage for n in range(2, 7)]
    assert stages == [
        "STAGE_6_TOOL_OUTPUT",
        "STAGE_5_TOOL_EXECUTION",
        "STAGE_4_MODEL_INFERENCE",
        "STAGE_3_PROMPT_CONTEXT",
        "STAGE_2_RETRIEVAL",
    ]
