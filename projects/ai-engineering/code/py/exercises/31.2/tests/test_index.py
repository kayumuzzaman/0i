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
