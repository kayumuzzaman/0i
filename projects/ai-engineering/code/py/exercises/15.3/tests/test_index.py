"""Exercise 15.3's tests. The TypeScript twin is in
``code/ts/exercises/15.3/tests/``."""

from __future__ import annotations

import pytest

from bookrun.target import load
from shared.retrieval import loadCorpus

module = load("index")
compareContextualRetrieval = module.compareContextualRetrieval


def test_measures_recall_at_k_on_the_held_out_split_only() -> None:
    corpus = loadCorpus()
    report = compareContextualRetrieval(corpus)
    assert report["questions"] == 12
    assert report["k"] == 5


def test_reports_the_measured_recall_of_hashvector_chunks_not_borrowed_vectors() -> None:
    corpus = loadCorpus()
    report = compareContextualRetrieval(corpus)
    # Pin the numbers the hashVector-based chunks actually produce. An
    # earlier `embed`, which returned the nearest stored vector for unknown
    # text, borrowed a question's or whole document's vector for a chunk and
    # printed 0.4167 / 0.5 instead. Today's `embed` hashes the chunk itself
    # and gives these same numbers.
    assert report["plainRecallAtK"] == pytest.approx(0.375, abs=1e-12)
    assert report["contextualRecallAtK"] == pytest.approx(0.5, abs=1e-12)


def test_improves_recall_at_a_smaller_k_too() -> None:
    corpus = loadCorpus()
    report = compareContextualRetrieval(corpus, {"k": 3})
    assert report["k"] == 3
    assert report["plainRecallAtK"] == pytest.approx(0.375, abs=1e-12)
    assert report["contextualRecallAtK"] == pytest.approx(11 / 24, abs=1e-12)


def test_returns_recall_in_0_1_for_both_variants() -> None:
    corpus = loadCorpus()
    report = compareContextualRetrieval(corpus)
    assert 0 <= report["plainRecallAtK"] <= 1
    assert 0 <= report["contextualRecallAtK"] <= 1
