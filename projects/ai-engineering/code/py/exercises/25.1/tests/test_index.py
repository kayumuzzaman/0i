"""Tests for Exercise 25.1: vision token calculator (tile-based example)."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_calculates_baseline_cost_for_low_detail() -> None:
    assert ex.calculate_image_tokens(1920, 1080, "low") == 85
    assert ex.calculate_image_tokens(512, 512, "low") == 85


def test_calculates_tiled_cost_for_high_detail() -> None:
    assert ex.calculate_image_tokens(512, 512, "high") == 255
    assert ex.calculate_image_tokens(1024, 1024, "high") == 765
    assert ex.calculate_image_tokens(1000, 500, "high") == 425


def test_resizes_before_tiling() -> None:
    """Regression: raw tiling of a 2048x2048 image over-counts by 3.7x."""
    assert ex.calculate_image_tokens(2048, 2048, "high") == 765
    assert ex.calculate_image_tokens(4096, 2048, "high") == 1105
    assert ex.calculate_image_tokens(10000, 10000, "high") == 765
