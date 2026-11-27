"""Replay the Lab 08 fixture: every effort level, then the router. Offline only."""

import sys
from typing import Any

from recordings import EFFORTS, EXAMPLE_PRICE, PROVENANCE, QUESTIONS

if sys.argv[1:] not in [[], ["--solution"]]:
    raise SystemExit("usage: run.py [--solution]")
if "--solution" in sys.argv:
    from solution.index import compare_reasoning, route_effort
else:
    from starter.index import compare_reasoning, route_effort

rows: list[Any] = compare_reasoning(QUESTIONS, EFFORTS, EXAMPLE_PRICE)  # type: ignore[arg-type]
# The router's per-request estimates come from the comparison you just ran.
estimates = {
    r["effort"]: {
        "cost_usd": r["cost_usd"] / r["total"],
        "latency_ms": r["mean_latency_ms"],
    }
    for r in rows
}
policy: Any = {
    "thresholds": {"low": 0.2, "medium": 0.5, "high": 0.8},
    "multi_step": 3,
    "max_cost_usd": 0.05,
    "max_latency_ms": 10_000,
    "estimates": estimates,
}

routes = [route_effort(q, policy) for q in QUESTIONS]  # type: ignore[arg-type]
routed: list[Any] = [
    compare_reasoning([q], [e], EXAMPLE_PRICE)[0]  # type: ignore[list-item]
    for q, e in zip(QUESTIONS, routes, strict=True)
]


def line(label: str, correct: int, cost: float, latency: float, tokens: int) -> str:
    return (
        f"{label:<7} {f'{correct}/{len(QUESTIONS)}':<8} {f'{cost:.5f}':<11}"
        f" {f'{latency:.0f} ms':<11} {tokens}"
    )


print(PROVENANCE)
print("effort  correct  cost (USD)  mean delay  reasoning tokens")
for r in rows:
    print(
        line(
            r["effort"],
            r["correct"],
            r["cost_usd"],
            r["mean_latency_ms"],
            r["reasoning_tokens"],
        )
    )
print(
    line(
        "router",
        sum(r["correct"] for r in routed),
        sum(r["cost_usd"] for r in routed),
        sum(r["mean_latency_ms"] for r in routed) / len(QUESTIONS),
        sum(r["reasoning_tokens"] for r in routed),
    )
)
print(
    "routes: "
    + " ".join(f"{q['id']}={e}" for q, e in zip(QUESTIONS, routes, strict=True))
)
