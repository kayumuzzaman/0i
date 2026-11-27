"""Synthetic worked example: these scores are authored, not model logits."""

import math

TOKENS = [" tea", " coffee", " water", " juice", " moon"]
SCORES: list[float] = [3, 2, 1, 0, -1]


def softmax(scores: list[float], temperature: float = 1) -> list[float]:
    if not scores or not all(math.isfinite(x) for x in scores):
        raise ValueError("scores must be nonempty and finite")
    if not math.isfinite(temperature) or temperature < 0:
        raise ValueError("temperature must be finite and nonnegative")
    maximum = max(scores)
    if temperature == 0:
        winner = scores.index(maximum)
        return [float(i == winner) for i in range(len(scores))]
    weights = [math.exp((score - maximum) / temperature) for score in scores]
    total = sum(weights)
    return [weight / total for weight in weights]


def distribution(
    scores: list[float], temperature: float = 1, k: int = 0, p: float = 1
) -> list[float]:
    """Temperature -> top-k -> renormalize -> top-p; ties use original index."""
    if type(k) is not int or k < 0:
        raise ValueError("k must be a nonnegative integer")
    if not math.isfinite(p) or not 0 < p <= 1:
        raise ValueError("p must be in (0, 1]")
    probabilities = softmax(scores, temperature)
    ranked = sorted(range(len(scores)), key=lambda i: (-probabilities[i], i))
    candidates = ranked if k == 0 else ranked[:k]
    mass = sum(probabilities[i] for i in candidates)
    kept: list[int] = []
    cumulative = 0.0
    for i in candidates:
        kept.append(i)
        cumulative += probabilities[i] / mass
        if cumulative >= p:
            break
    kept_mass = sum(probabilities[i] for i in kept)
    return [
        probabilities[i] / kept_mass if i in kept else 0.0 for i in range(len(scores))
    ]


def draw(probabilities: list[float], u: float) -> int:
    if not math.isfinite(u) or not 0 <= u < 1:
        raise ValueError("u must be in [0, 1)")
    if (
        not probabilities
        or any(not math.isfinite(x) or x < 0 for x in probabilities)
        or abs(sum(probabilities) - 1) > 1e-10
    ):
        raise ValueError("probabilities must sum to one")
    cumulative = 0.0
    last_positive = 0
    for i, probability in enumerate(probabilities):
        if probability > 0:
            last_positive = i
        cumulative += probability
        if u < cumulative:
            return i
    return last_positive
