"""EXAMPLE usage numbers, in each provider's documented usage shape.

The price is an EXAMPLE too: 15 US dollars per million output tokens.
"""

from typing import Any

OUTPUT_USD_PER_MTOK = 15

usages: dict[str, dict[str, Any]] = {
    "anthropic": {
        "input_tokens": 25,
        "output_tokens": 348,
        "output_tokens_details": {"thinking_tokens": 312},
    },
    "openai": {
        "input_tokens": 75,
        "output_tokens": 1186,
        "output_tokens_details": {"reasoning_tokens": 1024},
    },
    "gemini": {
        "total_input_tokens": 62,
        "total_output_tokens": 171,
        "total_thought_tokens": 297,
    },
}


# region billed
def billed_output(provider: str, u: dict[str, Any]) -> tuple[int, int, int]:
    if provider == "gemini":
        # Thought tokens are reported apart from output tokens; both are paid for.
        reasoning = u.get("total_thought_tokens", 0)
        visible = u.get("total_output_tokens", 0)
        return reasoning, visible, reasoning + visible
    # Claude and OpenAI: output_tokens already includes the reasoning tokens.
    key = "thinking_tokens" if provider == "anthropic" else "reasoning_tokens"
    billed = u.get("output_tokens", 0)
    reasoning = u.get("output_tokens_details", {}).get(key, 0)
    return reasoning, billed - reasoning, billed


# endregion billed


for provider, usage in usages.items():
    reasoning, visible, billed = billed_output(provider, usage)
    cost = billed * OUTPUT_USD_PER_MTOK / 1_000_000
    print(
        f"{provider:<10} reasoning {reasoning:>4}  visible {visible:>4}"
        f"  billed {billed:>4}  ${cost:.5f}"
    )
