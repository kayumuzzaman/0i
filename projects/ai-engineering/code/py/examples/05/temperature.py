"""EXAMPLE scores, written for this chapter; they are not a real model's output."""

import math

tokens = ["tea", "coffee", "water", "juice", "moon"]
scores = [3.0, 2.0, 1.0, 0.0, -1.0]


# region softmax
def softmax(scores: list[float], temperature: float) -> list[float]:
    # Subtracting the top score first keeps exp() from overflowing.
    top = max(scores)
    weights = [math.exp((s - top) / temperature) for s in scores]
    total = sum(weights)
    return [w / total for w in weights]


# endregion softmax


for t in [0.2, 0.5, 1, 2]:
    row = [f"{tokens[i]} {p:.3f}" for i, p in enumerate(softmax(scores, t))]
    print(f"T={t:g}".ljust(6) + "  ".join(row))
