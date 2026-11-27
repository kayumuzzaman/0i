"""Exercise 12.2: an embedding-plus-classifier baseline for ticket triage.

Chapter 7's calling-models choice and Project B's LLM classifier are not the
only way to triage a ticket. A much cheaper baseline: embed every ticket,
average the training tickets of each category into a centroid, and label a
new ticket with the nearest centroid's category.

The tickets' real, pinned-model vectors are already shipped in
``code/shared/kestrel/full/embeddings.json`` (the ``tickets`` array), each
with the ``split`` and ``category`` label it was given in M4's data, so this
exercise does not embed anything itself.

YOUR CHANGE: implement ``train_centroids`` and ``classify``.

- ``train_centroids`` groups the training tickets' vectors by category and
  returns each category's centroid (use the shared layer's ``centroid`` --
  do not average vectors by hand).
- ``classify`` scores a vector against every centroid with the shared
  layer's ``cosineSimilarity`` and returns the category of the closest one.
  A tie goes to the category that sorts first alphabetically.

Project B's recorded classifier gets 14 of the 15 held-out tickets' category
right (``code/py/projects/b-triage/tests/test_acceptance.py``,
``test_scores_against_a_labelled_split``) -- a different split and a
different, LLM-based method, so ``compare_with_project_b`` reports both
numbers side by side rather than pretending they measure the same thing.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import TypedDict

from shared.metrics.metrics import PredictionPair, accuracy

# TODO: import `centroid` and `cosineSimilarity` from `shared.retrieval` once
# you use them below -- do not write your own averaging or similarity.

TICKETS_FILE = (
    Path(__file__).resolve().parents[4] / "shared" / "kestrel" / "full" / "embeddings.json"
)

#: Project B's recorded classifier's accuracy on its own 15-ticket held-out
#: split (see the module docstring for where that number comes from).
PROJECT_B_ACCURACY = 14 / 15


class Ticket(TypedDict):
    id: str
    split: str
    category: str
    vector: list[float]


def load_tickets() -> list[Ticket]:
    """The 200 sampled tickets the pinned model embedded, with their labels."""
    payload = json.loads(TICKETS_FILE.read_text(encoding="utf-8"))
    return [
        {
            "id": row["id"],
            "split": row["split"],
            "category": row["category"],
            "vector": row["vector"],
        }
        for row in payload["tickets"]
    ]


def train_centroids(tickets: list[Ticket]) -> dict[str, list[float]]:
    """Each category's centroid, over the ``train``-split tickets only.

    Raises ``ValueError`` if there is no training ticket at all.
    """
    # TODO: group tickets[*]["vector"] by tickets[*]["category"] for the
    # "train" split, and call the shared centroid() on each group.
    raise NotImplementedError("not implemented yet: group and average by category")


def classify(vector: list[float], centroids: dict[str, list[float]]) -> str:
    """The category of the centroid closest to ``vector`` by cosine similarity.

    Raises ``ValueError`` if ``centroids`` is empty. A tie goes to the
    category that sorts first alphabetically.
    """
    # TODO: score vector against every centroid and return the best category.
    raise NotImplementedError("not implemented yet: nearest centroid")


class BaselineReport(TypedDict):
    size: int
    accuracy: float
    categories: list[str]


def evaluate_baseline(tickets: list[Ticket]) -> BaselineReport:
    """Train on the ``train`` split, score on the ``test`` split."""
    centroids = train_centroids(tickets)
    test_tickets = [ticket for ticket in tickets if ticket["split"] == "test"]
    pairs: list[PredictionPair] = [
        {"predicted": classify(ticket["vector"], centroids), "actual": ticket["category"]}
        for ticket in test_tickets
    ]
    return {
        "size": len(pairs),
        "accuracy": accuracy(pairs),
        "categories": sorted(centroids),
    }


def compare_with_project_b(tickets: list[Ticket]) -> dict[str, float]:
    """The baseline's accuracy next to Project B's recorded accuracy."""
    report = evaluate_baseline(tickets)
    return {
        "embeddingClassifierAccuracy": report["accuracy"],
        "projectBAccuracy": PROJECT_B_ACCURACY,
    }
