"""Exercise 10.3's tests. The TypeScript twin is in ``code/ts/exercises/10.3/tests/``."""

from __future__ import annotations

import math

from bookrun.target import load

module = load("index")
agreement_rate = module.agreement_rate
compare = module.compare
self_consistency = module.self_consistency


def test_takes_the_majority_answer_and_counts_its_votes() -> None:
    result = self_consistency(["bug", "bug", "question"])
    assert result["answer"] == "bug"
    assert result["votes"] == 2
    assert result["samples"] == 3


def test_returns_the_empty_answer_for_no_samples() -> None:
    result = self_consistency([])
    assert result["answer"] == ""
    assert result["votes"] == 0
    assert result["samples"] == 0
    assert agreement_rate([]) == 0


def test_breaks_a_tie_in_favour_of_the_answer_that_came_first() -> None:
    result = self_consistency(["question", "bug"])
    assert result["answer"] == "question"
    assert result["votes"] == 1
    other = self_consistency(["bug", "question"])
    assert other["answer"] == "bug"


def test_reports_the_agreement_rate_as_the_share_of_the_majority_answer() -> None:
    assert math.isclose(agreement_rate(["bug", "bug", "question"]), 2 / 3, rel_tol=1e-12)
    assert agreement_rate(["bug", "bug", "bug"]) == 1
    assert math.isclose(agreement_rate(["bug", "question"]), 0.5, rel_tol=1e-12)


def test_compares_the_majority_answer_with_the_accuracy_of_one_sample() -> None:
    # The first sample is wrong, but the majority is right.
    result = compare(["question", "bug", "bug"], "bug")
    assert result["answer"] == "bug"
    assert math.isclose(result["agreement"], 2 / 3, rel_tol=1e-12)
    assert result["singleAccuracy"] == 0
    assert result["majorityAccuracy"] == 1

    # The first sample is right, and the majority is too.
    agreed = compare(["bug", "bug", "question"], "bug")
    assert agreed["singleAccuracy"] == 1
    assert agreed["majorityAccuracy"] == 1

    # The majority is wrong, and so is the first sample.
    wrong = compare(["question", "question", "bug"], "bug")
    assert wrong["singleAccuracy"] == 0
    assert wrong["majorityAccuracy"] == 0
