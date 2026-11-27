from typing import TypedDict


class Budget(TypedDict):
    used: int
    remaining: int
    fits: bool


def budget(window: int, input_parts: list[int], output: int, margin: int) -> Budget:
    """Supply token counts, not word estimates; preserve negative headroom."""
    counts = [window, *input_parts, output, margin]
    if (
        any(type(n) is not int or not 0 <= n <= 2**53 - 1 for n in counts)
        or window == 0
    ):
        raise ValueError(
            "counts must be nonnegative safe integers; window must be positive"
        )
    used = sum(input_parts) + output + margin
    if used > 2**53 - 1:
        raise ValueError("count overflow")
    remaining = window - used
    return {"used": used, "remaining": remaining, "fits": remaining >= 0}
