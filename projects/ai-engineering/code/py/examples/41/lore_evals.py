"""Chapter 41 example: measuring Lore the way v5 does.

1. Retrieval: recall@3 and MRR from the shared metrics layer, on a held-out set.
2. The agent: pass@1 against pass^k over recorded trials, with a Wilson interval.
3. Triage of bad answers: which half failed (retrieval, the handed context, generation).
4. Drift: the mean of a recent window against a baseline, with a threshold.

The rankings, the trial outcomes and the answers are EXAMPLE data written for this book;
every number printed is computed from them here. No model runs.
Run: python examples/41/lore_evals.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.metrics import meanReciprocalRank, recallAtKFromLists

# region retrieval
# Held-out questions: what the retriever returned, and what a person marked relevant.
HELD_OUT = [
    {"q": "restart the pager", "ranked": ["sre-01", "sre-04", "sre-02"], "relevant": ["sre-01"]},
    {"q": "deploy freeze", "ranked": ["sre-04", "sre-02", "sre-01"], "relevant": ["sre-02"]},
    {"q": "who is on call", "ranked": ["sre-02", "sre-01", "sre-09"], "relevant": ["sre-04"]},
    {"q": "credential rotation", "ranked": ["sre-03", "sre-01", "sre-04"], "relevant": ["sre-03"]},
    {"q": "batch size limit", "ranked": ["ing-01", "ing-02", "sre-01"], "relevant": ["ing-02", "ing-01"]},
]  # fmt: skip
# endregion retrieval

# region reliability
# Four recorded runs of each agent task: did the turn end with the right action?
TRIALS = {
    "restart auth-service": [True, True, True, True],
    "file a follow-up ticket": [True, True, False, True],
    "find the deploy freeze": [True, True, True, True],
    "rotate nothing (refuse)": [True, False, True, False],
    "summarise the incident": [True, True, True, True],
    "check p99 before acting": [False, True, True, True],
}


def pass_at_1(cases: list[list[bool]]) -> float:
    """pass@1: the share of all trials that succeeded."""
    trials = [t for case in cases for t in case]
    return sum(trials) / len(trials)


def pass_hat_k(cases: list[list[bool]], k: int) -> float:
    """pass^k as tau-bench estimates it: for a task with c successes in n trials, the
    chance that k trials drawn from them all succeeded, C(c, k) / C(n, k); averaged over
    tasks. It does not depend on the order the trials ran in."""
    total = 0.0
    for case in cases:
        total += math.comb(sum(case), k) / math.comb(len(case), k)
    return total / len(cases)


def wilson(s: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """The 95% Wilson score interval for s successes in n trials."""
    p = s / n
    centre = p + z * z / (2 * n)
    margin = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    denominator = 1 + z * z / n
    return (centre - margin) / denominator, (centre + margin) / denominator


# endregion reliability


# region triage
def triage(c: dict[str, Any]) -> str:
    """Which half of the pipeline to fix: read the trace from the end backwards."""
    if c["expected"] in c["answer"]:
        return "ok"
    if c["relevant"] not in c["retrieved"]:
        return "retrieval_miss"
    if c["expected"] not in c["handed"]:
        return "context_lost"
    return "generation"


BAD_ANSWERS = [
    {"id": "INC-402", "expected": "200", "retrieved": ["ing-02"], "relevant": "ing-02", "handed": "batches are capped at 200 records", "answer": "The batch size is 500 records."},
    {"id": "INC-417", "expected": "Friday noon", "retrieved": ["sre-04"], "relevant": "sre-02", "handed": "The pager rota lives in the on-call sheet", "answer": "There is no freeze."},
    {"id": "INC-420", "expected": "1000 ms", "retrieved": ["sre-12"], "relevant": "sre-12", "handed": "Restart auth-service when p99", "answer": "Restart when it is slow."},
    {"id": "INC-431", "expected": "on-call sheet", "retrieved": ["sre-04"], "relevant": "sre-04", "handed": "The pager rota lives in the on-call sheet", "answer": "It is in the on-call sheet."},
]  # fmt: skip
# endregion triage


# region drift
def drift(baseline: float, recent: list[float], threshold: float) -> dict[str, Any]:
    mean = sum(recent) / len(recent)
    drop = (baseline - mean) / baseline  # negative when it got better
    return {"mean": mean, "drop": drop, "alert": drop >= threshold}


# endregion drift


def main() -> None:
    print("1. Retrieval on 5 held-out questions")
    ranked = [h["ranked"] for h in HELD_OUT]
    relevant = [h["relevant"] for h in HELD_OUT]
    r1 = recallAtKFromLists(ranked, relevant, 1)
    r3 = recallAtKFromLists(ranked, relevant, 3)
    print(f"   recall@1 {r1:.3f}   recall@3 {r3:.3f}")
    queries = [{"ranked": h["ranked"], "relevant": h["relevant"]} for h in HELD_OUT]
    print(f"   MRR {meanReciprocalRank(queries):.3f}")
    for h in HELD_OUT:
        first = next((i for i, d in enumerate(h["ranked"]) if d in h["relevant"]), -1)
        where = "none" if first < 0 else str(first + 1)
        print(f"   {h['q']:<22} first relevant at {where}")

    print("\n2. The agent over 6 tasks x 4 recorded trials")
    cases = list(TRIALS.values())
    successes = sum(t for case in cases for t in case)
    low, high = wilson(successes, 24)
    print(
        f"   pass@1 {pass_at_1(cases):.3f} ({successes}/24), 95% Wilson [{low:.3f}, {high:.3f}]"
    )
    for k in (1, 2, 4):
        print(f"   pass^{k} {pass_hat_k(cases, k):.3f}")
    flaky = [name for name, t in TRIALS.items() if not all(t)]
    print(f"   flaky tasks: {'; '.join(flaky)}")

    print("\n3. Which half failed")
    for c in BAD_ANSWERS:
        print(f"   {c['id']}: {triage(c)}")

    print("\n4. Drift of recall@3 (baseline 0.92, alert at a 15% drop)")
    windows = {
        "last week": [0.94, 0.9, 0.92, 0.93],
        "this week": [0.8, 0.74, 0.7, 0.72],
    }
    for name, recent in windows.items():
        d = drift(0.92, recent, 0.15)
        alert = "true" if d["alert"] else "false"
        print(
            f"   {name:<10} mean {d['mean']:.3f}, drop {d['drop'] * 100:.1f}%, alert {alert}"
        )


if __name__ == "__main__":
    main()
