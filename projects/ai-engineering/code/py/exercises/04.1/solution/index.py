import math
from typing import TypedDict


class Price(TypedDict):
    """Prices in US dollars per million tokens (MTok), as providers quote them."""

    input_per_mtok: float
    output_per_mtok: float


def estimate_cost(tokens_in: int, tokens_out: int, price: Price) -> float:
    """Estimates the cost of one request from its token counts.

    Contract (the tests check exactly this): raise ValueError when a token count is not a
    nonnegative int (a bool is not a count), or a price is negative or not finite.
    """
    for n in (tokens_in, tokens_out):
        if type(n) is not int or n < 0:
            raise ValueError("token counts must be nonnegative integers")
    for p in (price["input_per_mtok"], price["output_per_mtok"]):
        if not math.isfinite(p) or p < 0:
            raise ValueError("prices must be finite and nonnegative")
    return (
        tokens_in / 1_000_000 * price["input_per_mtok"]
        + tokens_out / 1_000_000 * price["output_per_mtok"]
    )
