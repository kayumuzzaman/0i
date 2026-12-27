"""Exercise 30.1 Solution: pass@k vs pass^k Statistical Reliability Calculator."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class ReliabilityResult:
    p: float
    k: int
    pass_at_k: float
    pass_power_k: float
    is_deceptively_reliable: bool


def calculate_pass_reliability(outcomes: list[bool], k: int) -> ReliabilityResult:
    if not outcomes or k <= 0:
        return ReliabilityResult(
            p=0.0, k=k, pass_at_k=0.0, pass_power_k=0.0, is_deceptively_reliable=False
        )

    success_count = sum(1 for o in outcomes if o)
    p = success_count / len(outcomes)

    pass_at_k = 1.0 - ((1.0 - p) ** k)
    pass_power_k = p**k  # predicted from p: assumes independent attempts

    is_deceptively_reliable = pass_at_k >= 0.9 and pass_power_k < 0.5

    return ReliabilityResult(
        p=round(p, 2),
        k=k,
        pass_at_k=round(pass_at_k, 2),
        pass_power_k=round(pass_power_k, 2),
        is_deceptively_reliable=is_deceptively_reliable,
    )
