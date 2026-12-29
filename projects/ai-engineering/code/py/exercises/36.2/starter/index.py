"""Exercise 36.2 starter: choose a review threshold you can defend.

Drafts at or above the threshold are sent without review; the rest go to a
person. Implement:

- ``wilson_lower(successes, n)``: the lower end of the 95% Wilson score
  interval (z = 1.96); 0.0 when ``n`` is 0.
- ``choose_threshold(drafts, target, min_sent)``: try every distinct score
  in ``drafts`` as a threshold, lowest first. Return the first one where at
  least ``min_sent`` drafts are sent and the Wilson lower bound of their
  share correct is at least ``target``; ``None`` if there is none.
  ``review_share`` is the share of all drafts that go to a person.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ThresholdChoice:
    threshold: float
    sent: int
    correct: int
    lower_bound: float
    review_share: float


def wilson_lower(successes: int, n: int, z: float = 1.96) -> float:
    # TODO: the Wilson score interval's lower end.
    return successes / n if n else 0.0


def choose_threshold(
    drafts: list[tuple[float, bool]], target: float, min_sent: int
) -> ThresholdChoice | None:
    # TODO: lowest threshold whose sent drafts pass on the lower bound.
    return None
