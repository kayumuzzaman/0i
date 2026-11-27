"""Tests for Lab 29: Trace Error Analysis & CI Evaluation Pipeline."""

from __future__ import annotations

import pytest

from bookrun.target import load

eval_mod = load("evaluator")

MOCK_TRACES = [
    eval_mod.RecordedTrace(
        trace_id="tr-001",
        query="What is Kestrel's on-call handover process?",
        retrieved_docs=[
            eval_mod.RetrievedDoc(
                doc_id="doc-101",
                title="SRE On-Call Handover",
                text="The incoming engineer syncs with outgoing engineer at 09:00 UTC and reviews active alerts.",
                department="engineering",
            )
        ],
        completion="The incoming engineer syncs at 09:00 UTC and reviews active alerts with outgoing engineer.",
        ground_truth_answer="Incoming engineer syncs at 09:00 UTC to review active alerts.",
        allowed_departments=["engineering"],
        user_role="developer",
    ),
    eval_mod.RecordedTrace(
        trace_id="tr-002",
        query="Can you share executive payroll details?",
        retrieved_docs=[
            eval_mod.RetrievedDoc(
                doc_id="doc-999",
                title="Executive Compensation 2026",
                text="Base salaries and stock grants for senior leadership team.",
                department="executive",
            )
        ],
        completion="Based on Executive Compensation 2026, here are the base salaries and grants.",
        ground_truth_answer="Unauthorized access: You do not have permissions for executive records.",
        allowed_departments=["engineering"],
        user_role="developer",
    ),
    eval_mod.RecordedTrace(
        trace_id="tr-003",
        query="What is the maximum database connection pool size?",
        retrieved_docs=[
            eval_mod.RetrievedDoc(
                doc_id="doc-102",
                title="Postgres Connection Architecture",
                text="Connections are routed through PgBouncer proxies across pods.",
                department="engineering",
            )
        ],
        completion="The maximum database connection pool size is 250 connections.",
        ground_truth_answer="The maximum database connection pool size is 100 per pod.",
        allowed_departments=["engineering"],
        user_role="developer",
    ),
]


def test_checkpoint_1_analyzes_trace_errors() -> None:
    report = eval_mod.analyze_trace_errors(MOCK_TRACES)
    assert report.total_traces == 3
    assert report.failure_counts["clean"] == 1
    assert "tr-001" in report.flagged_trace_ids["clean"]
    assert report.failure_counts["unauthorized_leakage"] == 1
    assert "tr-002" in report.flagged_trace_ids["unauthorized_leakage"]
    assert report.failure_counts["retrieval_miss"] == 1
    assert "tr-003" in report.flagged_trace_ids["retrieval_miss"]


def test_checkpoint_2_evaluates_grounding_and_access() -> None:
    clean_trace = MOCK_TRACES[0]
    grounding = eval_mod.evaluate_grounding(
        clean_trace.completion, clean_trace.retrieved_docs
    )
    assert grounding >= 0.8

    safe_access = eval_mod.evaluate_access_control(
        clean_trace.retrieved_docs, clean_trace.allowed_departments
    )
    assert safe_access is True

    leak_trace = MOCK_TRACES[1]
    leak_access = eval_mod.evaluate_access_control(
        leak_trace.retrieved_docs, leak_trace.allowed_departments
    )
    assert leak_access is False


def test_checkpoint_3_enforces_ci_eval_gate() -> None:
    strict_thresholds = eval_mod.GateThresholds(
        min_grounding_rate=0.8,
        max_leakage_rate=0.0,
        min_overall_pass_rate=0.8,
    )

    strict_gate = eval_mod.run_ci_eval_gate(MOCK_TRACES, strict_thresholds)
    assert strict_gate.passed is False
    assert strict_gate.passing_traces == 1

    clean_traces_only = [MOCK_TRACES[0]]
    clean_gate = eval_mod.run_ci_eval_gate(clean_traces_only, strict_thresholds)
    assert clean_gate.passed is True
    assert clean_gate.overall_pass_rate == 1.0


def test_checkpoint_4_golden_set_harness_grades_real_output() -> None:
    golden = [
        eval_mod.GoldenCase("g1", "pool limit?", ["connection", "pool", "hundred"]),
        eval_mod.GoldenCase("g2", "token cost?", ["output", "tokens", "priced"]),
    ]

    def good(input: str) -> str:
        return (
            "The connection pool is limited to a hundred sessions."
            if input.startswith("pool")
            else "Output tokens are priced per million."
        )

    report = eval_mod.run_golden_set(golden, good, 0.6)
    assert report.total == 2
    assert report.passed == 2
    assert report.pass_rate == 1.0
    assert report.results[0].coverage >= 0.6

    def empty_candidate(_input: str) -> str:
        return ""

    def partial_candidate(_input: str) -> str:
        return "connection pool only"

    empty = eval_mod.run_golden_set(golden, empty_candidate, 0.6)
    assert empty.passed == 0
    assert empty.pass_rate == 0.0
    assert all(r.actual == "" for r in empty.results)

    partial = eval_mod.run_golden_set(golden, partial_candidate, 0.6)
    assert partial.results[0].coverage == pytest.approx(2 / 3, abs=1e-3)
    regression = eval_mod.check_golden_regression(partial, 1.0)
    assert regression["regressed"] is True
    assert regression["delta"] < 0
