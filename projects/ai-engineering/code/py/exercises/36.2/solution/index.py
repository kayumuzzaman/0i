"""Exercise 36.2 solution: choose a review threshold you can defend.

Drafts at or above the threshold are sent without review; the rest go to a
person. Pick the lowest threshold whose sent drafts are correct often enough,
judged by the lower end of the 95% Wilson interval rather than by the raw
share, and only when enough drafts are sent for the estimate to mean
anything.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import sqrt


@dataclass(frozen=True)
class ThresholdChoice:
    threshold: float
    sent: int
    correct: int
    lower_bound: float
    review_share: float


def wilson_lower(successes: int, n: int, z: float = 1.96) -> float:
    if n == 0:
        return 0.0
    p = successes / n
    centre = p + z * z / (2 * n)
    margin = z * sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return (centre - margin) / (1 + z * z / n)


def choose_threshold(
    drafts: list[tuple[float, bool]], target: float, min_sent: int
) -> ThresholdChoice | None:
    """Try every distinct score as a threshold, lowest first."""
    for t in sorted({score for score, _ in drafts}):
        sent = [ok for score, ok in drafts if score >= t]
        if len(sent) < min_sent:
            break  # higher thresholds only send fewer drafts
        correct = sum(sent)
        lower = wilson_lower(correct, len(sent))
        if lower >= target:
            return ThresholdChoice(t, len(sent), correct, lower, 1 - len(sent) / len(drafts))
    return None
