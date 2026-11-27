"""One row of attention: how the last position weighs the earlier ones.

EXAMPLE vectors, written for this chapter; a real model learns them and uses many more dimensions.
"""

import math

tokens = ["The", " cat", " sat", " because", " it"]
keys = [[0.1, 0.0], [1.0, 0.2], [0.2, 1.0], [0.0, 0.3], [0.6, 0.1]]
query = [2.0, 0.5]  # the query of the last position, " it"


# region attend
def attend(query: list[float], keys: list[list[float]]) -> list[float]:
    scale = math.sqrt(len(query))
    dots = [sum(q * k for q, k in zip(query, key, strict=True)) for key in keys]
    scores = [d / scale for d in dots]
    top = max(scores)  # keeps exp() from overflowing
    weights = [math.exp(s - top) for s in scores]
    total = sum(weights)
    return [w / total for w in weights]
# endregion attend


for token, weight in zip(tokens, attend(query, keys), strict=True):
    print(f"{token!r:>12} {weight:.3f} {'#' * round(weight * 40)}")
