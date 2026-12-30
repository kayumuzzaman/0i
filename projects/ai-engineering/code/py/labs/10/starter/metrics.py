"""YOUR CHANGE: measure the classifier.

The book's shared measurement layer already does this, in both languages:

    Python:     from shared.metrics.metrics import accuracy, f1
    TypeScript: import { accuracy, f1 } from "../../../shared/metrics/index.ts";

Use it. Do not write a private copy: Chapter 11, Project B and the eval
chapters all use the same module, and a second implementation would put two
different F1 scores in the book.

While you work, the functions below are the ones the lab calls. Replace their
bodies with calls into the shared layer.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

#: One scored prediction: what the model said, and what was actually true.
PredictionPair = Mapping[str, Any]


def accuracy(pairs: Sequence[PredictionPair]) -> float:
    """The fraction of pairs the model got right. An empty set scores 0, not NaN."""
    raise NotImplementedError(
        "not implemented yet: use the shared measurement layer (shared.metrics)"
    )


def precision(pairs: Sequence[PredictionPair], positiveClass: str) -> float:
    """Precision: of the pairs the model called positive, how many really were.

    A zero denominator scores 0, not NaN.
    """
    raise NotImplementedError(
        "not implemented yet: use the shared measurement layer (shared.metrics)"
    )


def recall(pairs: Sequence[PredictionPair], positiveClass: str) -> float:
    """Recall: of the pairs that really were positive, how many the model found.

    A zero denominator scores 0, not NaN.
    """
    raise NotImplementedError(
        "not implemented yet: use the shared measurement layer (shared.metrics)"
    )


def f1(pairs: Sequence[PredictionPair], positiveClass: str) -> float:
    """The F1 score: the harmonic mean of precision and recall.

    A zero denominator scores 0, not NaN.
    """
    raise NotImplementedError(
        "not implemented yet: use the shared measurement layer (shared.metrics)"
    )


def countsFor(pairs: Sequence[PredictionPair], positiveClass: str) -> dict[str, int]:
    """The four counts, with ``positiveClass`` treated as positive."""
    raise NotImplementedError(
        "not implemented yet: use the shared measurement layer (shared.metrics)"
    )


def confusionMatrix(
    pairs: Sequence[PredictionPair], classes: Sequence[str] | None = None
) -> dict[str, Any]:
    """The confusion matrix, with the scores read off it.

    ``counts[actualIndex][predictedIndex]``: the row is what was true, the column
    is what the model said.
    """
    raise NotImplementedError(
        "not implemented yet: use the shared measurement layer (shared.metrics)"
    )
