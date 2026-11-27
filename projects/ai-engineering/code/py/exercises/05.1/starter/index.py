from typing import TypedDict


class Budget(TypedDict):
    used: int
    remaining: int
    fits: bool


def budget(window: int, input_parts: list[int], output: int, margin: int) -> Budget:
    """Counts come from a tokenizer or accounting layer, not from word estimates.

    This starter works for budgets that fit. YOUR CHANGE: when the allocation is
    over budget it hides the size of the problem. Make `remaining` report the
    deficit as a negative number (window 100, used 101 -> remaining -1), and keep
    `fits` true exactly when `remaining` is zero or more.

    Contract (the tests check exactly this): raise ValueError for a zero window, any
    count that is not a nonnegative int (a bool is not a count), and a total above
    2**53 - 1.
    """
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
    remaining = max(0, window - used)
    return {"used": used, "remaining": remaining, "fits": used <= window}
