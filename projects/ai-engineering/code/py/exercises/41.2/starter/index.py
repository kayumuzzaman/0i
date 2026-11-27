"""Exercise 41.2 Starter: Claim Groundedness & Faithfulness Evaluator."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class FaithfulnessResult:
    score: float = 0.0
    ungrounded_claims: list[str] = field(default_factory=list[str])
    grounded_claims: list[str] = field(default_factory=list[str])


class FaithfulnessEvaluator:
    def evaluate_claims(
        self,
        _claims: list[str],
        _context: str,
    ) -> FaithfulnessResult:
        # TODO: Compare claims against context and return groundedness score
        return FaithfulnessResult()
