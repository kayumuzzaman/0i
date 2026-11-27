"""Exercise 28.1: KV Cache Memory Calculator Solution."""

from __future__ import annotations

from typing import Any, cast


def calculate_kv_cache_memory_gb(
    config_or_layers: Any,
    num_kv_heads: int | None = None,
    head_dim: int | None = None,
    seq_len: int | None = None,
    bytes_per_elem: int = 2,
    batch_size: int = 1,
) -> float:
    """Calculates KV cache memory in gigabytes:

    2 * num_layers * num_kv_heads * head_dim * seq_len * bytes_per_elem * batch_size / 1e9
    """
    if isinstance(config_or_layers, dict):
        d: dict[str, Any] = cast(dict[str, Any], config_or_layers)
        layers = int(d.get("numLayers") or d.get("num_layers") or 0)
        kv_heads = int(d.get("numKvHeads") or d.get("num_kv_heads") or 0)
        dim = int(d.get("headDim") or d.get("head_dim") or 0)
        length = int(d.get("seqLen") or d.get("seq_len") or 0)
        bpe = int(d.get("bytesPerElem") or d.get("bytes_per_elem") or 2)
        bs = int(d.get("batchSize") or d.get("batch_size") or 1)
        return float(2 * layers * kv_heads * dim * length * bpe * bs) / 1e9

    layers = int(config_or_layers)
    kv_heads = num_kv_heads if num_kv_heads is not None else 0
    dim = head_dim if head_dim is not None else 0
    length = seq_len if seq_len is not None else 0
    return float(2 * layers * kv_heads * dim * length * bytes_per_elem * batch_size) / 1e9


calculateKvCacheMemoryGb = calculate_kv_cache_memory_gb
