"""Exercise 10.3, the reference solution: self-consistency."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any


def self_consistency(samples: Sequence[str]) -> dict[str, Any]:
    """The majority answer of a set of samples, and how many votes it got."""
    if not samples:
        return {"answer": "", "votes": 0, "samples": 0}
    counts: dict[str, int] = {}
    # A dict preserves insertion order, so the first answer to reach a count wins a tie.
    for sample in samples:
        counts[sample] = counts.get(sample, 0) + 1
    answer = samples[0]
    votes = 0
    for candidate, count in counts.items():
        if count > votes:
            answer = candidate
            votes = count
    return {"answer": answer, "votes": votes, "samples": len(samples)}


def agreement_rate(samples: Sequence[str]) -> float:
    """The share of samples that carry the majority answer, from 0 to 1."""
    result = self_consistency(samples)
    total = result["samples"]
    return 0 if total == 0 else result["votes"] / total


def compare(samples: Sequence[str], correct: str) -> dict[str, Any]:
    """Self-consistency next to the accuracy of one sample."""
    result = self_consistency(samples)
    answer = result["answer"]
    first = samples[0] if samples else ""
    return {
        "answer": answer,
        "agreement": agreement_rate(samples),
        "singleAccuracy": 0 if not samples else (1 if first == correct else 0),
        "majorityAccuracy": 0 if answer == "" else (1 if answer == correct else 0),
    }
