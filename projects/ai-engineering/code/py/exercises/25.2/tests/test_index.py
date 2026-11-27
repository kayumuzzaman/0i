"""Tests for Exercise 25.2: Provenance Attribution Verifier."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_approves_valid_normalized_boxes() -> None:
    assert ex.verify_bounding_box([100, 150, 200, 350], 1000) is True
    assert ex.verify_bounding_box([0, 0, 1000, 1000], 1000) is True


def test_rejects_invalid_or_degenerate_boxes() -> None:
    # Inverted coordinates
    assert ex.verify_bounding_box([300, 100, 200, 400], 1000) is False
    # Negative coordinate
    assert ex.verify_bounding_box([-10, 50, 100, 200], 1000) is False
    # Exceeds max
    assert ex.verify_bounding_box([100, 100, 1050, 500], 1000) is False
    # Degenerate (zero area)
    assert ex.verify_bounding_box([100, 100, 100, 200], 1000) is False
