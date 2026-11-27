import math
from typing import TypedDict


class Price(TypedDict):
    """Prices in US dollars."""

    input_per_1k: float
    output_per_1k: float


def estimate_cost(tokens_in: int, tokens_out: int, price: Price) -> float:
    """Estimates the cost of one request from its token counts.

    This starter works, but it reads prices quoted per thousand tokens. YOUR CHANGE:
    providers quote prices per million tokens (MTok). Change the price input to
    {"input_per_mtok": ..., "output_per_mtok": ...}, in dollars per million tokens, and
    change the arithmetic to match: 1,000,000 input tokens at input_per_mtok 2 cost 2 dollars.

    Contract (the tests check exactly this): raise ValueError when a token count is not a
    nonnegative int (a bool is not a count), or a price is negative or not finite.
    """
    for n in (tokens_in, tokens_out):
        if type(n) is not int or n < 0:
            raise ValueError("token counts must be nonnegative integers")
    for p in (price["input_per_1k"], price["output_per_1k"]):
        if not math.isfinite(p) or p < 0:
            raise ValueError("prices must be finite and nonnegative")
    return tokens_in / 1000 * price["input_per_1k"] + tokens_out / 1000 * price["output_per_1k"]
