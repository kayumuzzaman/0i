"""Tests for Lab 36: product handover, feedback eval sets and A/B testing."""

from __future__ import annotations

import math

import pytest

from bookrun.target import load

lab = load("ai_product_handoff")


def test_checkpoint_1_roi_design_doc_and_handover() -> None:
    pipeline = lab.ProductHandoffPipeline()
    roi = pipeline.calculate_roi(10_000, 8, 30, 1200, 400)
    assert math.isclose(roi.monthly_human_cost, 40_000)
    assert roi.monthly_savings > 0
    assert roi.payback_months > 0

    # A feature that costs more than the work it replaces never pays back.
    loss = pipeline.calculate_roi(1000, 0.01, 10, 1200, 350)
    assert math.isclose(loss.monthly_savings, 1.67 - 256.5, abs_tol=0.005)
    assert loss.payback_months == math.inf

    doc = lab.DesignDoc(
        feature_name="Support copilot",
        target_eval_score=0.9,
        non_ai_baseline_score=0.7,
        token_cost_per_query=0.002,
        p95_latency_ms=1200,
        harms_identified=["wrong refund advice"],
        human_fallback_plan="handover on low confidence",
        rollout_strategy="CANARY",
    )
    assert pipeline.validate_design_doc(doc).is_valid is True
    doc.feature_name = ""
    assert pipeline.validate_design_doc(doc).is_valid is False

    handoff = pipeline.evaluate_handoff("s1", "u1", "I want a human", 0.9, "draft")
    assert handoff.needs_handoff is True
    assert handoff.envelope is not None and handoff.envelope.reason == "EXPLICIT_USER_REQUEST"
    assert pipeline.evaluate_handoff("s2", "u2", "Where is my order?", 0.9, "draft").needs_handoff is False
    low = pipeline.evaluate_handoff("s3", "u3", "Where is my order?", 0.4, "draft")
    assert low.envelope is not None and low.envelope.reason == "LOW_CONFIDENCE"


def test_checkpoint_2_feedback_becomes_labelled_eval_set_with_holdout() -> None:
    store = lab.FeedbackStore()
    for i in range(30):
        good = i % 2 == 0
        store.record(
            lab.FeedbackEvent(
                event_id=f"e{i}",
                user_id=f"user-{i}",
                session_id=f"s{i}",
                variant="A" if good else "B",
                rating=5 if good else 2,
                resolved=good,
                escalated=not good,
                ticket=f"Where is order {i}?",
                comment="That answered my question" if good else "The answer was wrong",
                timestamp_ms=1000 + i,
            )
        )
    eval_set = store.build_eval_set(0.5)
    assert len(eval_set.held_out_user_ids) > 0
    assert len(eval_set.train) + len(eval_set.held_out) == 30
    assert all(c.user_id not in eval_set.held_out_user_ids for c in eval_set.train)
    assert all(c.user_id in eval_set.held_out_user_ids for c in eval_set.held_out)

    all_cases = [*eval_set.train, *eval_set.held_out]
    labelled = next((c for c in all_cases if c.source_event_id == "e0"), None)
    assert labelled is not None
    assert labelled.expected_resolved is True
    # The eval replays the question that the user asked. The comment came after the answer.
    assert labelled.input == "Where is order 0?"
    bad = next((c for c in all_cases if c.source_event_id == "e1"), None)
    assert bad is not None and bad.expected_resolved is False


def test_checkpoint_3_ab_harness_z_test() -> None:
    harness = lab.ABHarness()
    assert harness.assign("u1") == harness.assign("u1")
    for i in range(100):
        harness.record_exposure("A")
        harness.record_exposure("B")
        if i < 20:
            harness.record_success("A")
        if i < 50:
            harness.record_success("B")
    result = harness.analyze(30)
    assert math.isclose(result.stats[0].rate, 0.2)
    assert math.isclose(result.stats[1].rate, 0.5)
    assert result.z_score > 1.96
    assert result.p_value < 0.05
    assert result.significant is True
    assert result.winner == "B"

    # 20 of 100 against 32 of 100 has a p-value of about 0.053: the level asked for decides.
    close = lab.ABHarness()
    for i in range(100):
        close.record_exposure("A")
        close.record_exposure("B")
        if i < 20:
            close.record_success("A")
        if i < 32:
            close.record_success("B")
    assert close.analyze(30, alpha=0.1).winner == "B"
    assert close.analyze(30, alpha=0.05).winner is None
    assert harness.analyze(30, alpha=0.000001).winner is None


def test_mutation_ties_and_small_samples_never_declare_a_winner() -> None:
    tied = lab.ABHarness()
    for _ in range(50):
        tied.record_exposure("A")
        tied.record_exposure("B")
        tied.record_success("A")
        tied.record_success("B")
    tied_result = tied.analyze(30)
    assert tied_result.z_score == 0
    assert tied_result.significant is False
    assert tied_result.winner is None

    small = lab.ABHarness()
    small.record_exposure("A")
    small.record_exposure("B")
    small.record_success("B")
    assert small.analyze(30).winner is None

    store = lab.FeedbackStore()
    with pytest.raises(ValueError, match="rating"):
        store.record(
            lab.FeedbackEvent(
                event_id="bad",
                user_id="u",
                session_id="s",
                variant="A",
                rating=9,
                resolved=True,
                escalated=False,
                ticket="Where is my order?",
                comment="x",
                timestamp_ms=0,
            )
        )

def test_checkpoint_3_needs_a_request_for_a_person_not_a_bare_word() -> None:
    pipeline = lab.ProductHandoffPipeline()

    def asks(message: str) -> bool:
        return bool(pipeline.evaluate_handoff("s", "u", message, 0.9, "draft").needs_handoff)

    for message in ["Can I talk to a person?", "I want to speak to an agent", "Please transfer me to a representative", "I need a real human", "agent, please", "Let me talk to someone"]:
        assert asks(message), message
    for message in ["The agent crashed again", "Our user agent string is wrong", "Is this agentic workflow safe?", "The operator pattern restarts the pod", "How many people attend in person?", "Do I need an operator for Kafka?", "Humanize the error message"]:
        assert not asks(message), message
