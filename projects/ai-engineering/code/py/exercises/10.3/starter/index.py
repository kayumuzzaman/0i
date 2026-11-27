"""Exercise 10.3: self-consistency.

Self-consistency asks the same question several times at a temperature above
zero and takes the majority answer. If the samples mostly agree, the single
sample was probably right; if they disagree, the model was guessing.

YOUR CHANGE: implement ``self_consistency`` and ``agreement_rate``.
- ``self_consistency(samples)`` takes the answers from ``n`` runs of the same
  question and returns the majority answer, the number of votes it got and how
  many samples there were in all.
  The samples are strings; the answer is one of them.
  With no samples, the answer is the empty string and the votes are 0.
  When two answers tie, the one that appeared first in the samples wins.
- ``agreement_rate(samples)`` returns the share of samples that carry the
  majority answer, from 0 to 1. With no samples it returns 0.
- ``compare(samples, correct)`` returns the majority answer, the agreement rate,
  the accuracy of the *single first sample* against ``correct`` (1 or 0) and the
  accuracy of the majority answer against ``correct`` (1 or 0).
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any


def self_consistency(samples: Sequence[str]) -> dict[str, Any]:
    """The majority answer of a set of samples, and how many votes it got."""
    raise NotImplementedError("not implemented yet")


def agreement_rate(samples: Sequence[str]) -> float:
    """The share of samples that carry the majority answer, from 0 to 1."""
    raise NotImplementedError("not implemented yet")


def compare(samples: Sequence[str], correct: str) -> dict[str, Any]:
    """Self-consistency next to the accuracy of one sample."""
    raise NotImplementedError("not implemented yet")
