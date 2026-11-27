"""The retrieval metrics' own tests: ``recallAtK``, ``meanReciprocalRank`` and
``ndcg``, which Chapters 12 to 15 and Project C use to measure retrieval.

Every expected value here can be checked on paper. The fixture is three queries
over three documents, and the arithmetic is written out in the comments.
``code/ts/shared/metrics/`` holds the TypeScript twin of this suite, and the two
assert the same numbers, so a reader who moves between the TypeScript and the
Python side of the book sees one recall@k, not two.

The shared parity fixture lives at ``code/ts/shared/parity.json``: one copy of
the expected numbers, read by both tracks.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pytest

from shared.metrics import (
    accuracy,
    confusionMatrix,
    f1,
    meanReciprocalRank,
    ndcg,
    precision,
    recall,
    recallAtK,
    recallAtKFromLists,
    retrievalMetrics,
)

PARITY = Path(__file__).resolve().parents[2] / "ts" / "shared" / "parity.json"

# The three-document example, worked out on paper.
#
# The corpus is three documents: A, B and C. Every query is answered by A
# alone, so every ``relevant`` set is ``["A"]``. What changes from query to
# query is **where A sits in the ranking**, and that is the whole point: the
# three metrics measure three different things about a ranking.
#
# | query | ranking    | where A is |
# |-------|------------|------------|
# | 1     | A, B, C    | first      |
# | 2     | B, C, A    | third      |
# | 3     | B, C       | not there  |
#
# recall@k, over the three queries:
# - at k = 1: query 1 finds A (1/1), query 2 does not (0/1), query 3 does not
#   (0/1). Mean = (1 + 0 + 0) / 3 = 1/3 = 0.333333...
# - at k = 2: query 1 finds A (1/1), query 2 still does not -- A is third
#   (0/1), query 3 does not (0/1). Mean = 1/3 = 0.333333...
# - at k = 3: query 1 finds A (1/1), query 2 finds A (1/1), query 3's ranking
#   only has two entries so there is nothing more to find (0/1).
#   Mean = (1 + 1 + 0) / 3 = 2/3 = 0.666666...
#
# MRR -- the reciprocal rank of the first relevant id, averaged:
# - query 1: A is first, so 1/1 = 1
# - query 2: A is third, so 1/3 = 0.333333...
# - query 3: A is not there, so 0
# - mean = (1 + 1/3 + 0) / 3 = (4/3) / 3 = 4/9 = 0.444444...
#
# nDCG -- the gain is 1 for a relevant id, discounted by log2(i + 1):
# - query 1: DCG = 1 / log2(2) = 1/1 = 1. The ideal ranking is also A first,
#   so IDCG = 1 and nDCG = 1/1 = 1.
# - query 2: DCG = 1 / log2(4) = 1/2 = 0.5, because A sits at position 3 and
#   log2(3 + 1) = log2(4) = 2. The ideal ranking is still just A first, so
#   IDCG = 1/log2(2) = 1 and nDCG = 0.5/1 = 0.5.
# - query 3: no relevant id at all, so DCG = 0 and nDCG = 0.
# - mean = (1 + 0.5 + 0) / 3 = 1.5/3 = 0.5
THREE_DOCUMENTS: list[dict[str, list[str]]] = [
    {"ranked": ["A", "B", "C"], "relevant": ["A"]},
    {"ranked": ["B", "C", "A"], "relevant": ["A"]},
    {"ranked": ["B", "C"], "relevant": ["A"]},
]


def parity() -> dict[str, Any]:
    return json.loads(PARITY.read_text(encoding="utf-8"))


def test_scores_the_three_document_example_the_way_a_reader_can_work_out_on_paper() -> None:
    # recall@1 = (1 + 0 + 0) / 3 = 1/3
    assert recallAtK(THREE_DOCUMENTS, 1) == pytest.approx(1 / 3, abs=1e-12)
    # recall@2 = (1 + 0 + 0) / 3 = 1/3 -- A is third in query 2
    assert recallAtK(THREE_DOCUMENTS, 2) == pytest.approx(1 / 3, abs=1e-12)
    # recall@3 = (1 + 1 + 0) / 3 = 2/3
    assert recallAtK(THREE_DOCUMENTS, 3) == pytest.approx(2 / 3, abs=1e-12)
    # MRR = (1 + 1/3 + 0) / 3 = 4/9
    assert meanReciprocalRank(THREE_DOCUMENTS) == pytest.approx(4 / 9, abs=1e-12)
    # nDCG = (1 + 1/2 + 0) / 3 = 1/2
    assert ndcg(THREE_DOCUMENTS) == pytest.approx(1 / 2, abs=1e-12)


def test_separates_the_three_metrics_on_the_same_ranking() -> None:
    # A ranking that finds everything but buries it has a high recall and a
    # poor MRR. Query 2 alone: A is third of three.
    buried = [{"ranked": ["B", "C", "A"], "relevant": ["A"]}]
    assert recallAtK(buried, 3) == 1
    assert meanReciprocalRank(buried) == pytest.approx(1 / 3, abs=1e-12)
    # nDCG = (1 / log2(4)) / (1 / log2(2)) = 0.5
    assert ndcg(buried) == pytest.approx(0.5, abs=1e-12)


def test_counts_every_relevant_document_not_just_the_first() -> None:
    # Two relevant documents, one found at the top and one at the bottom:
    # recall@2 = 1/2, recall@3 = 2/2 = 1.
    two_relevant = [{"ranked": ["A", "B", "C"], "relevant": ["A", "C"]}]
    assert recallAtK(two_relevant, 2) == pytest.approx(0.5, abs=1e-12)
    assert recallAtK(two_relevant, 3) == 1
    # MRR only looks at the *first* relevant hit: A is first, so 1.
    assert meanReciprocalRank(two_relevant) == 1
    # nDCG: DCG = 1/log2(2) + 1/log2(4) = 1 + 0.5 = 1.5, because A is at
    # position 1 and C is at position 3, and log2(3 + 1) = log2(4) = 2.
    # IDCG = the ideal ranking, A and C in the first two places:
    # 1/log2(2) + 1/log2(3) = 1 + 0.630929... = 1.630929...
    # nDCG = 1.5 / 1.630929... = 0.919720...
    assert ndcg(two_relevant) == pytest.approx(
        1.5 / (1 / math.log2(2) + 1 / math.log2(3)), abs=1e-12
    )


def test_returns_zeros_not_nan_for_an_empty_input_set() -> None:
    assert recallAtK([], 3) == 0
    assert meanReciprocalRank([]) == 0
    assert ndcg([]) == 0


def test_defines_a_zero_denominator_as_zero_and_says_which_one_it_was() -> None:
    # A query with no relevant documents at all: there is nothing to find, so
    # the denominator is zero and the metric is 0 rather than NaN. The query
    # still counts towards the mean, so it drags the average down.
    unanswerable: list[dict[str, list[str]]] = [
        {"ranked": ["A", "B", "C"], "relevant": ["A"]},
        {"ranked": ["A", "B", "C"], "relevant": []},
    ]
    # recall@3 = (1 + 0) / 2 = 0.5
    assert recallAtK(unanswerable, 3) == pytest.approx(0.5, abs=1e-12)
    # MRR = (1 + 0) / 2 = 0.5
    assert meanReciprocalRank(unanswerable) == pytest.approx(0.5, abs=1e-12)
    # nDCG = (1 + 0) / 2 = 0.5
    assert ndcg(unanswerable) == pytest.approx(0.5, abs=1e-12)

    # The same queries with the unanswerable one dropped: the mean over the
    # answerable queries only is 1 on every measure.
    answerable = [unanswerable[0]]
    assert recallAtK(answerable, 3) == 1
    assert meanReciprocalRank(answerable) == 1
    assert ndcg(answerable) == 1


def test_does_not_count_a_repeated_id_twice() -> None:
    # The same relevant id twice in the ranking is still one document, so the
    # recall cannot rise above 1.
    repeated = [{"ranked": ["A", "A", "A"], "relevant": ["A"]}]
    assert recallAtK(repeated, 3) == 1
    # The list adapter the chapters use must agree: its private predecessors
    # counted a repeat three times and scored above 1.
    assert recallAtKFromLists([["A", "A", "A"]], [["A"]], 3) == 1
    # MRR: the first hit is still the first one, so 1.
    assert meanReciprocalRank(repeated) == 1


def test_adapts_parallel_lists_to_the_one_shared_recall_metric() -> None:
    assert recallAtKFromLists(
        [["A", "B", "C"], ["B", "C", "A"], ["B", "C"]],
        [["A"], ["A"], ["A"]],
        2,
    ) == recallAtK(THREE_DOCUMENTS, 2)
    with pytest.raises(ValueError):
        recallAtKFromLists([["A"]], [], 1)


def test_refuses_a_k_below_one_and_a_query_that_is_not_a_query() -> None:
    with pytest.raises(ValueError):
        recallAtK(THREE_DOCUMENTS, 0)
    with pytest.raises(ValueError):
        recallAtK(THREE_DOCUMENTS, -1)
    with pytest.raises(ValueError):
        recallAtK(THREE_DOCUMENTS, float("nan"))  # type: ignore[arg-type] # pyright: ignore[reportArgumentType]
    with pytest.raises(TypeError):
        recallAtK([{"ranked": [1], "relevant": []}], 1)  # type: ignore[list-item]
    with pytest.raises(TypeError):
        recallAtK(None, 1)  # type: ignore[arg-type]


def test_reports_all_three_metrics_at_once() -> None:
    metrics = retrievalMetrics(THREE_DOCUMENTS, 3)
    assert metrics["recallAtK"] == pytest.approx(2 / 3, abs=1e-12)
    assert metrics["meanReciprocalRank"] == pytest.approx(4 / 9, abs=1e-12)
    assert metrics["ndcg"] == pytest.approx(1 / 2, abs=1e-12)


def test_still_scores_the_classification_metrics_so_the_two_sets_cannot_drift() -> None:
    # The regression guard: the retrieval metrics were added to the *existing*
    # metrics module, so the classification metrics have to keep working. The
    # numbers are the ten-ticket fixture's, unchanged from M4.
    ten = [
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
    assert accuracy(ten) == pytest.approx(0.7, abs=1e-12)
    assert precision(ten, "bug") == pytest.approx(0.8, abs=1e-12)
    assert recall(ten, "bug") == pytest.approx(4 / 6, abs=1e-12)
    assert f1(ten, "bug") == pytest.approx(8 / 11, abs=1e-12)
    matrix = confusionMatrix(ten)
    assert matrix["counts"] == [[4, 2], [1, 3]]
    assert matrix["macroF1"] == pytest.approx((8 / 11 + 6 / 9) / 2, abs=1e-12)


def test_agrees_with_the_shared_parity_fixture_the_typescript_side_also_reads() -> None:
    expected = parity()["retrieval"]
    assert expected["queries"] == THREE_DOCUMENTS
    assert recallAtK(expected["queries"], 3) == expected["recallAtK"]
    assert meanReciprocalRank(expected["queries"]) == expected["meanReciprocalRank"]
    assert ndcg(expected["queries"]) == expected["ndcg"]
