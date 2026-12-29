"""Exercise 30.1 Starter: measure pass@k and pass^k from repeated trials.

Each task was run n times. For a task with c successes out of n trials:

* pass@k is the chance that at least one of k trials drawn from the n passes:
  1 - C(n - c, k) / C(n, k) (Chen et al., 2021);
* pass^k is the chance that all k drawn trials pass: C(c, k) / C(n, k)
  (Yao et al., 2024, tau-bench).

Both are averaged over tasks. The prediction from a pooled pass rate, p^k, is
kept for comparison: it ignores that failures cluster on some tasks.
"""

from __future__ import annotations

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
    # TODO: average the two estimators over tasks; refuse a task with fewer than k trials.
    flat = [x for task in trials for x in task]
    p = sum(flat) / len(flat) if flat else 0.0
    return Reliability(k=k, pooled_p=p, pass_at_k=1 - (1 - p) ** k, pass_hat_k=p**k, predicted_pass_hat_k=p**k)
