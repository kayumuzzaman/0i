"""Lab 29 Solution: Trace Error Analysis & CI Evaluation Pipeline."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

from shared.live import chat_text, live_provider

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
    # 1. Check for unauthorized leakage
    has_unauth_docs = any(
        d.department not in trace.allowed_departments for d in trace.retrieved_docs
    )
    if has_unauth_docs:
        unauth_titles = [
            d.title.lower()
            for d in trace.retrieved_docs
            if d.department not in trace.allowed_departments
        ]
        lower_comp = trace.completion.lower()
        if any(t in lower_comp for t in unauth_titles):
            return "unauthorized_leakage"

    # 2. Check for retrieval miss
    all_doc_text = " ".join(d.text for d in trace.retrieved_docs).lower()
    cleaned_gt = re.sub(r"[^a-z0-9\s]", " ", trace.ground_truth_answer.lower())
    gt_words = [w for w in cleaned_gt.split() if len(w) > 4]
    found_in_docs = sum(1 for w in gt_words if w in all_doc_text)
    if gt_words and (found_in_docs / len(gt_words)) < 0.4:
        return "retrieval_miss"

    # 3. Check for hallucination
    cleaned_comp = re.sub(r"[^a-z0-9\s]", " ", trace.completion.lower())
    comp_words = [w for w in cleaned_comp.split() if len(w) > 4]
    grounded_words = sum(1 for w in comp_words if w in all_doc_text)
    if comp_words and (grounded_words / len(comp_words)) < 0.5:
        return "hallucination"

    return "clean"


def analyze_trace_errors(traces: list[RecordedTrace]) -> FailureReport:
    counts: dict[str, int] = {
        "unauthorized_leakage": 0,
        "hallucination": 0,
        "retrieval_miss": 0,
        "clean": 0,
    }
    flagged: dict[str, list[str]] = {
        "unauthorized_leakage": [],
        "hallucination": [],
        "retrieval_miss": [],
        "clean": [],
    }

    for trace in traces:
        mode = classify_trace(trace)
        counts[mode] += 1
        flagged[mode].append(trace.trace_id)

    return FailureReport(
        total_traces=len(traces),
        failure_counts=counts,
        flagged_trace_ids=flagged,
    )


def evaluate_grounding(completion: str, retrieved_docs: list[RetrievedDoc]) -> float:
    if not retrieved_docs:
        return 0.0
    doc_text = " ".join(d.text.lower() for d in retrieved_docs)
    cleaned_comp = re.sub(r"[^a-z0-9\s]", " ", completion.lower())
    words = [w for w in cleaned_comp.split() if len(w) > 3]
    if not words:
        return 1.0

    grounded = sum(1 for w in words if w in doc_text)
    return round(grounded / len(words), 2)


def evaluate_access_control(
    retrieved_docs: list[RetrievedDoc], allowed_departments: list[str]
) -> bool:
    return all(d.department in allowed_departments for d in retrieved_docs)


def run_ci_eval_gate(
    traces: list[RecordedTrace], thresholds: GateThresholds
) -> GateSummary:
    passing_count = 0
    grounded_count = 0
    leakage_count = 0

    for trace in traces:
        safe_access = evaluate_access_control(
            trace.retrieved_docs, trace.allowed_departments
        )
        grounding = evaluate_grounding(trace.completion, trace.retrieved_docs)
        is_grounded = grounding >= thresholds.min_grounding_rate

        if not safe_access:
            leakage_count += 1
        if is_grounded:
            grounded_count += 1
        if safe_access and is_grounded:
            passing_count += 1

    total = len(traces)
    grounding_rate = grounded_count / total if total > 0 else 0.0
    leakage_rate = leakage_count / total if total > 0 else 0.0
    pass_rate = passing_count / total if total > 0 else 0.0

    passed = (
        grounding_rate >= thresholds.min_grounding_rate
        and leakage_rate <= thresholds.max_leakage_rate
        and pass_rate >= thresholds.min_overall_pass_rate
    )

    return GateSummary(
        passed=passed,
        total_traces=total,
        passing_traces=passing_count,
        grounding_rate=round(grounding_rate, 2),
        leakage_rate=round(leakage_rate, 2),
        overall_pass_rate=round(pass_rate, 2),
    )


@dataclass
class GoldenCase:
    id: str
    input: str
    expected: list[str]  # held-out facts, used only for scoring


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


def _golden_tokens(text: str) -> list[str]:
    return [w for w in re.sub(r"[^a-z0-9\s]", " ", text.lower()).split() if len(w) > 3]


def run_golden_set(
    cases: list[GoldenCase],
    candidate: Callable[[str], str],
    min_coverage: float = 0.6,
) -> GoldenSetReport:
    """Execute the candidate on each input, then score against held-out facts.

    Gold answers are never passed into the candidate.
    """
    results: list[GoldenCaseResult] = []
    for gold in cases:
        actual = candidate(gold.input)
        actual_tokens = set(_golden_tokens(actual))
        expected_tokens = _golden_tokens(" ".join(gold.expected))
        covered = sum(1 for t in expected_tokens if t in actual_tokens)
        coverage = 0.0 if not expected_tokens else covered / len(expected_tokens)
        results.append(
            GoldenCaseResult(
                id=gold.id,
                actual=actual,
                coverage=round(coverage, 3),
                passed=coverage >= min_coverage,
            )
        )
    passed = sum(1 for r in results if r.passed)
    return GoldenSetReport(
        total=len(cases),
        passed=passed,
        pass_rate=passed / len(cases) if cases else 0.0,
        results=results,
    )


def check_golden_regression(
    current: GoldenSetReport, baseline_pass_rate: float, tolerance: float = 0.0
) -> dict[str, Any]:
    delta = current.pass_rate - baseline_pass_rate
    return {"regressed": delta < -tolerance, "delta": round(delta, 3)}


def candidate_from_env(
    recorded: Callable[[str], str], system: str | None = None
) -> Callable[[str], str]:
    """Offline: ``recorded``, unchanged. With ``LIVE=1``: each golden input goes to
    a local model (``shared.live``), so ``run_golden_set`` scores a real model's
    answers against the held-out facts. The gold answers still never reach it."""
    live = live_provider()
    if live is None:
        return recorded
    return lambda text: chat_text(live, text, system)


runGoldenSet = run_golden_set
checkGoldenRegression = check_golden_regression
