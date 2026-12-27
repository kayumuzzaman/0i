"""Tests for Exercise 29.2: calibrate a judge against your own labels."""

from __future__ import annotations

import pytest

from bookrun.target import load

ex_mod = load("index")

# The v2 judge on the twelve test cases of Chapter 29's example.
TEST_ROWS = [
    ("pass", "pass"), ("fail", "fail"), ("pass", "fail"), ("pass", "pass"),
    ("fail", "fail"), ("pass", "pass"), ("fail", "fail"), ("pass", "pass"),
    ("fail", "fail"), ("pass", "pass"), ("fail", "fail"), ("pass", "pass"),
]


def cells(m: object) -> tuple[int, int, int, int, int]:
    return (m.tp, m.fn, m.tn, m.fp, m.unparsed)  # type: ignore[attr-defined]


def test_counts_the_confusion_matrix() -> None:
    assert cells(ex_mod.confusion_matrix(TEST_ROWS)) == (6, 1, 5, 0, 0)


def test_keeps_unparsed_replies_out_of_the_four_cells() -> None:
    m = ex_mod.confusion_matrix([("pass", None), ("fail", None), ("fail", "pass")])
    assert cells(m) == (0, 0, 0, 1, 2)


def test_computes_agreement_tpr_tnr_and_kappa() -> None:
    r = ex_mod.rates(ex_mod.confusion_matrix(TEST_ROWS))
    assert r.agreement == pytest.approx(11 / 12)
    assert r.tpr == pytest.approx(6 / 7)
    assert r.tnr == 1
    assert r.kappa == pytest.approx(0.8333, abs=1e-4)


def test_always_pass_judge_has_zero_kappa() -> None:
    rows = [("pass", "pass")] * 9 + [("fail", "pass")]
    r = ex_mod.rates(ex_mod.confusion_matrix(rows))
    assert r.agreement == pytest.approx(0.9)
    assert r.kappa == pytest.approx(0.0, abs=1e-12)
    assert r.tnr == 0


def test_refuses_to_score_nothing() -> None:
    with pytest.raises(ValueError):
        ex_mod.rates(ex_mod.Confusion(unparsed=3))


def test_corrects_and_clamps() -> None:
    assert ex_mod.corrected_pass_rate(0.64, 6 / 7, 1.0) == pytest.approx(0.7467, abs=1e-4)
    assert ex_mod.corrected_pass_rate(0.62, 0.9, 0.8) == pytest.approx(0.6)
    assert ex_mod.corrected_pass_rate(0.1, 0.9, 0.8) == 0
    assert ex_mod.corrected_pass_rate(0.99, 0.9, 0.95) == 1


def test_refuses_a_judge_no_better_than_chance() -> None:
    with pytest.raises(ValueError):
        ex_mod.corrected_pass_rate(0.5, 0.5, 0.5)
    with pytest.raises(ValueError):
        ex_mod.corrected_pass_rate(0.5, 0.3, 0.4)
