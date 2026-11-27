from __future__ import annotations

import math

import pytest

from bookrun.target import load

index = load("index")


def test_loads_the_shipped_ticket_sample() -> None:
    tickets = index.load_tickets()
    assert len(tickets) == 200
    assert sum(t["split"] == "train" for t in tickets) == 140
    assert sum(t["split"] == "test" for t in tickets) == 30


def test_train_centroids_needs_training_data() -> None:
    with pytest.raises(ValueError):
        index.train_centroids([])


def test_classify_needs_a_centroid() -> None:
    with pytest.raises(ValueError):
        index.classify([1.0, 0.0], {})


def test_baseline_accuracy_on_the_held_out_split() -> None:
    """Hand-checked: 28 of the 30 held-out tickets' category is right."""
    tickets = index.load_tickets()
    report = index.evaluate_baseline(tickets)
    assert report["size"] == 30
    assert math.isclose(report["accuracy"], 28 / 30, rel_tol=1e-9)
    assert report["categories"] == [
        "billing",
        "bug",
        "feature_request",
        "how_to",
        "security",
    ]


def test_compare_with_project_b() -> None:
    tickets = index.load_tickets()
    comparison = index.compare_with_project_b(tickets)
    assert math.isclose(comparison["embeddingClassifierAccuracy"], 28 / 30, rel_tol=1e-9)
    assert math.isclose(comparison["projectBAccuracy"], 14 / 15, rel_tol=1e-9)
