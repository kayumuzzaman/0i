"""Exercise 29.2 Starter: Tri-Metric Summary Evaluation."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class SummaryScores:
    rouge_l: float
    token_similarity: float
    judge_score: int
    human_score: int
    judge_error: int


def compute_rouge_l(prediction: str, reference: str) -> float:
    # TODO: Compute longest common subsequence F1
    return 0.0


def compute_token_cosine(prediction: str, reference: str) -> float:
    # TODO: Compute bag-of-words token cosine similarity
    return 0.0


def score_summary(prediction: str, reference: str, human_score: int) -> SummaryScores:
    # TODO: Combine metrics and compute judge score
    return SummaryScores(
        rouge_l=0.0,
        token_similarity=0.0,
        judge_score=1,
        human_score=human_score,
        judge_error=abs(1 - human_score),
    )
