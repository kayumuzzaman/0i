import json
from pathlib import Path
from typing import Any

# Prices are USD per million tokens, read from the dated catalogue. Token counts are EXAMPLE values:
# a real app reads them from the API's usage fields.
CATALOGUE = (
    Path(__file__).resolve().parents[4] / "assets" / "data" / "chapter06-catalogue.json"
)
models: list[dict[str, Any]] = json.loads(CATALOGUE.read_text())["models"]


# region cost
def calculate_cost(model: dict[str, Any], usage: dict[str, int]) -> dict[str, Any]:
    long = model["longContext"]
    is_long = long is not None and usage["inputTokens"] > long["aboveTokens"]
    # a long prompt reprices the whole request
    rates: dict[str, Any] = long if long is not None and is_long else model
    if usage["cachedInputTokens"] > 0 and rates["priceCachedIn"] is None:
        raise ValueError("no cached-input price confirmed for this model")
    uncached = usage["inputTokens"] - usage["cachedInputTokens"]
    uncached_usd = uncached / 1e6 * rates["priceIn"]
    cached_usd = usage["cachedInputTokens"] / 1e6 * (rates["priceCachedIn"] or 0)
    output_usd = (
        (usage["outputTokens"] + usage["thinkingTokens"]) / 1e6 * rates["priceOut"]
    )
    return {
        "tier": "long" if is_long else "standard",
        "totalUsd": uncached_usd + cached_usd + output_usd,
    }


# endregion cost


def by_id(model_id: str) -> dict[str, Any]:
    for m in models:
        if m["id"] == model_id:
            return m
    raise ValueError(f"unknown model {model_id}")


scenarios: list[tuple[str, dict[str, int], list[str]]] = [
    (
        "20,000-token prompt, 15,000 cached, 600 output",
        {
            "inputTokens": 20_000,
            "cachedInputTokens": 15_000,
            "outputTokens": 600,
            "thinkingTokens": 0,
        },
        ["claude-sonnet-5-5", "claude-haiku-5-5", "gpt-6.2-sol", "gemini-4-hydrogen"],
    ),
    (
        "150,000-token prompt, 120,000 cached, 800 output",
        {
            "inputTokens": 150_000,
            "cachedInputTokens": 120_000,
            "outputTokens": 800,
            "thinkingTokens": 0,
        },
        ["claude-haiku-5-5", "claude-sonnet-5-5"],
    ),
]
for label, usage, ids in scenarios:
    print(label)
    for model_id in ids:
        r = calculate_cost(by_id(model_id), usage)
        print(f"  {model_id:<20} {r['tier']:<9} ${r['totalUsd']:.6f}")
