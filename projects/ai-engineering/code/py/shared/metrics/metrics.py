"""The shared measurement layer for Chapter 10, Chapter 11 and Project B, and for
the retrieval pipeline of Chapters 12 to 15 and Project C.

Every function here is pure: no I/O, no clock, no network, no dependencies.
The TypeScript twin lives in ``code/ts/shared/metrics/metrics.ts``; the two files
agree name for name, argument for argument, and value for value, so a reader who
moves between the TypeScript and the Python side of the book never meets two
different F1 scores for the same data.

## The one rule about undefined numbers

A ratio whose denominator is zero has no mathematical value. This module never
returns ``NaN`` and never returns ``None``: it returns **0**, and the function
that returns it says so in its own docstring. An empty input set therefore
returns 0 for every metric, not a division by zero.

That choice is deliberate and it is the one the book teaches: "the model never
predicted this class" is a fact about the model, not a hole in the arithmetic.
A reader who wants to distinguish "undefined" from "defined and equal to zero"
can read the confusion counts (``tp``, ``fp``, ``fn``) that the same functions
expose, because a zero precision always comes with ``tp + fp == 0`` and a zero
recall always comes with ``tp + fn == 0``.

The same rule holds for the three retrieval metrics -- ``recallAtK``,
``meanReciprocalRank`` and ``ndcg`` -- which live in this module rather than in a
second one, so that a reader looking for "how do I measure this" finds every
measurement in the same file.

The names are the ones the plan names, in the plan's spelling, so that the two
languages read the same at the call site: ``confusionMatrix``, ``f1``,
``thresholdSweep``, ``recallAtK``, ``meanReciprocalRank``, ``ndcg``. The PEP 8
spellings (``confusion_matrix``, ``threshold_sweep``, ``recall_at_k``,
``mean_reciprocal_rank``) are exported as aliases.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from typing import Any, TypedDict, cast


class PredictionPair(TypedDict):
    """One scored prediction: what the model said, and what was actually true."""

    predicted: str
    actual: str


class Counts(TypedDict):
    """The four counts of a two-class problem, with one class treated as positive."""

    tp: int
    fp: int
    fn: int
    tn: int


# One class's own row of the confusion matrix, with its scores. The key is
# `"class"` in both languages, so the two sides compare equal key for key.
# (`class` is a Python keyword, so the key is declared the functional way.)
ClassScore = TypedDict(
    "ClassScore",
    {
        "class": str,
        "support": int,
        "predicted": int,
        "precision": float,
        "recall": float,
        "f1": float,
    },
)


class ConfusionMatrix(TypedDict):
    """The confusion matrix and everything the book reads off it."""

    classes: list[str]
    counts: list[list[int]]
    total: int
    accuracy: float
    perClass: list[ClassScore]
    macroF1: float
    macroPrecision: float
    macroRecall: float


class ScoredLabel(TypedDict):
    """One labelled example that carries a score, for a threshold sweep."""

    score: float
    actual: str


class ThresholdPoint(TypedDict):
    """What one threshold of a sweep produced."""

    threshold: float
    tp: int
    fp: int
    fn: int
    tn: int
    predictedPositive: int
    actualPositive: int
    accuracy: float
    precision: float
    recall: float
    f1: float


class RetrievalMetrics(TypedDict):
    """The three retrieval metrics for a set of queries, in one object."""

    recallAtK: float
    meanReciprocalRank: float
    ndcg: float


def _check_pair(pair: object) -> None:
    if not isinstance(pair, dict):
        raise TypeError("expected a { predicted, actual } pair")
    fields: dict[str, Any] = cast("dict[str, Any]", pair)
    if not isinstance(fields.get("predicted"), str) or not isinstance(
        fields.get("actual"), str
    ):
        raise TypeError("predicted and actual must both be strings")


def _check_pairs(pairs: object) -> None:
    if not isinstance(pairs, (list, tuple)):
        raise TypeError("expected an array of { predicted, actual } pairs")
    for pair in cast("list[Any]", pairs):
        _check_pair(pair)


def countsFor(pairs: Sequence[Mapping[str, Any]], positiveClass: str) -> Counts:
    """The counts of a two-class problem, with ``positiveClass`` treated as positive.

    **Edge cases.**
    - An empty input set gives all four counts 0.
    - ``positiveClass`` never seen in the data is allowed: it simply contributes
      nothing, so ``tp``, ``fp`` and ``fn`` are 0 and ``tn`` is the whole set.
    """
    _check_pairs(pairs)
    tp = fp = fn = tn = 0
    for pair in pairs:
        positive = pair["actual"] == positiveClass
        predicted = pair["predicted"] == positiveClass
        if positive and predicted:
            tp += 1
        elif not positive and predicted:
            fp += 1
        elif positive:
            fn += 1
        else:
            tn += 1
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn}


def accuracy(pairs: Sequence[Mapping[str, Any]]) -> float:
    """The fraction of pairs the model got right.

    **Edge cases.** An empty input set returns 0 (not ``NaN``).
    """
    _check_pairs(pairs)
    if not pairs:
        return 0.0
    correct = sum(1 for pair in pairs if pair["predicted"] == pair["actual"])
    return correct / len(pairs)


def precision(pairs: Sequence[Mapping[str, Any]], positiveClass: str) -> float:
    """Precision: of the pairs the model called positive, how many really were.

    ``TP / (TP + FP)``.

    **Edge cases.**
    - An empty input set returns 0.
    - A zero denominator -- the model never called anything positive -- returns 0,
      not ``NaN``. Check ``tp + fp == 0`` if you need to tell the two apart.
    """
    counts = countsFor(pairs, positiveClass)
    denominator = counts["tp"] + counts["fp"]
    return 0.0 if denominator == 0 else counts["tp"] / denominator


def recall(pairs: Sequence[Mapping[str, Any]], positiveClass: str) -> float:
    """Recall: of the pairs that really were positive, how many the model found.

    ``TP / (TP + FN)``.

    **Edge cases.**
    - An empty input set returns 0.
    - A zero denominator -- nothing was actually positive -- returns 0, not ``NaN``.
    """
    counts = countsFor(pairs, positiveClass)
    denominator = counts["tp"] + counts["fn"]
    return 0.0 if denominator == 0 else counts["tp"] / denominator


def f1(pairs: Sequence[Mapping[str, Any]], positiveClass: str) -> float:
    """The F1 score: the harmonic mean of precision and recall.

    Written out as ``2 * TP / (2 * TP + FP + FN)`` so the arithmetic stays on paper.

    **Edge cases.**
    - An empty input set returns 0.
    - A zero denominator -- no true positives and nothing to confuse them with --
      returns 0, not ``NaN``.
    """
    counts = countsFor(pairs, positiveClass)
    denominator = 2 * counts["tp"] + counts["fp"] + counts["fn"]
    return 0.0 if denominator == 0 else (2 * counts["tp"]) / denominator


def confusionMatrix(
    pairs: Sequence[Mapping[str, Any]], classes: Sequence[str] | None = None
) -> ConfusionMatrix:
    """The confusion matrix, with the scores read off it.

    ``classes`` is the sorted list of every label that appears in the data, as
    either an actual or a predicted label. Pass ``classes`` yourself to pin the
    order and to include a label that never appears in the data.

    **Edge cases.**
    - An empty input set with no ``classes`` gives an empty ``classes`` list, an
      empty ``counts`` grid and ``total`` 0; every score is 0.
    - A label in ``classes`` that never appears in the data gets a row and a column
      of zeros and a per-class score of 0.
    - ``counts[actualIndex][predictedIndex]``: the row is what was true, the column
      is what the model said.
    """
    _check_pairs(pairs)
    if classes is None:
        seen: set[str] = set()
        for pair in pairs:
            seen.add(pair["predicted"])
            seen.add(pair["actual"])
        labels = sorted(seen)
    else:
        # Duplicates would make the grid ambiguous; keep the first occurrence.
        labels = list(dict.fromkeys(classes))

    index = {label: i for i, label in enumerate(labels)}
    counts = [[0 for _ in labels] for _ in labels]
    for pair in pairs:
        row = index.get(pair["actual"])
        column = index.get(pair["predicted"])
        # A label outside ``classes`` is not counted anywhere; ``classes`` is the
        # reader's declaration of what the task can be about.
        if row is None or column is None:
            continue
        counts[row][column] += 1

    total = len(pairs)
    per_class: list[ClassScore] = []
    for i, label in enumerate(labels):
        tp = counts[i][i]
        # fn: the class was true but the model said something else.
        fn = sum(counts[i][j] for j in range(len(labels)) if j != i)
        # fp: the model said the class but something else was true.
        fp = sum(counts[j][i] for j in range(len(labels)) if j != i)
        support = sum(counts[i])
        predicted = sum(counts[j][i] for j in range(len(labels)))
        precision_score = 0.0 if tp + fp == 0 else tp / (tp + fp)
        recall_score = 0.0 if tp + fn == 0 else tp / (tp + fn)
        denominator = 2 * tp + fp + fn
        f1_score = 0.0 if denominator == 0 else (2 * tp) / denominator
        per_class.append(
            {
                "class": label,
                "support": support,
                "predicted": predicted,
                "precision": precision_score,
                "recall": recall_score,
                "f1": f1_score,
            }
        )

    def mean(values: Iterable[float]) -> float:
        values = list(values)
        return 0.0 if not values else sum(values) / len(values)

    correct = sum(counts[i][i] for i in range(len(labels)))

    return {
        "classes": labels,
        "counts": counts,
        "total": total,
        "accuracy": 0.0 if total == 0 else correct / total,
        "perClass": per_class,
        "macroF1": mean(row["f1"] for row in per_class),
        "macroPrecision": mean(row["precision"] for row in per_class),
        "macroRecall": mean(row["recall"] for row in per_class),
    }


def thresholdSweep(
    items: Sequence[Mapping[str, Any]],
    thresholds: Sequence[float],
    positiveClass: str,
) -> list[ThresholdPoint]:
    """Sweep a decision threshold over scored labels and report the metrics.

    An example is called **positive at threshold ``t`` when its score is greater
    than or equal to ``t``**. That is the tie rule, and it is the one the book's
    playground uses: a score exactly on the threshold counts as positive.

    **Edge cases.**
    - An empty input set gives one row per threshold, all zeros.
    - An empty ``thresholds`` list gives an empty sweep. The thresholds are not
      sorted or de-duplicated; the rows come back in the order given, so a reader
      can pair each row with the slider position that produced it.
    - A threshold where nothing is called positive gives ``precision`` 0, and a
      threshold where nothing is actually positive gives ``recall`` 0. Neither is
      ``NaN``.
    - ``positiveClass`` never seen in the data gives ``tp``, ``fp`` and ``fn`` 0 and
      every example counted as ``tn``.
    """
    for item in items:
        if (
            not isinstance(item, dict)
            or not isinstance(item.get("score"), (int, float))
            or isinstance(item.get("score"), bool)
            or not math.isfinite(item["score"])
            or not isinstance(item.get("actual"), str)
        ):
            raise TypeError("expected { score: number, actual: string } items")
    for threshold in thresholds:
        if isinstance(threshold, bool) or not math.isfinite(threshold):
            raise TypeError("expected finite numeric thresholds")

    actual_positive = sum(1 for item in items if item["actual"] == positiveClass)

    points: list[ThresholdPoint] = []
    for threshold in thresholds:
        tp = fp = fn = tn = 0
        for item in items:
            positive = item["actual"] == positiveClass
            predicted = item["score"] >= threshold
            if positive and predicted:
                tp += 1
            elif not positive and predicted:
                fp += 1
            elif positive:
                fn += 1
            else:
                tn += 1
        predicted_positive = tp + fp
        points.append(
            {
                "threshold": threshold,
                "tp": tp,
                "fp": fp,
                "fn": fn,
                "tn": tn,
                "predictedPositive": predicted_positive,
                "actualPositive": actual_positive,
                "accuracy": 0.0 if not items else (tp + tn) / len(items),
                "precision": 0.0
                if predicted_positive == 0
                else tp / predicted_positive,
                "recall": 0.0 if tp + fn == 0 else tp / (tp + fn),
                "f1": 0.0 if 2 * tp + fp + fn == 0 else (2 * tp) / (2 * tp + fp + fn),
            }
        )
    return points



# --------------------------------------------------------------------------
# The retrieval metrics.
#
# These three measure a *ranking*, not a set of labels. The unit of measurement
# is one query: a ranked list of document ids, and the set of document ids that
# were relevant to that query. Chapter 14 and Chapter 15 use them to compare a
# plain vector search against a reranked one, and Project C uses them to report
# what its retrieval actually achieved.
#
# The same "undefined is zero" rule as the classification metrics above applies
# here, and it matters more, because a retrieval pipeline can very easily
# produce an empty list or a list with nothing relevant in it.
# --------------------------------------------------------------------------


class RankedQuery(TypedDict):
    """One query's ranked results and the documents that were relevant to it.

    ``ranked`` is the ids the retrieval returned, best first. ``relevant`` is
    the set of ids that answer the query. The two are compared as sets: an id
    counts as found wherever in the ranking it appears.
    """

    ranked: list[str]
    relevant: list[str]


def _check_ranked_query(query: object, name: str) -> None:
    if not isinstance(query, dict):
        raise TypeError(f"expected a {{ ranked, relevant }} {name}")
    fields = cast("dict[str, Any]", query)
    if not isinstance(fields.get("ranked"), (list, tuple)) or not isinstance(
        fields.get("relevant"), (list, tuple)
    ):
        raise TypeError(f"expected a {{ ranked, relevant }} {name}")
    for value in [*fields["ranked"], *fields["relevant"]]:
        if not isinstance(value, str):
            raise TypeError(f"expected string ids in the {name}")


def _check_ranked_queries(queries: object) -> None:
    if not isinstance(queries, (list, tuple)):
        raise TypeError("expected an array of { ranked, relevant } queries")
    for query in cast("list[Any]", queries):
        _check_ranked_query(query, "query")


def recallAtK(queries: Sequence[Mapping[str, Any]], k: int) -> float:
    """Recall at k: of the documents that were relevant, how many the retrieval
    put in its first ``k`` results.

    ``recall@k = |relevant ∩ first k of ranked| / |relevant|``

    It is the same idea as the classification recall in this module -- "of the
    ones that really mattered, how many did we find?" -- measured over a
    *ranking* instead of over a label. It says nothing about *where* in the
    first k the relevant documents sat, which is what MRR and nDCG are for.

    The ``k`` is the number of results considered, counted from the top. A
    ranking shorter than ``k`` is not padded: every id it has is considered, so
    a three-result ranking measured at k = 5 is measured over three results.

    **Edge cases.**
    - An empty input set returns 0.
    - A zero denominator -- the query had **no** relevant documents at all --
      returns 0, not ``NaN``. Such a query is not evidence of a good or a bad
      retrieval; it is a query with nothing to retrieve. Check
      ``len(relevant) == 0`` if you need to tell the two apart.
    - A ranking that contains none of the relevant documents returns 0.
    """
    _check_ranked_queries(queries)
    if isinstance(k, bool) or not isinstance(k, (int, float)) or k < 1:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ValueError("k must be a number of at least 1")
    if not queries:
        return 0.0

    total = 0.0
    for query in cast("list[Any]", queries):
        relevant = set(query["relevant"])
        if not relevant:
            continue
        seen: set[str] = set()
        found = 0
        for doc_id in query["ranked"][: int(k)]:
            if doc_id in seen:
                continue
            seen.add(doc_id)
            if doc_id in relevant:
                found += 1
        total += found / len(relevant)
    return total / len(queries)


def recallAtKFromLists(
    retrieved: Sequence[Sequence[str]],
    relevant: Sequence[Sequence[str]],
    k: int,
) -> float:
    """Recall at k for callers that keep each query's ids in two parallel lists.

    This is a thin adapter over :func:`recallAtK`, for the chapters that hold a
    list of rankings and a list of relevant-id lists rather than a list of
    ``{"ranked": ..., "relevant": ...}`` objects. It exists so those callers can
    use the one shared metric instead of writing their own loop: the
    de-duplication, the zero-denominator rule and the mean are defined in
    exactly one place.

    A ranking that repeats an id still counts it once, so recall cannot climb
    above 1. The two lists must have the same length, or the function raises.
    """
    if len(retrieved) != len(relevant):
        raise ValueError("expected one relevant list per ranking")
    queries: list[Mapping[str, Any]] = [
        {"ranked": ranking, "relevant": ids}
        for ranking, ids in zip(retrieved, relevant, strict=True)
    ]
    return recallAtK(queries, k)


def meanReciprocalRank(queries: Sequence[Mapping[str, Any]]) -> float:
    """Mean reciprocal rank: how far down the ranking the first relevant
    document was, averaged over the queries.

    ``RR = 1 / (the 1-based position of the first relevant id)``, or 0 when the
    ranking holds no relevant id at all.
    ``MRR = the mean of those RR values``.

    The reciprocal rank of a first hit is 1, of a second hit is 1/2, of a third
    is 1/3, and so on. It rewards putting the answer first, and it punishes a
    retrieval that finds the answer but buries it. Unlike recall@k it looks at
    the whole ranking, not at the first ``k``.

    **Edge cases.**
    - An empty input set returns 0.
    - A query whose ranking holds no relevant id contributes a reciprocal rank
      of 0. Its ``relevant`` set may be empty or may hold ids the retrieval
      missed; either way the reciprocal rank is 0, and the mean is taken over
      **every** query, so a miss drags the average down rather than being
      quietly left out.
    - The mean is taken over every query, including one with no relevant
      documents. Drop such a query before calling the function if you want a
      mean over answerable questions only.
    """
    _check_ranked_queries(queries)
    if not queries:
        return 0.0

    total = 0.0
    for query in cast("list[Any]", queries):
        relevant = set(query["relevant"])
        if not relevant:
            continue
        reciprocal = 0.0
        for position, doc_id in enumerate(query["ranked"], start=1):
            if doc_id in relevant:
                reciprocal = 1 / position
                break
        total += reciprocal
    return total / len(queries)


def ndcg(queries: Sequence[Mapping[str, Any]]) -> float:
    """Normalised discounted cumulative gain: a measure of a ranking that
    rewards relevant documents **high up** and counts a hit at each position
    less than a hit above it.

    ``DCG = sum over the ranked ids of gain(i) / log2(i + 1)``, where ``i`` is
    the 1-based position and ``gain(i)`` is 1 for a relevant id and 0 for one
    that is not.
    ``nDCG = DCG / IDCG``, where ``IDCG`` is the DCG of the ideal ranking: the
    relevant ids first, in that order.

    With a binary gain -- every relevant document counts the same -- this is the
    form the book uses. It is the metric that says "the answer should be in the
    first few results", and it is the one Chapter 15 reports when it measures
    what the reranker bought.

    **Edge cases.**
    - An empty input set returns 0.
    - A zero denominator -- the query had **no** relevant documents, so the
      ideal ranking is empty and ``IDCG`` is 0 -- returns 0, not ``NaN``. Such a
      query has nothing to gain, so it contributes 0 to the mean. The mean is
      taken over **every** query, so a query with no relevant documents drags
      the average down; drop such a query before calling the function if you
      want a mean over answerable questions only.
    - A ranking with no relevant id scores 0.
    """
    _check_ranked_queries(queries)
    if not queries:
        return 0.0

    total = 0.0
    for query in cast("list[Any]", queries):
        relevant = set(query["relevant"])
        if not relevant:
            continue

        # DCG of the ranking as it came.
        dcg = 0.0
        seen: set[str] = set()
        for index, doc_id in enumerate(query["ranked"]):
            if doc_id in seen:
                continue
            seen.add(doc_id)
            if doc_id not in relevant:
                continue
            dcg += 1 / math.log2(index + 2)
        if dcg == 0.0:
            continue

        # DCG of the ideal ranking: the relevant ids first. A repeated id in
        # ``relevant`` is counted once, because a set is what "relevant" means.
        ideal_count = min(len(relevant), len(query["ranked"]))
        idcg = sum(1 / math.log2(index + 2) for index in range(ideal_count))
        if idcg == 0:
            continue
        total += dcg / idcg
    return total / len(queries)


def retrievalMetrics(
    queries: Sequence[Mapping[str, Any]], k: int
) -> RetrievalMetrics:
    """Measure a set of queries with all three retrieval metrics at once.

    The ``k`` used for the recall is the one given here, and it is the same
    ``k`` every query is measured at. The mean reciprocal rank and the nDCG
    look at the whole ranking and take no ``k``.
    """
    return {
        "recallAtK": recallAtK(queries, k),
        "meanReciprocalRank": meanReciprocalRank(queries),
        "ndcg": ndcg(queries),
    }


# PEP 8 spellings, for readers who expect them. The plan's spellings above are
# the canonical names; these are the same functions under their snake_case names.
counts_for = countsFor
confusion_matrix = confusionMatrix
threshold_sweep = thresholdSweep
recall_at_k = recallAtK
mean_reciprocal_rank = meanReciprocalRank
retrieval_metrics = retrievalMetrics
