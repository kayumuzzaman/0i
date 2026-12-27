"""Tests for Exercise 36.2: choose a review threshold you can defend."""

from __future__ import annotations

import math

from bookrun.target import load

ex = load("index")


def drafts() -> list[tuple[float, bool]]:
    # 100 drafts: scores 0.00 to 0.99; every draft from 0.60 up is right,
    # below 0.60 every second draft is wrong.
    return [(i / 100, i >= 60 or i % 2 == 0) for i in range(100)]


def test_wilson_lower_bound() -> None:
    assert math.isclose(ex.wilson_lower(60, 63), 0.8691, abs_tol=1e-4)
    assert math.isclose(ex.wilson_lower(40, 40), 0.9124, abs_tol=1e-4)
    assert ex.wilson_lower(0, 0) == 0.0


def test_the_raw_share_is_not_enough() -> None:
    d = drafts()
    choice = ex.choose_threshold(d, target=0.90, min_sent=20)
    assert choice is not None
    assert (choice.threshold, choice.sent, choice.correct) == (0.6, 40, 40)
    assert math.isclose(choice.lower_bound, 0.9124, abs_tol=1e-4)
    assert math.isclose(choice.review_share, 0.6)
    # At 0.56 the raw share sent correct is 42/44 = 0.955, above the target,
    # but its lower bound is not, so it is not chosen.
    sent = [ok for score, ok in d if score >= 0.56]
    assert sum(sent) / len(sent) > 0.90
    assert ex.wilson_lower(sum(sent), len(sent)) < 0.90


def test_too_few_sent_drafts_means_no_threshold() -> None:
    assert ex.choose_threshold(drafts(), target=0.99, min_sent=20) is None
    small = [(0.9, True)] * 5
    assert ex.choose_threshold(small, target=0.5, min_sent=10) is None
