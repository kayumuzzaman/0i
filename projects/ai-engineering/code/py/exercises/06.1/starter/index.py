from typing import Any


def estimate(
    model: dict[str, Any], usage: dict[str, int], requests_per_day: int
) -> dict[str, float]:
    """The per-request price below already works: a prompt over `longContext.aboveTokens`
    reprices the whole request, and cached tokens use `priceCachedIn`.

    YOUR CHANGE: add the monthly estimate. `monthlyUsd` must be
    `perRequestUsd * requests_per_day * 30` (a 30-day month; each request is priced on
    its own prompt, never on the day's total). Today it returns the price of a single
    request. Contract (the tests check exactly this): raise ValueError when
    `requests_per_day` is not a nonnegative int (a bool is not a count).
    """
    long = model["longContext"]
    rates = (
        long
        if long is not None and usage["inputTokens"] > long["aboveTokens"]
        else model
    )
    if usage["cachedInputTokens"] > 0 and rates["priceCachedIn"] is None:
        raise ValueError("no cached-input price confirmed for this model")
    uncached = usage["inputTokens"] - usage["cachedInputTokens"]
    per_request = (
        uncached / 1e6 * rates["priceIn"]
        + usage["cachedInputTokens"] / 1e6 * (rates["priceCachedIn"] or 0)
        + (usage["outputTokens"] + usage["thinkingTokens"]) / 1e6 * rates["priceOut"]
    )
    del requests_per_day
    return {"perRequestUsd": per_request, "monthlyUsd": per_request}
