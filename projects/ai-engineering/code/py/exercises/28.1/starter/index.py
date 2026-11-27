"""Exercise 28.1: KV Cache Memory Calculator Starter."""

from __future__ import annotations

from typing import Any


def calculate_kv_cache_memory_gb(
    config_or_layers: Any,
    num_kv_heads: int | None = None,
    head_dim: int | None = None,
    seq_len: int | None = None,
    bytes_per_elem: int = 2,
    batch_size: int = 1,
) -> float:
    # Exercise 28.1: Return KV cache memory footprint in gigabytes
    return 0.0


calculateKvCacheMemoryGb = calculate_kv_cache_memory_gb
