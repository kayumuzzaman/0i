"""Lab 41 Starter: Lore Continuous Evals, Tracing Diagnostics & Drift Monitor.
Complete the TODO sections to pass all checkpoints.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class FaithfulnessReport:
    score: float
    ungrounded_claims: list[str]


@dataclass
class RetrievedDoc:
    id: str
    similarity: float
    text: str


@dataclass
class TraceRecord:
    query: str
    response: str
    claims: list[str]
    # The passages a correct answer needs, quoted from the source.
    required_evidence: list[str]
    prompt_context: str
    retrieved_docs: list[RetrievedDoc]


@dataclass
class DiagnosticResult:
    root_cause: str
    explanation: str


@dataclass
class MetricDriftReport:
    has_drift: bool = False
    baseline: float = 0.0
    current_mean: float = 0.0
    delta: float = 0.0
    drift_percentage: float = 0.0
    alert_message: str | None = None


class LoreEvalMonitor:
    def __init__(self, window_size: int = 50) -> None:
        # How many of the latest values of a metric count for drift.
        self.window_size = window_size

    # Checkpoint 1: Evals
    def compute_recall_at_k(
        self,
        _retrieved_per_query: list[list[str]],
        _relevant_per_query: list[list[str]],
        _k: int,
    ) -> float:
        # TODO: Calculate average Recall@k across queries
        return 0.0

    def evaluate_faithfulness(
        self,
        _claims: list[str],
        _context: str,
    ) -> FaithfulnessReport:
        # TODO: Compute proportion of grounded claims and identify ungrounded statements
        return FaithfulnessReport(score=0.0, ungrounded_claims=[])

    # Checkpoint 2: Root-Cause Diagnostics
    def diagnose_failure(self, _trace: TraceRecord) -> DiagnosticResult:
        # TODO: Diagnose failure into RETRIEVAL_MISS, CONTEXT_EXCISION, or GENERATION_HALLUCINATION,
        # by whether the required evidence was retrieved and reached the prompt
        return DiagnosticResult(root_cause="RETRIEVAL_MISS", explanation="Not implemented")

    # Checkpoint 3: Metric Drift & Alerting
    def record_metric(self, _name: str, _value: float) -> None:
        # TODO: Record observation in metric history, and keep only the last window_size values
        pass

    def check_metric_drift(
        self,
        _name: str,
        _baseline_mean: float,
        _threshold_percent: float = 0.15,
    ) -> MetricDriftReport:
        # TODO: Calculate the mean of the window, the drop below the baseline (with its sign:
        # an improvement is no drift), and an alert if the drop reaches the threshold
        return MetricDriftReport()
