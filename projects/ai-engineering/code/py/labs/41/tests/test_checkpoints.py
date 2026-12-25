"""Tests for Lab 41: Lore Continuous Evals, Tracing Diagnostics & Drift Monitor."""

import pytest

from bookrun.target import load

lab = load("lore_eval_monitor")


def test_checkpoint_1_computes_recall_and_faithfulness() -> None:
    monitor = lab.LoreEvalMonitor()

    # 1. Recall@k
    retrieved = [
        ["doc_auth", "doc_rbac", "doc_oauth"],
        ["doc_sql", "doc_mongo", "doc_redis"],
    ]
    relevant = [
        ["doc_auth", "doc_saml"],
        ["doc_redis", "doc_cache"],
    ]
    recall_at_3 = monitor.compute_recall_at_k(retrieved, relevant, 3)
    assert pytest.approx(recall_at_3, 0.01) == 0.5

    # 2. Faithfulness
    context = (
        "Lore encrypts all database backups using AES-256-GCM. "
        "Backups are stored in eu-west-1."
    )
    faithful_claims = ["Lore encrypts database backups with AES-256-GCM."]
    report1 = monitor.evaluate_faithfulness(faithful_claims, context)
    assert report1.score == 1.0
    assert len(report1.ungrounded_claims) == 0

    hallucinated_claims = [
        "Lore encrypts database backups with AES-256-GCM.",
        "Backups are stored unencrypted in us-east-2.",
    ]
    report2 = monitor.evaluate_faithfulness(hallucinated_claims, context)
    assert report2.score == 0.5
    assert len(report2.ungrounded_claims) == 1
    assert "us-east-2" in report2.ungrounded_claims[0]


def test_checkpoint_2_diagnoses_bad_answers() -> None:
    monitor = lab.LoreEvalMonitor()

    # 1. Retrieval Miss
    res_miss = monitor.diagnose_failure(
        lab.TraceRecord(
            query="How to rotate Redis credentials?",
            response="Unknown service.",
            required_evidence=["rotate redis"],
            claims=["Unknown service."],
            prompt_context="Empty context.",
            retrieved_docs=[
                lab.RetrievedDoc(
                    id="doc_kafka",
                    similarity=0.42,
                    text="Kafka broker configuration",
                )
            ],
        )
    )
    assert res_miss.root_cause == "RETRIEVAL_MISS"
    assert "cutoff threshold" in res_miss.explanation

    # 2. Context Excision
    res_excision = monitor.diagnose_failure(
        lab.TraceRecord(
            query="How to rotate Redis credentials?",
            response="Restart the node.",
            required_evidence=["vault secret write redis/creds"],
            claims=["Restart the node."],
            prompt_context="Kafka broker configuration and cluster topology.",
            retrieved_docs=[
                lab.RetrievedDoc(
                    id="doc_redis_auth",
                    similarity=0.94,
                    text="Rotate Redis passwords using vault secret write redis/creds.",
                )
            ],
        )
    )
    assert res_excision.root_cause == "CONTEXT_EXCISION"
    assert "truncated during prompt context" in res_excision.explanation

    # 3. Generation Hallucination
    res_hallucination = monitor.diagnose_failure(
        lab.TraceRecord(
            query="What port does Redis run on?",
            response="Redis runs on port 9092 without TLS.",
            required_evidence=["port 6379"],
            claims=["Redis runs on port 9092 without TLS."],
            prompt_context="Redis cluster runs on port 6379 with TLS encryption enabled.",
            retrieved_docs=[
                lab.RetrievedDoc(
                    id="doc_redis_spec",
                    similarity=0.96,
                    text="Redis cluster runs on port 6379 with TLS encryption enabled.",
                )
            ],
        )
    )
    assert res_hallucination.root_cause == "GENERATION_HALLUCINATION"
    assert "ungrounded assertions" in res_hallucination.explanation


def test_checkpoint_3_detects_metric_drift() -> None:
    monitor = lab.LoreEvalMonitor()

    # Record stable metrics (no drift)
    for _ in range(20):
        monitor.record_metric("faithfulness_p95", 0.94)
    stable = monitor.check_metric_drift("faithfulness_p95", 0.95, 0.15)
    assert stable.has_drift is False
    assert stable.alert_message is None

    # Simulate metric drop
    monitor_drift = lab.LoreEvalMonitor()
    for _ in range(20):
        monitor_drift.record_metric("faithfulness_p95", 0.72)
    drifted = monitor_drift.check_metric_drift("faithfulness_p95", 0.95, 0.15)
    assert drifted.has_drift is True
    assert drifted.drift_percentage > 0.2
    assert "[CRITICAL]" in (drifted.alert_message or "")
    assert "drifted 24.2% below baseline" in (drifted.alert_message or "")


def test_checkpoint_3_does_not_report_an_improvement_as_drift() -> None:
    monitor = lab.LoreEvalMonitor()
    for _ in range(30):
        monitor.record_metric("recall", 0.95)
    report = monitor.check_metric_drift("recall", 0.8)
    assert report.current_mean == pytest.approx(0.95)
    assert report.has_drift is False
    assert report.alert_message is None


def test_checkpoint_3_a_long_good_history_does_not_hide_a_new_problem() -> None:
    monitor = lab.LoreEvalMonitor()
    for _ in range(1000):
        monitor.record_metric("recall", 0.92)
    for _ in range(50):
        monitor.record_metric("recall", 0.1)
    report = monitor.check_metric_drift("recall", 0.92)
    assert report.has_drift is True
    assert report.current_mean == pytest.approx(0.1)

    small = lab.LoreEvalMonitor(3)
    for value in (0.1, 0.9, 0.9, 0.9):
        small.record_metric("recall", value)
    assert small.check_metric_drift("recall", 0.9).current_mean == pytest.approx(0.9)


def test_checkpoint_2_asks_whether_the_evidence_reached_the_prompt() -> None:
    monitor = lab.LoreEvalMonitor()
    head = "Runbook 7: rotating Redis credentials. "
    step = "Never restart the node during rotation."

    def diagnose(prompt_context: str, docs: list[tuple[float, str]]) -> str:
        trace = lab.TraceRecord(
            query="Can I restart during rotation?",
            response="Yes.",
            claims=["Yes, restart the node."],
            required_evidence=[step],
            prompt_context=prompt_context,
            retrieved_docs=[
                lab.RetrievedDoc(id=f"d{i}", similarity=sim, text=text)
                for i, (sim, text) in enumerate(docs)
            ],
        )
        return str(monitor.diagnose_failure(trace).root_cause)

    # Cut right before the key instruction: the first 30 characters survive.
    assert diagnose(head, [(0.95, head + step)]) == "CONTEXT_EXCISION"
    # The top document was dropped, but another one delivered the evidence.
    assert diagnose(step, [(0.95, head), (0.9, step)]) == "GENERATION_HALLUCINATION"
    # A high score on the wrong document is still a retrieval miss.
    assert diagnose(head, [(0.95, head)]) == "RETRIEVAL_MISS"
