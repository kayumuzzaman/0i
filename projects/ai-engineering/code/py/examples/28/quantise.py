"""Chapter 28's quantisation example: round a weight matrix to 8 and 4 bits, and measure the damage.

Quantisation stores each weight as a small integer and one shared scale per
group of weights: ``w ~ scale * q``. This example does it by hand on a
256 x 256 matrix and measures, for five schemes, the memory and two errors:
how far the weights moved, and how far the layer's output ``W x`` moved for a
fixed input. Nothing here needs a GPU; it is the arithmetic every quantiser
starts from (round to nearest, symmetric, absmax scale). GPTQ and AWQ add
cleverer ways of choosing the rounding and the scales on top of it.

The matrix is EXAMPLE data: a seeded pseudo-random matrix with values near 0,
plus one input column whose weights are 25 times larger, standing in for the
few large weights a real model has. It is not a real model's weight.

Run it with ``uv run python examples/28/quantise.py``. The output is recorded
in ``quantise.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import math
from collections.abc import Callable

N = 256
OUTLIER_COLUMN = 7


def lcg(seed: int) -> Callable[[], float]:
    """A 32-bit linear congruential generator; the same numbers in both tracks."""
    state = seed

    def next_float() -> float:
        nonlocal state
        state = (state * 1664525 + 1013904223) % 4294967296
        return state / 4294967296

    return next_float


def make_matrix() -> tuple[list[list[float]], list[float]]:
    rnd = lcg(2026)

    def normalish() -> float:  # mean 0, standard deviation 0.02
        return (rnd() + rnd() + rnd() + rnd() - 2.0) * 0.02 / math.sqrt(4 / 12)

    w = [[normalish() for _ in range(N)] for _ in range(N)]
    for row in w:
        row[OUTLIER_COLUMN] *= 25.0
    x = [normalish() * 50 for _ in range(N)]
    return w, x


def round_half_away(v: float) -> float:
    return math.copysign(math.floor(abs(v) + 0.5), v)


# region quantise
def quantise(w: list[list[float]], bits: int, group: int) -> list[list[float]]:
    """Symmetric absmax quantisation in groups of ``group`` weights along each row.

    ``group = N`` is one scale per row (per output channel); ``group = N * N``
    is one scale for the whole matrix. Returns the de-quantised weights.
    """
    qmax = 2 ** (bits - 1) - 1  # 127 for int8, 7 for int4
    flat = [v for row in w for v in row]
    out = [0.0] * len(flat)
    for start in range(0, len(flat), group):
        chunk = flat[start:start + group]
        scale = max(abs(v) for v in chunk) / qmax
        for i, v in enumerate(chunk):
            q = max(-qmax, min(qmax, round_half_away(v / scale)))
            out[start + i] = q * scale
    return [out[r * N:(r + 1) * N] for r in range(N)]
# endregion quantise


def matvec(w: list[list[float]], x: list[float]) -> list[float]:
    return [sum(a * b for a, b in zip(row, x, strict=True)) for row in w]


def norm(v: list[float]) -> float:
    return math.sqrt(sum(a * a for a in v))


def main() -> None:
    w, x = make_matrix()
    y = matvec(w, x)
    flat = [v for row in w for v in row]
    mean_abs = sum(abs(v) for v in flat) / len(flat)

    print(f"A {N} x {N} weight matrix (EXAMPLE values), one large input column")
    print(f"  mean |w| = {mean_abs:.5f}, largest |w| = {max(abs(v) for v in flat):.5f}")
    print()
    print(f"  {'scheme':<37} {'bytes':>7} {'mean |w - wq| / mean |w|':>25} {'|y - yq| / |y|':>15}")
    print(f"  {'bf16 (the starting point)':<37} {N * N * 2:>7,} {'-':>25} {'-':>15}")
    # region schemes
    schemes = [
        ("int8, one scale for the matrix", 8, N * N),
        ("int8, one scale per row", 8, N),
        ("int4, one scale for the matrix", 4, N * N),
        ("int4, one scale per row", 4, N),
        ("int4, one scale per 32 weights", 4, 32),
        ("int4 per 32, large column unquantised", 4, 32),
    ]
    for name, bits, group in schemes:
        keep = "large column" in name
        # Mixed precision: take the large column out before the scales are
        # chosen, quantise the rest, and store that column unquantised (counted at 2 bytes a weight).
        source = [[0.0 if keep and c == OUTLIER_COLUMN else v for c, v in enumerate(row)] for row in w]
        wq = quantise(source, bits, group)
        scales = (N * N) // group
        size = N * N * bits // 8 + scales * 2  # the integers, and a 16-bit scale each
        if keep:
            for r in range(N):
                wq[r][OUTLIER_COLUMN] = w[r][OUTLIER_COLUMN]
            size += N * 2
        err = sum(abs(a - b) for a, b in zip(flat, [v for row in wq for v in row], strict=True)) / len(flat)
        yq = matvec(wq, x)
        out_err = norm([a - b for a, b in zip(y, yq, strict=True)]) / norm(y)
        print(f"  {name:<37} {size:>7,} {err / mean_abs:>25.4f} {out_err:>15.4f}")
    # endregion schemes


if __name__ == "__main__":
    main()
