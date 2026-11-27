"""Lab 29 Starter: Trace Error Analysis & CI Evaluation Pipeline."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

FailureMode = Literal["unauthorized_leakage", "hallucination", "retrieval_miss", "clean"]


@dataclass
class RetrievedDoc:
    doc_id: str
    title: str
    text: str
    department: str


@dataclass
class RecordedTrace:
    trace_id: str
    query: str
    retrieved_docs: list[RetrievedDoc]
    completion: str
    ground_truth_answer: str
    allowed_departments: list[str]
    user_role: str


@dataclass
class FailureReport:
    total_traces: int
    failure_counts: dict[str, int]
    flagged_trace_ids: dict[str, list[str]]


@dataclass
class GateThresholds:
    min_grounding_rate: float
    max_leakage_rate: float
    min_overall_pass_rate: float


@dataclass
class GateSummary:
    passed: bool
    total_traces: int
    passing_traces: int
    grounding_rate: float
    leakage_rate: float
    overall_pass_rate: float


def classify_trace(trace: RecordedTrace) -> FailureMode:
    # TODO: Implement classification of trace failure modes
    return "clean"


def analyze_trace_errors(traces: list[RecordedTrace]) -> FailureReport:
    # TODO: Analyze trace errors
    return FailureReport(
        total_traces=len(traces),
        failure_counts={
            "unauthorized_leakage": 0,
            "hallucination": 0,
            "retrieval_miss": 0,
            "clean": len(traces),
        },
        flagged_trace_ids={
            "unauthorized_leakage": [],
            "hallucination": [],
            "retrieval_miss": [],
            "clean": [t.trace_id for t in traces],
        },
    )


def evaluate_grounding(completion: str, retrieved_docs: list[RetrievedDoc]) -> float:
    # TODO: Evaluate fraction of completion grounded in docs
    return 0.0


def evaluate_access_control(
    retrieved_docs: list[RetrievedDoc], allowed_departments: list[str]
) -> bool:
    # TODO: Verify access control
    return True


def run_ci_eval_gate(
    traces: list[RecordedTrace], thresholds: GateThresholds
) -> GateSummary:
    # TODO: Run gate summary
    return GateSummary(
        passed=False,
        total_traces=len(traces),
        passing_traces=0,
        grounding_rate=0.0,
        leakage_rate=0.0,
        overall_pass_rate=0.0,
    )


# TODO: implement a golden-set harness that runs the candidate and scores held-out facts.
@dataclass
class GoldenCase:
    id: str
    input: str
    expected: list[str]


@dataclass
class GoldenCaseResult:
    id: str
    actual: str
    coverage: float
    passed: bool


@dataclass
class GoldenSetReport:
    total: int
    passed: int
    pass_rate: float
    results: list[GoldenCaseResult]


def run_golden_set(
    _cases: list[GoldenCase],
    _candidate: Callable[[str], str],
    _min_coverage: float = 0.6,
) -> GoldenSetReport:
    return GoldenSetReport(total=0, passed=0, pass_rate=0.0, results=[])


def check_golden_regression(
    _current: GoldenSetReport, _baseline_pass_rate: float, _tolerance: float = 0.0
) -> dict[str, Any]:
    return {"regressed": False, "delta": 0.0}


runGoldenSet = run_golden_set
checkGoldenRegression = check_golden_regression
