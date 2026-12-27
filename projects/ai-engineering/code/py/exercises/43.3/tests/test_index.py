"""Tests for Exercise 43.3: Model Migration Evaluator."""

from bookrun.target import load

ex = load("index")


def test_approves_promotion_when_exceeding_delta() -> None:
    res = ex.evaluate_migration([0.8, 0.85], [0.9, 0.95], 0.05)
    assert res["promote"] is True
    assert res["delta"] == 0.1


def test_rejects_promotion_when_below_threshold() -> None:
    res = ex.evaluate_migration([0.8, 0.85], [0.82, 0.84], 0.05)
    assert res["promote"] is False
    assert res["delta"] < 0.05


def test_does_not_promote_on_an_empty_list_of_scores() -> None:
    assert ex.evaluate_migration([], [0.9], 0)["promote"] is False
    assert ex.evaluate_migration([0.8], [], -1)["promote"] is False
