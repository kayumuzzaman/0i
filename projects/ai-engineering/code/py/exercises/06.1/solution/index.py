from typing import Any

DAYS_PER_MONTH = 30


def estimate(
    model: dict[str, Any], usage: dict[str, int], requests_per_day: int
) -> dict[str, float]:
    if type(requests_per_day) is not int or requests_per_day < 0:
        raise ValueError("requests_per_day must be a nonnegative whole number")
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
    return {
        "perRequestUsd": per_request,
        "monthlyUsd": per_request * requests_per_day * DAYS_PER_MONTH,
    }
