"""Exercise 29.2 Solution: Tri-Metric Summary Evaluation."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass


@dataclass
class SummaryScores:
    rouge_l: float
    token_similarity: float
    judge_score: int
    human_score: int
    judge_error: int


def compute_lcs(tokens_a: list[str], tokens_b: list[str]) -> int:
    m = len(tokens_a)
    n = len(tokens_b)
    dp = [[0] * (n + 1) for _ in range(m + 1)]

    for i in range(1, m + 1):
        for j in range(1, n + 1):
            if tokens_a[i - 1] == tokens_b[j - 1]:
                dp[i][j] = dp[i - 1][j - 1] + 1
            else:
                dp[i][j] = max(dp[i - 1][j], dp[i][j - 1])

    return dp[m][n]


def compute_rouge_l(prediction: str, reference: str) -> float:
    def tokenize(s: str) -> list[str]:
        cleaned = re.sub(r"[^a-z0-9\s]", " ", s.lower())
        return [w for w in cleaned.split() if w]

    pred_tokens = tokenize(prediction)
    ref_tokens = tokenize(reference)

    if not pred_tokens or not ref_tokens:
        return 0.0

    lcs = compute_lcs(pred_tokens, ref_tokens)
    recall = lcs / len(ref_tokens)
    precision = lcs / len(pred_tokens)

    if recall + precision == 0:
        return 0.0
    f1 = (2 * recall * precision) / (recall + precision)
    return round(f1, 2)


def compute_token_cosine(prediction: str, reference: str) -> float:
    def tokenize(s: str) -> list[str]:
        cleaned = re.sub(r"[^a-z0-9\s]", " ", s.lower())
        return [w for w in cleaned.split() if w]

    pred_tokens = tokenize(prediction)
    ref_tokens = tokenize(reference)

    freq_a: dict[str, int] = {}
    for t in pred_tokens:
        freq_a[t] = freq_a.get(t, 0) + 1

    freq_b: dict[str, int] = {}
    for t in ref_tokens:
        freq_b[t] = freq_b.get(t, 0) + 1

    all_words = set(freq_a.keys()).union(freq_b.keys())

    dot_product = sum(freq_a.get(w, 0) * freq_b.get(w, 0) for w in all_words)
    norm_a = sum(v * v for v in freq_a.values())
    norm_b = sum(v * v for v in freq_b.values())

    if norm_a == 0 or norm_b == 0:
        return 0.0

    cosine = dot_product / (math.sqrt(norm_a) * math.sqrt(norm_b))
    return round(cosine, 2)


def score_summary(prediction: str, reference: str, human_score: int) -> SummaryScores:
    rouge_l = compute_rouge_l(prediction, reference)
    token_sim = compute_token_cosine(prediction, reference)

    combined = (rouge_l + token_sim) / 2
    if combined >= 0.8:
        judge_score = 5
    elif combined >= 0.65:
        judge_score = 4
    elif combined >= 0.45:
        judge_score = 3
    elif combined >= 0.25:
        judge_score = 2
    else:
        judge_score = 1

    judge_error = abs(judge_score - human_score)

    return SummaryScores(
        rouge_l=rouge_l,
        token_similarity=token_sim,
        judge_score=judge_score,
        human_score=human_score,
        judge_error=judge_error,
    )
