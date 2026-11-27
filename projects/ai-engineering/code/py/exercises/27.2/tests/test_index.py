"""Tests for Exercise 27.2: LoRA Parameter Calculator."""

from __future__ import annotations

import math

import pytest

from bookrun.target import load

ex = load("index")


def test_calculates_lora_parameters_for_4096_hidden_dim_with_rank_16() -> None:
    stats = ex.compute_lora_stats({
        "dIn": 4096,
        "dOut": 4096,
        "r": 16,
        "alpha": 32,
    })

    assert stats["base_params"] == 16777216
    assert stats["adapter_params"] == 131072
    assert math.isclose(float(stats["param_reduction_percent"]), 99.21875, rel_tol=1e-4)
    assert math.isclose(float(stats["scaling_factor"]), 2.0, rel_tol=1e-4)


def test_handles_multiple_target_modules() -> None:
    stats = ex.compute_lora_stats({
        "dIn": 2048,
        "dOut": 2048,
        "r": 8,
        "alpha": 16,
        "targetModules": 4,
    })

    assert stats["base_params"] == 2048 * 2048 * 4
    assert stats["adapter_params"] == (2048 * 8 + 8 * 2048) * 4
    assert math.isclose(float(stats["scaling_factor"]), 2.0, rel_tol=1e-4)


def test_rejects_non_positive_dimensions_or_rank() -> None:
    with pytest.raises(ValueError):
        ex.compute_lora_stats({"dIn": -10, "dOut": 100, "r": 8, "alpha": 16})
