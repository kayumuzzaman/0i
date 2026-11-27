"""Tests for Exercise 28.3: Roofline Model Arithmetic Intensity."""

from __future__ import annotations

import math

import pytest

from bookrun.target import load

ex = load("index")


H100_GPU = {
    "peakTflops": 989.0,
    "memoryBandwidthGbPerSec": 3350.0,
}


def test_classifies_decode_phase_as_memory_bound() -> None:
    decode_workload = {
        "totalFlops": 16e9,
        "totalBytes": 16e9,
    }

    res = ex.analyze_roofline(H100_GPU, decode_workload)
    assert math.isclose(float(res["arithmeticIntensity"]), 1.0, rel_tol=1e-5)
    assert math.isclose(float(res["ridgePointIntensity"]), 295.22, abs_tol=0.1)
    assert res["bound"] == "memory-bound"
    assert math.isclose(float(res["achievableTflops"]), 3.35, abs_tol=0.01)
    assert math.isclose(float(res["efficiencyPercent"]), (3.35 / 989.0) * 100.0, rel_tol=1e-2)


def test_classifies_large_prompt_prefill_as_compute_bound() -> None:
    prefill_workload = {
        "totalFlops": 6.5536e13,
        "totalBytes": 1.6e10,
    }

    res = ex.analyze_roofline(H100_GPU, prefill_workload)
    assert float(res["arithmeticIntensity"]) > float(res["ridgePointIntensity"])
    assert res["bound"] == "compute-bound"
    assert math.isclose(float(res["achievableTflops"]), 989.0, rel_tol=1e-5)
    assert math.isclose(float(res["efficiencyPercent"]), 100.0, rel_tol=1e-5)


def test_throws_for_non_positive_gpu_specs() -> None:
    with pytest.raises(ValueError):
        ex.analyze_roofline({"peakTflops": -1, "memoryBandwidthGbPerSec": 100}, {"totalFlops": 10, "totalBytes": 10})
