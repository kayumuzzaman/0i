"""Lab 41 Solution: Lore Continuous Evals, Tracing Diagnostics & Drift Monitor."""

from __future__ import annotations

import re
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
        self.metric_history: dict[str, list[float]] = {}

    # Checkpoint 1: Evals
    def compute_recall_at_k(
        self,
        retrieved_per_query: list[list[str]],
        relevant_per_query: list[list[str]],
        k: int,
    ) -> float:
        if not retrieved_per_query or len(retrieved_per_query) != len(relevant_per_query):
            return 0.0

        total_recall = 0.0
        for i in range(len(retrieved_per_query)):
            top_k = retrieved_per_query[i][:k]
            relevant = relevant_per_query[i]
            if not relevant:
                continue
            matched = [doc_id for doc_id in top_k if doc_id in relevant]
            total_recall += len(matched) / len(relevant)

        return total_recall / len(retrieved_per_query)

    def evaluate_faithfulness(
        self,
        claims: list[str],
        context: str,
    ) -> FaithfulnessReport:
        if not claims:
            return FaithfulnessReport(score=1.0, ungrounded_claims=[])

        context_clean = f" {re.sub(r'[^a-z0-9]', ' ', context.lower())} "
        numbers_in_context = re.findall(r"\b\d+\b", context)
        ungrounded: list[str] = []

        for claim in claims:
            cleaned = re.sub(r"[^a-z0-9]", " ", claim.lower())
            words = [w for w in cleaned.split() if len(w) >= 3]

            numbers_in_claim = re.findall(r"\b\d+\b", claim)
            numbers_match = all(num in numbers_in_context for num in numbers_in_claim)

            matches = [w for w in words if f" {w} " in context_clean]
            ratio = len(matches) / len(words) if words else 1.0

            if ratio < 0.7 or not numbers_match:
                ungrounded.append(claim)

        grounded_count = len(claims) - len(ungrounded)
        return FaithfulnessReport(
            score=grounded_count / len(claims),
            ungrounded_claims=ungrounded,
        )

    # Checkpoint 2: Root-Cause Diagnostics
    def diagnose_failure(self, trace: TraceRecord) -> DiagnosticResult:
        def normalize(text: str) -> str:
            return " ".join(text.lower().split())

        evidence = [e for e in map(normalize, trace.required_evidence) if e]
        if not evidence:
            raise ValueError("required_evidence must name what the answer needs")
        prompt = normalize(trace.prompt_context)

        # If the evidence did not all reach the prompt, find where it was lost.
        if not all(needed in prompt for needed in evidence):
            retrieved = [
                normalize(doc.text) for doc in trace.retrieved_docs if doc.similarity >= 0.7
            ]

            # 1. Check retrieval step
            if not all(any(needed in text for text in retrieved) for needed in evidence):
                return DiagnosticResult(
                    root_cause="RETRIEVAL_MISS",
                    explanation=(
                        "Needed evidence is in no retrieved document at or above "
                        "the similarity cutoff threshold (0.70)."
                    ),
                )

            # 2. Check context excision
            return DiagnosticResult(
                root_cause="CONTEXT_EXCISION",
                explanation="Evidence was retrieved but lost or truncated during prompt context packing.",
            )

        # 3. Check generation faithfulness
        eval_result = self.evaluate_faithfulness(trace.claims, trace.prompt_context)
        if eval_result.ungrounded_claims:
            return DiagnosticResult(
                root_cause="GENERATION_HALLUCINATION",
                explanation=(
                    "Model generated ungrounded assertions not supported by prompt context: "
                    + "; ".join(eval_result.ungrounded_claims)
                ),
            )

        return DiagnosticResult(
            root_cause="GENERATION_HALLUCINATION",
            explanation="Generated output fails quality check despite retrieved context.",
        )

    # Checkpoint 3: Metric Drift & Alerting
    def record_metric(self, name: str, value: float) -> None:
        # Keep the window only: old good values would hide a new problem.
        history = self.metric_history.get(name, [])
        self.metric_history[name] = [*history, value][-self.window_size :]

    def check_metric_drift(
        self,
        name: str,
        baseline_mean: float,
        threshold_percent: float = 0.15,
    ) -> MetricDriftReport:
        history = self.metric_history.get(name, [])
        if not history:
            return MetricDriftReport(
                has_drift=False,
                baseline=baseline_mean,
                current_mean=baseline_mean,
                delta=0.0,
                drift_percentage=0.0,
            )

        current_mean = sum(history) / len(history)
        # Higher is better, so only a fall is drift. The sign stays: a metric that
        # got better has a negative drift.
        delta = baseline_mean - current_mean
        drift_percentage = delta / baseline_mean if baseline_mean > 0 else 0.0
        has_drift = drift_percentage >= threshold_percent

        alert_message: str | None = None
        if has_drift:
            severity = "CRITICAL" if drift_percentage > 0.18 else "WARNING"
            alert_message = (
                f"[{severity}] Metric '{name}' drifted {drift_percentage * 100:.1f}% "
                f"below baseline (baseline: {baseline_mean:.2f}, current: {current_mean:.2f})"
            )

        return MetricDriftReport(
            has_drift=has_drift,
            baseline=baseline_mean,
            current_mean=current_mean,
            delta=delta,
            drift_percentage=drift_percentage,
            alert_message=alert_message,
        )
