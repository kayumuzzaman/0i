"""The shared measurement layer's own tests.

Every expected value here can be checked on paper: the fixture is ten labelled
tickets and the counts are written out in the test names and comments.
``code/ts/shared/metrics/`` holds the TypeScript twin of this suite, and the two
assert the same numbers, so a reader who moves between the TypeScript and the
Python side of the book sees one F1 score, not two.

The parity fixture lives at ``code/ts/shared/parity.json``: one copy of the
expected numbers, read by both tracks.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from shared.metrics import (
    accuracy,
    confusionMatrix,
    countsFor,
    f1,
    precision,
    recall,
    thresholdSweep,
)

PARITY = Path(__file__).resolve().parents[2] / "ts" / "shared" / "parity.json"

# Ten labelled tickets.
#
# actual bug      -> predicted bug: 4   (TP for bug)
# actual bug      -> predicted question: 2   (FN for bug)
# actual question -> predicted bug: 1   (FP for bug)
# actual question -> predicted question: 3   (TN for bug)
TEN: list[dict[str, str]] = [
    {"predicted": "bug", "actual": "bug"},
    {"predicted": "bug", "actual": "bug"},
    {"predicted": "bug", "actual": "bug"},
    {"predicted": "bug", "actual": "bug"},
    {"predicted": "question", "actual": "bug"},
    {"predicted": "question", "actual": "bug"},
    {"predicted": "bug", "actual": "question"},
    {"predicted": "question", "actual": "question"},
    {"predicted": "question", "actual": "question"},
    {"predicted": "question", "actual": "question"},
]


def parity() -> dict[str, Any]:
    return json.loads(PARITY.read_text(encoding="utf-8"))


def test_counts_a_two_class_problem_the_way_the_table_says() -> None:
    assert countsFor(TEN, "bug") == {"tp": 4, "fp": 1, "fn": 2, "tn": 3}
    assert countsFor(TEN, "question") == {"tp": 3, "fp": 2, "fn": 1, "tn": 4}


def test_scores_the_ten_ticket_fixture_the_way_a_reader_can_work_out_on_paper() -> None:
    # accuracy = (4 + 3) / 10 = 0.7
    assert accuracy(TEN) == pytest.approx(0.7, abs=1e-12)
    # precision(bug) = TP / (TP + FP) = 4 / 5 = 0.8
    assert precision(TEN, "bug") == pytest.approx(0.8, abs=1e-12)
    # recall(bug) = TP / (TP + FN) = 4 / 6 = 0.666666...
    assert recall(TEN, "bug") == pytest.approx(4 / 6, abs=1e-12)
    # f1(bug) = 2 * TP / (2 * TP + FP + FN) = 8 / 11 = 0.727272...
    assert f1(TEN, "bug") == pytest.approx(8 / 11, abs=1e-12)
    # precision(question) = 3 / (3 + 2) = 0.6
    assert precision(TEN, "question") == pytest.approx(0.6, abs=1e-12)
    # recall(question) = 3 / (3 + 1) = 0.75
    assert recall(TEN, "question") == pytest.approx(0.75, abs=1e-12)
    # f1(question) = 6 / (6 + 2 + 1) = 6 / 9 = 0.666666...
    assert f1(TEN, "question") == pytest.approx(6 / 9, abs=1e-12)


def test_returns_zeros_not_nan_for_an_empty_input_set() -> None:
    assert accuracy([]) == 0
    assert precision([], "bug") == 0
    assert recall([], "bug") == 0
    assert f1([], "bug") == 0
    assert countsFor([], "bug") == {"tp": 0, "fp": 0, "fn": 0, "tn": 0}


def test_defines_a_zero_denominator_as_zero_and_says_which_one_it_was() -> None:
    # The model called one thing positive and it was wrong: precision is 0,
    # and the counts show why (tp + fp = 1, tp + fn = 0).
    one_wrong = [{"predicted": "bug", "actual": "question"}]
    assert precision(one_wrong, "bug") == 0
    assert recall(one_wrong, "bug") == 0
    assert f1(one_wrong, "bug") == 0
    assert countsFor(one_wrong, "bug") == {"tp": 0, "fp": 1, "fn": 0, "tn": 0}

    # The model never called anything positive, so precision has no denominator
    # at all, and returns 0 rather than NaN. There was one real bug and the
    # model missed it, so recall is 0 too.
    none_predicted = [{"predicted": "question", "actual": "bug"}]
    assert precision(none_predicted, "bug") == 0
    assert recall(none_predicted, "bug") == 0
    assert f1(none_predicted, "bug") == 0
    assert countsFor(none_predicted, "bug") == {
        "tp": 0,
        "fp": 0,
        "fn": 1,
        "tn": 0,
    }

    # The mirror image: the model called something positive that was not, and
    # there was no real positive at all, so recall has no denominator.
    none_actual = [{"predicted": "bug", "actual": "question"}]
    assert precision(none_actual, "bug") == 0
    assert recall(none_actual, "bug") == 0
    assert countsFor(none_actual, "bug") == {"tp": 0, "fp": 1, "fn": 0, "tn": 0}


def test_accepts_a_class_that_never_appears_and_scores_it_as_zero() -> None:
    assert precision(TEN, "feature-request") == 0
    assert recall(TEN, "feature-request") == 0
    assert f1(TEN, "feature-request") == 0
    assert countsFor(TEN, "feature-request") == {
        "tp": 0,
        "fp": 0,
        "fn": 0,
        "tn": 10,
    }


def test_builds_the_confusion_matrix_with_the_true_labels_down_the_rows() -> None:
    matrix = confusionMatrix(TEN)
    assert matrix["classes"] == ["bug", "question"]
    # rows are what was true, columns are what the model said
    assert matrix["counts"] == [[4, 2], [1, 3]]
    assert matrix["total"] == 10
    assert matrix["accuracy"] == pytest.approx(0.7, abs=1e-12)
    assert [row["class"] for row in matrix["perClass"]] == ["bug", "question"]
    assert matrix["perClass"][0]["support"] == 6
    assert matrix["perClass"][0]["predicted"] == 5
    assert matrix["perClass"][0]["precision"] == pytest.approx(0.8, abs=1e-12)
    assert matrix["perClass"][0]["recall"] == pytest.approx(4 / 6, abs=1e-12)
    assert matrix["perClass"][0]["f1"] == pytest.approx(8 / 11, abs=1e-12)
    assert matrix["perClass"][1]["precision"] == pytest.approx(0.6, abs=1e-12)
    assert matrix["perClass"][1]["recall"] == pytest.approx(0.75, abs=1e-12)
    assert matrix["perClass"][1]["f1"] == pytest.approx(6 / 9, abs=1e-12)
    # macro F1 = (8/11 + 6/9) / 2 = 0.696969...
    assert matrix["macroF1"] == pytest.approx((8 / 11 + 6 / 9) / 2, abs=1e-12)
    assert matrix["macroPrecision"] == pytest.approx((0.8 + 0.6) / 2, abs=1e-12)
    assert matrix["macroRecall"] == pytest.approx((4 / 6 + 0.75) / 2, abs=1e-12)


def test_gives_an_empty_matrix_for_an_empty_input_set() -> None:
    matrix = confusionMatrix([])
    assert matrix["classes"] == []
    assert matrix["counts"] == []
    assert matrix["total"] == 0
    assert matrix["accuracy"] == 0
    assert matrix["perClass"] == []
    assert matrix["macroF1"] == 0


def test_keeps_a_pinned_class_list_including_a_class_that_never_appears() -> None:
    matrix = confusionMatrix(TEN, ["question", "bug", "spam"])
    assert matrix["classes"] == ["question", "bug", "spam"]
    assert matrix["counts"] == [[3, 1, 0], [2, 4, 0], [0, 0, 0]]
    assert matrix["perClass"][2] == {
        "class": "spam",
        "support": 0,
        "predicted": 0,
        "precision": 0,
        "recall": 0,
        "f1": 0,
    }


def test_sweeps_a_threshold_and_calls_a_score_on_the_threshold_positive() -> None:
    items = [
        {"score": 0.9, "actual": "bug"},
        {"score": 0.8, "actual": "bug"},
        {"score": 0.6, "actual": "question"},
        {"score": 0.4, "actual": "question"},
    ]
    sweep = thresholdSweep(items, [0.5, 0.7, 0.8, 0.95], "bug")
    assert [point["threshold"] for point in sweep] == [0.5, 0.7, 0.8, 0.95]
    # At 0.5 three of the four scores clear the threshold: the two bugs are
    # right, and the question that scored 0.6 is a false positive.
    assert sweep[0] == {
        "threshold": 0.5,
        "tp": 2,
        "fp": 1,
        "fn": 0,
        "tn": 1,
        "predictedPositive": 3,
        "actualPositive": 2,
        "accuracy": 0.75,
        "precision": pytest.approx(2 / 3),
        "recall": 1,
        "f1": 0.8,
    }
    # At 0.7 only the two bugs are positive, and both are right.
    assert sweep[1] == {
        "threshold": 0.7,
        "tp": 2,
        "fp": 0,
        "fn": 0,
        "tn": 2,
        "predictedPositive": 2,
        "actualPositive": 2,
        "accuracy": 1,
        "precision": 1,
        "recall": 1,
        "f1": 1,
    }
    # At 0.8 the score that sits exactly on the threshold still counts as
    # positive, so the row is the same as at 0.7.
    assert sweep[2] == {**sweep[1], "threshold": 0.8}
    # At 0.95 nothing is positive: precision has no denominator, recall has
    # none either, and neither is NaN.
    assert sweep[3] == {
        "threshold": 0.95,
        "tp": 0,
        "fp": 0,
        "fn": 2,
        "tn": 2,
        "predictedPositive": 0,
        "actualPositive": 2,
        "accuracy": 0.5,
        "precision": 0,
        "recall": 0,
        "f1": 0,
    }


def test_sweeps_an_empty_input_set_to_zeros_and_keeps_the_thresholds_in_order() -> None:
    sweep = thresholdSweep([], [0.9, 0.1], "bug")
    assert len(sweep) == 2
    for point in sweep:
        assert point["accuracy"] == 0
        assert point["precision"] == 0
        assert point["recall"] == 0
        assert point["f1"] == 0
    assert thresholdSweep([], [], "bug") == []


def test_refuses_pairs_that_are_not_pairs() -> None:
    with pytest.raises(TypeError):
        accuracy(None)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        accuracy([{"predicted": 1, "actual": 2}])  # type: ignore[list-item]
    with pytest.raises(TypeError):
        f1([{"predicted": "a"}], "a")  # type: ignore[list-item]


def test_agrees_with_the_shared_parity_fixture_the_typescript_side_also_reads() -> None:
    fixture = parity()
    assert fixture["fixture"] == TEN
    matrix = confusionMatrix(TEN)
    assert accuracy(TEN) == fixture["accuracy"]
    assert precision(TEN, "bug") == fixture["precisionBug"]
    assert recall(TEN, "bug") == fixture["recallBug"]
    assert f1(TEN, "bug") == fixture["f1Bug"]
    assert matrix["macroF1"] == fixture["macroF1"]
    assert matrix["counts"] == fixture["counts"]
    sweep = thresholdSweep(
        fixture["scored"],
        [point["threshold"] for point in fixture["sweep"]],
        "bug",
    )
    assert [
        {
            "threshold": point["threshold"],
            "tp": point["tp"],
            "fp": point["fp"],
            "fn": point["fn"],
            "tn": point["tn"],
        }
        for point in sweep
    ] == fixture["sweep"]
