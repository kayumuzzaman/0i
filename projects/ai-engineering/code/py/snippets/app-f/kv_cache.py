"""Appendix F interview drill: one KV-cache decode step.

The region below is the snippet shown in the book; it is kept in sync with the
page, and the test imports the function from this file.
"""

# region kv-cache
import math
from collections.abc import Sequence
from typing import TypedDict


class KvCache(TypedDict):
    k: list[list[float]]
    v: list[list[float]]


def decode_step(q: Sequence[float], k: Sequence[float], v: Sequence[float], cache: KvCache) -> list[float]:
    cache["k"].append(list(k))
    cache["v"].append(list(v))
    scale = math.sqrt(len(q))
    scores = [sum(x * y for x, y in zip(key, q)) / scale for key in cache["k"]]
    m = max(scores)
    weights = [math.exp(s - m) for s in scores]
    total = sum(weights)
    return [sum(w * row[d] for w, row in zip(weights, cache["v"])) / total for d in range(len(v))]
# endregion kv-cache
