"""EXAMPLE: scoring a classifier with the shared measurement layer.

The twelve labelled tickets and the replies below were written by hand for this
book. They were not captured from a live API, and the scores are not a
measurement of a real model.

Run it::

    uv run python examples/10/scoring.py

The TypeScript twin is ``code/ts/examples/10/scoring.ts``; the two print the
same lines, so the recording in ``scoring.txt`` holds for both.
"""

from __future__ import annotations

import sys
from pathlib import Path

# code/py goes on the path so `shared.metrics` imports by name when the example
# is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.metrics.metrics import (
    accuracy,
    confusionMatrix,
    f1,
    precision,
    recall,
)

# The hand-written labelled set: one true label and one predicted label per
# ticket. Five are really bugs; the model found four of them and called
# nothing else a bug.
PAIRS = [
    {"actual": "bug", "predicted": "bug"},
    {"actual": "question", "predicted": "question"},
    {"actual": "feature-request", "predicted": "feature-request"},
    {"actual": "bug", "predicted": "bug"},
    {"actual": "feature-request", "predicted": "feature-request"},
    {"actual": "bug", "predicted": "bug"},
    {"actual": "question", "predicted": "question"},
    {"actual": "feature-request", "predicted": "feature-request"},
    {"actual": "bug", "predicted": "question"},
    {"actual": "feature-request", "predicted": "feature-request"},
    {"actual": "bug", "predicted": "bug"},
    {"actual": "question", "predicted": "feature-request"},
]

POSITIVE = "bug"

# region scores
print(f"Tickets: {len(PAIRS)}")
print(f"Accuracy: {accuracy(PAIRS):.4f}")
print(f"Precision ({POSITIVE}): {precision(PAIRS, POSITIVE):.4f}")
print(f"Recall ({POSITIVE}): {recall(PAIRS, POSITIVE):.4f}")
print(f"F1 ({POSITIVE}): {f1(PAIRS, POSITIVE):.4f}")
print()
print("Confusion matrix (rows are the true labels)")
matrix = confusionMatrix(PAIRS)
classes = matrix["classes"]
print("\t".join(["actual \\ predicted", *classes]))
for index, row in enumerate(matrix["counts"]):
    print("\t".join([classes[index], *[str(cell) for cell in row]]))
print()
print("One class's own row:")
for score in matrix["perClass"]:
    print(
        f"  {score['class']:<16} precision {score['precision']:.4f}  "
        f"recall {score['recall']:.4f}  f1 {score['f1']:.4f}  "
        f"support {score['support']}"
    )
print(f"Macro F1 (the unweighted mean of the per-class F1 scores): {matrix['macroF1']:.4f}")
# endregion scores
