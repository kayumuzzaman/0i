from __future__ import annotations

import math

import pytest

from bookrun.target import load

index = load("index")


def test_loads_the_shipped_corpus_and_the_test_split() -> None:
    """The exercise reads the shipped vectors, not a model."""
    corpus = index.load_corpus()
    assert len(corpus["documents"]) == 40
    assert len(corpus["questions"]) == 100
    # Only the held-out split is measured (R28).
    assert len(corpus["testQuestions"]) == 12
    for question in corpus["testQuestions"]:
        assert question["relevant"]


def test_truncate_cuts_to_the_first_dimensions() -> None:
    assert index.truncate([1.0, 2.0, 3.0, 4.0], 2) == [1.0, 2.0]
    assert index.truncate([1.0, 2.0, 3.0, 4.0], 4) == [1.0, 2.0, 3.0, 4.0]


def test_truncate_rejects_a_bad_dimension_count() -> None:
    with pytest.raises(ValueError):
        index.truncate([1.0, 2.0], 0)
    with pytest.raises(ValueError):
        index.truncate([1.0, 2.0], 3)


def test_search_at_a_dimension_count_finds_the_answer() -> None:
    """The full 384-dimensional vectors find every answer in the top five."""
    corpus = index.load_corpus()
    ranked = index.search_at(corpus, 384, k=5)
    assert len(ranked) == 12
    for entry in ranked:
        assert entry["found"] == len(entry["relevant"])


def test_recall_holds_at_the_full_width_and_falls_as_d_falls() -> None:
    """The hand-checkable curve.

    At the full 384 dimensions the held-out split is answered perfectly:
    recall@5 is 1. At 64 dimensions three of the twelve questions lose their
    answer from the top five, and at 8 dimensions most of them do.
    """
    corpus = index.load_corpus()
    assert index.recall_at(corpus, 384, k=5) == 1.0
    assert math.isclose(index.recall_at(corpus, 64, k=5), 17 / 24, rel_tol=1e-9)
    assert math.isclose(index.recall_at(corpus, 32, k=5), 15 / 24, rel_tol=1e-9)
    assert math.isclose(index.recall_at(corpus, 8, k=5), 9 / 24, rel_tol=1e-9)


def test_the_curve_tells_the_story() -> None:
    """The curve goes down as the width goes down.

    The drop is not strictly monotone at every step -- a narrower vector can
    score one question better by luck -- but the wide end is perfect and the
    narrow end is not, and that is the story the chapter tells.
    """
    corpus = index.load_corpus()
    curve = index.recall_curve(corpus, [384, 256, 128, 64, 32, 16, 8])
    assert [point["dimensions"] for point in curve] == [384, 256, 128, 64, 32, 16, 8]
    assert curve[0]["recallAtK"] == 1.0
    assert curve[-1]["recallAtK"] < 1.0
    assert curve[-1]["recallAtK"] < curve[3]["recallAtK"]


def test_the_curve_reports_the_storage_it_saves() -> None:
    """A truncated vector is a quarter of the bytes at a quarter of the width."""
    corpus = index.load_corpus()
    curve = index.recall_curve(corpus, [384, 96])
    full, quarter = curve[0], curve[1]
    assert full["bytes"] == 40 * 384 * 4
    assert quarter["bytes"] == 40 * 96 * 4
    assert quarter["bytes"] == full["bytes"] // 4
