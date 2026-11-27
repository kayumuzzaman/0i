"""Exercise 41.2 Solution: Claim Groundedness & Faithfulness Evaluator."""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass
class FaithfulnessResult:
    score: float
    ungrounded_claims: list[str]
    grounded_claims: list[str]


class FaithfulnessEvaluator:
    def evaluate_claims(
        self,
        claims: list[str],
        context: str,
    ) -> FaithfulnessResult:
        if not claims:
            return FaithfulnessResult(
                score=1.0,
                ungrounded_claims=[],
                grounded_claims=[],
            )

        context_clean = f" {re.sub(r'[^a-z0-9]', ' ', context.lower())} "
        numbers_in_context = re.findall(r"\b\d+\b", context)

        grounded: list[str] = []
        ungrounded: list[str] = []

        for claim in claims:
            cleaned = re.sub(r"[^a-z0-9]", " ", claim.lower())
            words = [w for w in cleaned.split() if len(w) >= 3]

            numbers_in_claim = re.findall(r"\b\d+\b", claim)
            numbers_match = all(num in numbers_in_context for num in numbers_in_claim)

            matches = [w for w in words if f" {w} " in context_clean]
            ratio = len(matches) / len(words) if words else 1.0

            if ratio >= 0.7 and numbers_match:
                grounded.append(claim)
            else:
                ungrounded.append(claim)

        return FaithfulnessResult(
            score=len(grounded) / len(claims),
            ungrounded_claims=ungrounded,
            grounded_claims=grounded,
        )
