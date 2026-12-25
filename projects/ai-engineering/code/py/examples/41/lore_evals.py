"""Chapter 41 Example: Lore Continuous Evals, Tracing & Drift Detection
Demonstrates offline eval suites, distributed trace root-cause analysis, and metric drift alerting.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any


@dataclass
class SpanRecord:
    name: str
    duration_ms: int
    attributes: dict[str, Any] = field(default_factory=dict[str, Any])


@dataclass
class RootCauseReport:
    incident_id: str
    query: str
    output: str
    root_cause: str
    details: list[str]


@dataclass
class DriftAlert:
    metric: str
    baseline_mean: float
    current_mean: float
    delta: float
    drift_percentage: float
    severity: str
    message: str


class LoreEvalEngine:
    def compute_recall_at_k(
        self,
        retrieved: list[list[str]],
        relevant: list[list[str]],
        k: int,
    ) -> float:
        if not retrieved or len(retrieved) != len(relevant):
            return 0.0

        total_recall = 0.0
        for i in range(len(retrieved)):
            top_k = retrieved[i][:k]
            rel = relevant[i]
            if not rel:
                continue
            matched = [doc_id for doc_id in top_k if doc_id in rel]
            total_recall += len(matched) / len(rel)

        return total_recall / len(retrieved)

    def evaluate_faithfulness(
        self,
        claims: list[str],
        context: str,
    ) -> tuple[float, list[str]]:
        if not claims:
            return 1.0, []

        context_lower = context.lower()
        ungrounded: list[str] = []
        numbers_in_context = re.findall(r"\b\d+\b", context)

        for claim in claims:
            cleaned = re.sub(r"[^a-z0-9 ]", "", claim.lower())
            words = [w for w in cleaned.split() if len(w) >= 3]

            numbers_in_claim = re.findall(r"\b\d+\b", claim)
            numbers_match = all(num in numbers_in_context for num in numbers_in_claim)

            matches = [w for w in words if w in context_lower]
            ratio = len(matches) / len(words) if words else 1.0
            if ratio < 0.7 or not numbers_match:
                ungrounded.append(claim)

        score = (len(claims) - len(ungrounded)) / len(claims)
        return score, ungrounded

    def diagnose_bad_answer(
        self,
        incident_id: str,
        query: str,
        output: str,
        claims: list[str],
        retrieved_docs: list[dict[str, Any]],
        prompt_context: str,
        required_evidence: list[str],
    ) -> RootCauseReport:
        details: list[str] = []

        def normalize(text: str) -> str:
            return " ".join(text.lower().split())

        evidence = [e for e in map(normalize, required_evidence) if e]
        if not evidence:
            raise ValueError("required_evidence must name what the answer needs")
        prompt = normalize(prompt_context)
        delivered = all(needed in prompt for needed in evidence)
        relevant = [doc for doc in retrieved_docs if doc["similarity"] >= 0.7]
        retrieved = all(
            any(needed in normalize(doc["text"]) for doc in relevant) for needed in evidence
        )

        if not delivered and not retrieved:
            details.append("Retrieval step did not return the evidence the answer needs.")
            return RootCauseReport(incident_id, query, output, "RETRIEVAL_MISS", details)

        if relevant:
            top_doc = relevant[0]
            details.append(
                f"Retrieval Span: Retrieved doc '{top_doc['id']}' with similarity {top_doc['similarity']:.2f}."
            )
        else:
            details.append("Retrieval Span: No retrieved document; the prompt got the evidence elsewhere.")

        if not delivered:
            details.append("Retrieved evidence was dropped or excised during prompt assembly.")
            return RootCauseReport(incident_id, query, output, "CONTEXT_EXCISION", details)

        quoted = "', '".join(required_evidence)
        details.append(f"Context Span: Prompt context included the evidence '{quoted}'.")
        _, ungrounded = self.evaluate_faithfulness(claims, prompt_context)
        if ungrounded:
            details.append("Root Cause Classification: GENERATION_HALLUCINATION (groundedness mismatch)")
            return RootCauseReport(incident_id, query, output, "GENERATION_HALLUCINATION", details)

        details.append("Root Cause Classification: UNKNOWN")
        return RootCauseReport(incident_id, query, output, "UNKNOWN", details)

    def check_drift(
        self,
        metric: str,
        baseline_mean: float,
        values: list[float],
        threshold_percent: float = 0.15,
        window_size: int = 50,
    ) -> DriftAlert | None:
        """For a metric where higher is better. Only the last ``window_size`` values count,
        or old good values would hide a new problem. The drop keeps its sign: a metric
        that got better has a negative drift and fires no alert.
        """
        if not values:
            return None

        window = values[-window_size:]
        current_mean = sum(window) / len(window)
        delta = baseline_mean - current_mean
        drift_percentage = delta / baseline_mean if baseline_mean > 0 else 0.0

        if drift_percentage >= threshold_percent:
            severity = "SEVERITY_HIGH" if drift_percentage > 0.18 else "SEVERITY_MEDIUM"
            message = (
                f"{severity} - Metric {metric} drifted {drift_percentage * 100:.2f}% "
                f"below baseline (threshold: {threshold_percent * 100:.2f}%)"
            )
            return DriftAlert(
                metric=metric,
                baseline_mean=baseline_mean,
                current_mean=current_mean,
                delta=delta,
                drift_percentage=drift_percentage,
                severity=severity,
                message=message,
            )
        return None


def run_demo() -> str:
    engine = LoreEvalEngine()
    lines: list[str] = []
    lines.append("=== Lore Chapter 41: Continuous Evals, Tracing & Drift Detection ===")

    # 1. Continuous Offline Eval Suite
    retrieved_queries = [["doc_runbook_auth", "doc_runbook_tokens", "doc_runbook_vault"]]
    relevant_queries = [["doc_runbook_auth", "doc_runbook_tokens", "doc_runbook_vault"]]
    recall = engine.compute_recall_at_k(retrieved_queries, relevant_queries, 3)
    faith_score, ungrounded = engine.evaluate_faithfulness(
        ["The authentication gateway requires OAuth2 bearer tokens."],
        "The authentication gateway requires OAuth2 bearer tokens stored in the secure vault.",
    )

    lines.append("[1] Continuous Offline Eval Suite:")
    lines.append(f"    Recall@3: {recall:.2f} (3 of 3 relevant documents retrieved)")
    lines.append(f"    Faithfulness Score: {faith_score:.2f} ({len(ungrounded)} ungrounded claims detected)")
    lines.append("")

    # 2. Distributed Trace Span Waterfall
    spans: list[SpanRecord] = [
        SpanRecord(name="query_expansion", duration_ms=12),
        SpanRecord(name="hybrid_retrieval", duration_ms=34, attributes={"docs": 3}),
        SpanRecord(name="rerank_and_filter", duration_ms=18, attributes={"docs": 2}),
        SpanRecord(
            name="llm_generation",
            duration_ms=145,
            attributes={"prompt_tokens": 310, "completion_tokens": 82},
        ),
    ]

    lines.append("[2] Distributed Trace Span Waterfall:")
    lines.append(f"    - Span: {spans[0].name} (Duration: {spans[0].duration_ms}ms)")
    lines.append(f"    - Span: {spans[1].name} (Duration: {spans[1].duration_ms}ms, docs: 3)")
    lines.append(f"    - Span: {spans[2].name} (Duration: {spans[2].duration_ms}ms, docs: 2)")
    lines.append(
        f"    - Span: {spans[3].name} (Duration: {spans[3].duration_ms}ms, "
        f"prompt_tokens: 310, completion_tokens: 82)"
    )
    lines.append("")

    # 3. Root-Causing Bad Answer
    bad_query = "What is the maximum allowed batch size for the ingestion queue?"
    bad_output = "The batch size is 500 records."
    claims = ["The batch size is 500 records."]
    retrieved_docs = [
        {
            "id": "doc_ingestion_v2",
            "similarity": 0.91,
            "text": "The ingestion queue batch size is capped at 200 records per worker thread.",
        }
    ]
    prompt_context = "The ingestion queue batch size is capped at 200 records per worker thread."
    diagnosis = engine.diagnose_bad_answer(
        "INC-402",
        bad_query,
        bad_output,
        claims,
        retrieved_docs,
        prompt_context,
        ["capped at 200 records"],
    )

    lines.append("[3] Root-Causing Bad Answer (Audit Incident INC-402):")
    lines.append(f"    Query: '{diagnosis.query}'")
    lines.append(f"    Output: '{diagnosis.output}' (WRONG - actual runbook says 200)")
    lines.append("    Diagnostic Analysis:")
    lines.append(f"    - {diagnosis.details[0]}")
    lines.append(f"    - {diagnosis.details[1]}")
    lines.append(f"    - {diagnosis.details[2]}")
    lines.append("")

    # 4. Metric Drift Detection & Alerting
    # 200 good queries, then 50 bad ones: the mean of all 250 would hide the drop.
    recall_scores = [0.92] * 200 + [0.74] * 50
    alert = engine.check_drift("retrieval_recall_at_3", 0.92, recall_scores, 0.15)

    lines.append("[4] Metric Drift Detection & Alerting:")
    lines.append("    Metric: retrieval_recall_at_3")
    lines.append("    Baseline Mean: 0.92")
    lines.append("    Current Window Mean (last 50 queries): 0.74")
    lines.append("    Degradation Delta: 0.18 (19.57% drift)")
    if alert:
        lines.append(f"    Alert Fired: {alert.message}")
    lines.append("")
    lines.append("Status: Evals, root-cause trace diagnostics, and drift alerts completed.")

    return "\n".join(lines)


if __name__ == "__main__":
    print(run_demo())
