"""Exercise 17.2: scores and rewrites come from recorded items, not keyword rules."""

from __future__ import annotations

import pytest

from bookrun.target import load

target = load("index")


def test_grades_from_recorded_rubric_item() -> None:
    provider = target.create_recorded_rubric_provider()
    evaluation = target.evaluate_postmortem(target.FLAWED_DRAFT, 16, provider)
    recorded = target.RECORDED_EVALUATIONS[target.FLAWED_DRAFT]
    expected_total = sum(recorded["scores"].values())
    assert f"evaluate:{target.FLAWED_DRAFT}" in provider.calls
    assert evaluation["scores"] == recorded["scores"]
    assert evaluation["totalScore"] == expected_total
    assert evaluation["passed"] is False
    assert evaluation["feedback"] == recorded["feedback"]
    assert len(evaluation["feedback"]) >= 2


def test_converges_through_recorded_rewrites() -> None:
    provider = target.create_recorded_rubric_provider()
    run = target.run_optimization_loop(target.FLAWED_DRAFT, 16, 4, provider)
    assert run["converged"] is True
    assert run["iterations"] == 3
    assert f"refine:{target.FLAWED_DRAFT}" in provider.calls
    assert f"refine:{target.REFINED_DRAFT_1}" in provider.calls
    assert run["finalDraft"] == target.REFINED_DRAFT_2

    first = run["history"][0]["totalScore"]
    last = run["history"][-1]["totalScore"]
    assert last > first
    assert last >= 16
    assert "Timeline" in run["finalDraft"]
    assert "Root Cause" in run["finalDraft"]
    assert "Action Items" in run["finalDraft"]
    assert "human error" not in run["finalDraft"]


def test_halts_when_max_iterations_exhausted() -> None:
    run = target.run_optimization_loop(target.NEUTRAL_DRAFT, 21, 2)
    assert run["converged"] is False
    assert run["iterations"] == 2
    assert len(run["history"]) == 2
    assert run["finalDraft"] == target.NEUTRAL_REF_1


def test_keeps_the_best_draft_at_the_cap_not_the_last_one() -> None:
    def at(score: int) -> dict[str, object]:
        names = ("accuracy", "completeness", "clarity", "actionability")
        return {
            "scores": dict.fromkeys(names, score),
            "feedback": ["Clarity: try again."],
        }

    provider = target.create_recorded_rubric_provider(
        {"first": at(2), "better": at(3), "worse": at(1)},
        {"first": "better", "better": "worse"},
    )
    run = target.run_optimization_loop("first", 16, 3, provider)
    assert run["converged"] is False
    assert [h["draft"] for h in run["history"]] == ["first", "better", "worse"]
    assert run["finalDraft"] == "better"


def test_passes_immediately_for_recorded_quality_draft() -> None:
    recorded = target.RECORDED_EVALUATIONS[target.QUALITY_DRAFT]
    run = target.run_optimization_loop(target.QUALITY_DRAFT, 16, 3)
    assert run["converged"] is True
    assert run["iterations"] == 1
    assert run["history"][0]["totalScore"] == sum(recorded["scores"].values())


def test_mutation_changed_recorded_score_changes_pass_decision() -> None:
    original = dict(target.RECORDED_EVALUATIONS[target.FLAWED_DRAFT])
    perfect = {
        **original,
        "scores": {"accuracy": 5, "completeness": 5, "clarity": 5, "actionability": 5},
    }
    provider = target.create_recorded_rubric_provider({target.FLAWED_DRAFT: perfect})
    evaluation = target.evaluate_postmortem(target.FLAWED_DRAFT, 16, provider)
    assert evaluation["passed"] is True
    assert evaluation["totalScore"] == 20


def test_fails_closed_for_unrecorded_draft() -> None:
    with pytest.raises(ValueError, match="No recorded evaluation"):
        target.evaluate_postmortem("never recorded", 16)
