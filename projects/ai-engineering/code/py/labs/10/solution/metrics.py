"""The solution: the book's shared measurement layer, used as it is.

There is no private copy here. ``code/py/shared/metrics/`` holds the one
implementation Chapter 10, Chapter 11 and Project B all use, and its TypeScript
twin lives at ``code/ts/shared/metrics/``. This file only re-exports it, so the
lab's call sites read the same in both languages and the page can quote one F1
score.
"""

from __future__ import annotations

from shared.metrics.metrics import (
    accuracy,
    confusionMatrix,
    countsFor,
    f1,
    precision,
    recall,
    thresholdSweep,
)

__all__ = [
    "accuracy",
    "confusionMatrix",
    "countsFor",
    "f1",
    "precision",
    "recall",
    "thresholdSweep",
]
