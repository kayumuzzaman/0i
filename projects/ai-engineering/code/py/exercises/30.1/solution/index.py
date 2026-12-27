"""Exercise 30.1 Solution: measure pass@k and pass^k from repeated trials.

Each task was run n times. For a task with c successes out of n trials:

* pass@k is the chance that at least one of k trials drawn from the n passes:
  1 - C(n - c, k) / C(n, k) (Chen et al., 2021);
* pass^k is the chance that all k drawn trials pass: C(c, k) / C(n, k)
  (Yao et al., 2024, tau-bench).

Both are averaged over tasks. The prediction from a pooled pass rate, p^k, is
kept for comparison: it ignores that failures cluster on some tasks.
"""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass
class Reliability:
    k: int
    pooled_p: float
    pass_at_k: float
    pass_hat_k: float
    predicted_pass_hat_k: float


def measure_reliability(trials: list[list[bool]], k: int) -> Reliability:
    """trials[t] holds the outcomes of every recorded trial of task t."""
    if not trials:
        raise ValueError("no tasks")
    if k < 1:
        raise ValueError("k must be a positive integer")
    at_k = hat_k = 0.0
    passed = runs = 0
    for task in trials:
        n = len(task)
        if n < k:
            raise ValueError(f"a task has {n} trials; pass^{k} needs at least {k}")
        c = sum(task)
        at_k += 1 - math.comb(n - c, k) / math.comb(n, k)
        hat_k += math.comb(c, k) / math.comb(n, k)
        passed += c
        runs += n
    pooled = passed / runs
    return Reliability(
        k=k,
        pooled_p=pooled,
        pass_at_k=at_k / len(trials),
        pass_hat_k=hat_k / len(trials),
        predicted_pass_hat_k=pooled**k,
    )
