"""Appendix F interview drill: a token-bucket rate limiter (pure arithmetic).

The region below is the snippet shown in the book.
"""

# region token-bucket
from typing import TypedDict


class Bucket(TypedDict):
    tokens: float
    last_ms: float


def allow(now_ms: float, rate_per_sec: float, capacity: float, state: Bucket) -> bool:
    elapsed: float = max(0.0, (now_ms - state["last_ms"]) / 1000)
    state["tokens"] = min(capacity, state["tokens"] + elapsed * rate_per_sec)
    state["last_ms"] = now_ms
    if state["tokens"] < 1:
        return False
    state["tokens"] -= 1
    return True
# endregion token-bucket
