"""Chapter 35: an eval gate in front of a release.

A release here is a pinned model id plus a prompt version plus settings
(see config_check.py). Before any user sees a candidate release, it runs
the same frozen eval set as the release in production, and a gate
decides: PROMOTE (go to the canary) or HOLD (with the reasons).

The gate reads four things:

1. Paired results. Both releases answered the same 40 cases, so the
   honest comparison is case by case: how many cases the candidate fixed
   (wins) and how many it broke (losses). An exact sign test on those
   discordant pairs says how surprising the split would be if the two
   releases were equally good.
2. Slices. An overall gain can hide a slice that got worse. Any slice
   that drops by more than the allowed amount holds the release.
3. Latency: p95 over the eval run against the budget.
4. Cost per 1,000 requests against the budget.

The pass/fail strings, latencies and costs are EXAMPLE data written for
the book, not a measurement of a real model. The TypeScript twin,
release_gate.ts, prints the same.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import comb


@dataclass(frozen=True)
class EvalRun:
    release: str
    # One string per slice, one character per case: P passed, F failed.
    results: dict[str, str]
    latency_ms: list[int]
    cost_per_1k_usd: float


@dataclass(frozen=True)
class GatePolicy:
    min_cases: int = 40
    max_overall_drop: float = 0.0  # the candidate may not be worse overall
    max_slice_drop: float = 0.10  # no slice may lose more than 10 points
    p95_budget_ms: int = 2500
    cost_budget_per_1k_usd: float = 8.00


def pass_rate(s: str) -> float:
    return s.count("P") / len(s)


def p95(values: list[int]) -> int:
    """Nearest-rank 95th percentile."""
    ordered = sorted(values)
    rank = -(-95 * len(ordered) // 100)  # ceiling of 0.95 * n
    return ordered[rank - 1]


def sign_test(wins: int, losses: int) -> float:
    """Two-sided exact sign test on the discordant pairs."""
    n = wins + losses
    if n == 0:
        return 1.0
    k = min(wins, losses)
    tail = sum(comb(n, i) for i in range(k + 1)) / 2**n
    return min(1.0, 2 * tail)


def latencies(base: int, spread: int, n: int, step: int) -> list[int]:
    """Deterministic EXAMPLE latencies: base plus a repeating spread."""
    return [base + (i * step) % spread for i in range(n)]


def gate(baseline: EvalRun, candidate: EvalRun, policy: GatePolicy) -> list[str]:
    print(f"-- {candidate.release} against {baseline.release}")
    reasons: list[str] = []
    base_all = "".join(baseline.results[s] for s in baseline.results)
    cand_all = "".join(candidate.results[s] for s in baseline.results)
    n = len(base_all)
    if n < policy.min_cases:
        reasons.append(f"only {n} cases; the gate needs {policy.min_cases}")
    wins = sum(1 for b, c in zip(base_all, cand_all) if b == "F" and c == "P")
    losses = sum(1 for b, c in zip(base_all, cand_all) if b == "P" and c == "F")
    base_rate, cand_rate = pass_rate(base_all), pass_rate(cand_all)
    print(
        f"overall: {base_all.count('P')}/{n} -> {cand_all.count('P')}/{n} "
        f"({base_rate:.3f} -> {cand_rate:.3f}); fixed {wins}, broke {losses}, "
        f"sign test p = {sign_test(wins, losses):.4f}"
    )
    if cand_rate < base_rate - policy.max_overall_drop:
        reasons.append(f"overall pass rate fell from {base_rate:.3f} to {cand_rate:.3f}")
    for name, base_s in baseline.results.items():
        cand_s = candidate.results[name]
        drop = pass_rate(base_s) - pass_rate(cand_s)
        mark = "  <- regression" if drop > policy.max_slice_drop else ""
        print(
            f"  slice {name:<16} {base_s.count('P'):>2}/{len(base_s)} -> "
            f"{cand_s.count('P'):>2}/{len(cand_s)}{mark}"
        )
        if drop > policy.max_slice_drop:
            reasons.append(f"slice {name} dropped {drop * 100:.1f} points")
    base_p95, cand_p95 = p95(baseline.latency_ms), p95(candidate.latency_ms)
    print(f"p95 latency: {base_p95} ms -> {cand_p95} ms (budget {policy.p95_budget_ms} ms)")
    if cand_p95 > policy.p95_budget_ms:
        reasons.append(f"p95 latency {cand_p95} ms is over the {policy.p95_budget_ms} ms budget")
    print(
        f"cost per 1k requests: ${baseline.cost_per_1k_usd:.2f} -> "
        f"${candidate.cost_per_1k_usd:.2f} (budget ${policy.cost_budget_per_1k_usd:.2f})"
    )
    if candidate.cost_per_1k_usd > policy.cost_budget_per_1k_usd:
        reasons.append("cost per 1k requests is over budget")
    print("decision: PROMOTE to canary" if not reasons else "decision: HOLD")
    for reason in reasons:
        print(f"  - {reason}")
    return reasons


def main() -> None:
    policy = GatePolicy()
    baseline = EvalRun(
        release="v3.2.0 on model A",
        results={
            "bug": "PPPPPPPPPPFF",
            "question": "PPPPPPPPPFFF",
            "feature-request": "PPPPPPPPFF",
            "billing": "PPPPPF",
        },
        latency_ms=latencies(900, 1400, 40, 37),
        cost_per_1k_usd=6.40,
    )
    new_prompt = EvalRun(
        release="v3.3.0 on model A",
        results={
            "bug": "PPPPPPPFPPPP",
            "question": "PPPPPPPPPPPF",
            "feature-request": "PPPPPPPPPF",
            "billing": "PPPPPF",
        },
        latency_ms=latencies(950, 1400, 40, 37),
        cost_per_1k_usd=6.90,
    )
    cheaper_model = EvalRun(
        release="v3.2.0 on model B",
        results={
            "bug": "PPPPPPPPPPPP",
            "question": "PPPPPPPPPPPF",
            "feature-request": "PPPPPPPPPF",
            "billing": "PPPFFF",
        },
        latency_ms=latencies(500, 900, 40, 37),
        cost_per_1k_usd=1.90,
    )
    slow_model = EvalRun(
        release="v3.2.0 on model C",
        results={
            "bug": "PPPPPPPPPPPF",
            "question": "PPPPPPPPPPFF",
            "feature-request": "PPPPPPPPPF",
            "billing": "PPPPPF",
        },
        latency_ms=latencies(1600, 1500, 40, 37),
        cost_per_1k_usd=14.20,
    )
    print("=== Chapter 35: the eval gate (EXAMPLE results, 40 frozen cases) ===")
    for candidate in (new_prompt, cheaper_model, slow_model):
        gate(baseline, candidate, policy)
    print("=== what 40 cases can and cannot tell you ===")
    for wins, losses in ((2, 0), (5, 1), (10, 2)):
        print(f"fixed {wins:>2}, broke {losses}: p = {sign_test(wins, losses):.4f}")


if __name__ == "__main__":
    main()
