"""Chapter 34: percentiles, a latency budget and a capacity estimate.

The latencies are EXAMPLE data drawn from a seeded generator (mulberry32, the same
in both languages), not measurements of any provider. The budget's model speeds are
assumptions written down as such. Prints the same lines as latency.ts.
"""

from __future__ import annotations

import math
import sys
from collections.abc import Callable

M32 = 0xFFFFFFFF


# region percentiles
def mulberry32(seed: int) -> Callable[[], float]:
    """A small seeded generator, so both language tracks draw the same numbers."""
    a = seed & M32

    def imul(x: int, y: int) -> int:
        return (x * y) & M32

    def nxt() -> float:
        nonlocal a
        a = (a + 0x6D2B79F5) & M32
        t = a
        t = imul(t ^ (t >> 15), t | 1)
        t ^= (t + imul(t ^ (t >> 7), t | 61)) & M32
        return ((t ^ (t >> 14)) & M32) / 4294967296

    return nxt


def percentile(sorted_xs: list[int], p: float) -> int:
    """Nearest-rank percentile: the smallest value with at least p% of samples at or below it."""
    rank = math.ceil(p / 100 * len(sorted_xs))
    return sorted_xs[max(0, rank - 1)]


def sample_latencies(n: int, seed: int) -> list[int]:
    rand = mulberry32(seed)
    out: list[int] = []
    for _ in range(n):
        slow = rand() < 0.08  # a request that waited in the provider's queue
        out.append(
            1500 + math.floor(3500 * rand()) if slow else 350 + math.floor(450 * rand())
        )
    return out


def percentile_demo() -> list[str]:
    xs = sorted(sample_latencies(1000, 34))
    mean = sum(xs) / len(xs)
    return [
        (
            f"1000 requests: mean {mean:.0f} ms, p50 {percentile(xs, 50)} ms, p95 {percentile(xs, 95)} ms, "
            f"p99 {percentile(xs, 99)} ms, max {xs[-1]} ms"
        ),
        f"requests slower than 1500 ms: {sum(1 for x in xs if x > 1500)}",
    ]


# endregion percentiles


# region budget
def budget_demo() -> list[str]:
    # p95 of each stage before the first token (EXAMPLE numbers for Lore).
    before_first_token = [
        ("gateway and auth", 30),
        ("retrieval", 120),
        ("rerank", 90),
        ("prompt build", 10),
        ("model time to first token", 900),  # assumed, not measured
    ]
    ttft = sum(ms for _, ms in before_first_token)
    out = [f"  {name:<27} {ms:>5} ms" for name, ms in before_first_token]
    out.append(
        f"  {'time to first token':<27} {ttft:>5} ms  (budget 1500: {'ok' if ttft <= 1500 else 'over'})"
    )
    for label, tokens, per_second in (
        ("350 tokens at 60 tokens/s", 350, 60),
        ("250 tokens at 60 tokens/s", 250, 60),
        ("350 tokens at 150 tokens/s", 350, 150),
    ):
        total = ttft + round(1000 * tokens / per_second)
        out.append(
            f"  full answer, {label:<26} {total:>5} ms  (budget 6000: {'ok' if total <= 6000 else 'over'})"
        )
    return out


# endregion budget


# region capacity
def capacity_demo() -> list[str]:
    per_second = 5  # peak requests a second (EXAMPLE)
    mean_seconds = 3.0  # mean time a request is in flight
    input_tokens, output_tokens = 6_500, 350
    concurrency = per_second * mean_seconds  # Little's law: L = lambda x W
    per_minute = per_second * 60
    return [
        f"in flight at peak (Little's law): {per_second}/s x {mean_seconds:.1f} s = {concurrency:.0f} requests",
        f"input tokens a minute:  {per_minute * input_tokens:,}",
        f"output tokens a minute: {per_minute * output_tokens:,}",
    ]


# endregion capacity

SECTIONS = {
    "percentiles": ("Why the mean hides the tail", percentile_demo),
    "budget": ("A latency budget for one Lore answer", budget_demo),
    "capacity": ("Capacity at peak", capacity_demo),
}

if __name__ == "__main__":
    wanted = sys.argv[1:2] or list(SECTIONS)
    for i, key in enumerate(wanted):
        title, demo = SECTIONS[key]
        print(f"{chr(10) if i else ''}== {title} ==")
        for line in demo():
            print(line)
