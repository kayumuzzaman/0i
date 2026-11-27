"""Tests for Exercise 28.1: KV Cache Memory Calculator."""

from __future__ import annotations

import math

from bookrun.target import load

ex = load("index")


def test_calculates_single_sequence_memory_for_standard_8b_model_with_gqa() -> None:
    gb = ex.calculate_kv_cache_memory_gb({
        "numLayers": 32,
        "numKvHeads": 8,
        "headDim": 128,
        "seqLen": 4096,
        "bytesPerElem": 2,
        "batchSize": 1,
    })
    assert math.isclose(gb, 0.536870912, rel_tol=1e-6)


def test_scales_linearly_with_batch_size_and_sequence_length() -> None:
    batch_gb = ex.calculate_kv_cache_memory_gb({
        "numLayers": 32,
        "numKvHeads": 8,
        "headDim": 128,
        "seqLen": 4096,
        "bytesPerElem": 2,
        "batchSize": 16,
    })
    assert math.isclose(batch_gb, 0.536870912 * 16, rel_tol=1e-5)

    pos_gb = ex.calculate_kv_cache_memory_gb(32, 8, 128, 8192, 2, 32)
    assert math.isclose(pos_gb, 34.359738368, rel_tol=1e-5)


def test_handles_fp8_quantization_reduction() -> None:
    fp8_gb = ex.calculate_kv_cache_memory_gb({
        "numLayers": 32,
        "numKvHeads": 8,
        "headDim": 128,
        "seqLen": 4096,
        "bytesPerElem": 1,
        "batchSize": 1,
    })
    assert math.isclose(fp8_gb, 0.536870912 / 2, rel_tol=1e-6)
