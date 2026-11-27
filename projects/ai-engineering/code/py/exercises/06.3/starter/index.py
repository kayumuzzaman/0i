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
    """Picks one model for a task category, or None if none will do.

    This starter ignores the category and the threshold: it returns the cheapest model
    for `usage` and nothing else. YOUR CHANGE, in this order:
      1. A model is eligible only if `scores[category]` exists and is at least `min_score`
         (equal is good enough). A model with no score for the category is not eligible.
      2. Among eligible models choose the lowest cost for `usage` (cost() above, not output
         price alone). Break a tie by the higher score for the category, then by id in
         ascending order.
      3. Return None when nothing is eligible.
    Contract (the tests check exactly this): raise ValueError when `min_score` is not a
    finite number. Do not modify `models`.
    """
    del category, min_score
    best: dict[str, Any] | None = None
    for model in models:
        if best is None or cost(model, usage) < cost(best, usage):
            best = model
    return best
