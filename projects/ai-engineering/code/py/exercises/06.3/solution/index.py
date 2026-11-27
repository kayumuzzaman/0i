import math
from typing import Any


def cost(model: dict[str, Any], usage: dict[str, int]) -> float:
    return (
        usage["inputTokens"] / 1e6 * model["priceIn"]
        + usage["outputTokens"] / 1e6 * model["priceOut"]
    )


def route(
    models: list[dict[str, Any]],
    category: str,
    min_score: float,
    usage: dict[str, int],
) -> dict[str, Any] | None:
    if not math.isfinite(min_score):
        raise ValueError("min_score must be a finite number")
    best: dict[str, Any] | None = None
    for model in models:
        score = model["scores"].get(category)
        if score is None or score < min_score:
            continue
        if best is None:
            best = model
            continue
        a, b = cost(model, usage), cost(best, usage)
        best_score = best["scores"][category]
        if a < b or (
            a == b
            and (
                score > best_score or (score == best_score and model["id"] < best["id"])
            )
        ):
            best = model
    return best
