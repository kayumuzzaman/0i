"""Exercise 30.1 Starter: pass@k vs pass^k Statistical Reliability Calculator."""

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
    # TODO: Calculate pass@k and pass^k
    return ReliabilityResult(
        p=0.0, k=k, pass_at_k=0.0, pass_power_k=0.0, is_deceptively_reliable=False
    )
