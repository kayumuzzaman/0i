"""Chapter 28's KV-cache example: how much memory a conversation holds, and who it crowds out.

A decoder keeps, for every token it has seen, one key and one value vector per
layer and per key/value head. That is the KV cache, and its size per token is

    2 (K and V) x layers x kv_heads x head_dim x bytes per number

The shapes are those of two real models, from their ``config.json`` files
(checked 27 December 2026): Qwen2.5-0.5B-Instruct (24 layers, 2 key/value
heads of 64) and Qwen2.5-7B-Instruct (28 layers, 4 key/value heads of 128,
7.61B parameters). The request lengths and the 24 GB GPU are EXAMPLE values,
and no GPU is used: the example counts bytes.

Run it with ``uv run python examples/28/kv_cache.py``. The output is recorded
in ``kv_cache.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import math

GB = 1e9


# region bytes
def kv_bytes_per_token(layers: int, kv_heads: int, head_dim: int, bytes_per_number: float) -> float:
    return 2 * layers * kv_heads * head_dim * bytes_per_number
# endregion bytes


def main() -> None:
    small = kv_bytes_per_token(24, 2, 64, 2)
    big = kv_bytes_per_token(28, 4, 128, 2)
    no_gqa = kv_bytes_per_token(28, 28, 128, 2)
    print("KV cache per token, bf16 (2 bytes a number)")
    print(f"  Qwen2.5-0.5B (24 layers, 2 KV heads of 64):  {small:>9,.0f} bytes")
    print(f"  Qwen2.5-7B   (28 layers, 4 KV heads of 128): {big:>9,.0f} bytes")
    print(f"  the 7B shape with 28 KV heads, no GQA:       {no_gqa:>9,.0f} bytes ({no_gqa / big:.0f}x)")
    print()

    print("One 32,768-token conversation on the 7B model")
    print(f"  {big * 32768 / GB:.2f} GB of cache, against {7.61e9 * 2 / GB:.2f} GB of bf16 weights")
    print()

    # region budget
    gpu = 24e9
    weights = 7.61e9 * 2
    reserve = 0.10 * gpu  # left free for activations and the runtime (EXAMPLE)
    budget = gpu - weights - reserve
    print("A 24 GB GPU serving the 7B model in bf16 (EXAMPLE budget)")
    print(f"  weights {weights / GB:.2f} GB, kept free {reserve / GB:.2f} GB, left for the cache {budget / GB:.2f} GB")
    for label, per_number in (("bf16 cache", 2), ("fp8 cache", 1)):
        tokens = budget / kv_bytes_per_token(28, 4, 128, per_number)
        print(f"  {label}: {tokens:,.0f} tokens, {math.floor(tokens / 4096)} conversations of 4,096 tokens at once")
    # endregion budget
    print()

    # region paging
    lengths = [310, 1200, 4096, 95, 2500, 700, 1830, 40]  # EXAMPLE request lengths
    max_len, block = 4096, 16
    reserved = len(lengths) * max_len
    paged = sum(math.ceil(n / block) * block for n in lengths)
    used = sum(lengths)
    print(f"Eight requests, {used:,} tokens in all, on the 7B model")
    for label, slots in ((f"reserve {max_len:,} tokens each", reserved), (f"pages of {block} tokens on demand", paged)):
        print(f"  {label + ':':<31} {slots:>6,} token slots, {slots * big / GB:.3f} GB, "
              f"{100 * (slots - used) / slots:.1f}% unused")
    # endregion paging


if __name__ == "__main__":
    main()
