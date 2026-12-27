"""Chapter 36: measuring value with a controlled test and a guardrail.

Kestrel splits its support agents' tickets by a hash of the ticket's
customer: arm A works as before, arm B gets the copilot's drafts. After
four weeks the team reads three things:

1. The primary metric: the share of tickets resolved within 24 hours. A
   two-proportion z-test says whether the difference is larger than chance
   would make it, and a 95% interval says how large it plausibly is.
2. A guardrail: the share of resolved tickets reopened within 7 days. A
   faster resolution that comes back is not value.
3. The sample the test needed: how many tickets per arm it takes to detect
   a lift of the size the business case assumed.

The counts are EXAMPLE data written for the book, not a measurement. The
normal distribution is computed with the Abramowitz and Stegun 7.1.26
approximation of erf (error below 1.5e-7), written out so both language
tracks print the same digits. The TypeScript twin, value_test.ts, prints
the same.
"""

from __future__ import annotations

from math import exp, sqrt


def erf(x: float) -> float:
    sign = -1.0 if x < 0 else 1.0
    x = abs(x)
    t = 1.0 / (1.0 + 0.3275911 * x)
    poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
    return sign * (1.0 - poly * exp(-x * x))


def normal_cdf(z: float) -> float:
    return 0.5 * (1.0 + erf(z / sqrt(2.0)))


def two_proportion(a_hits: int, a_n: int, b_hits: int, b_n: int) -> tuple[float, float, float, float]:
    """Return (difference, z, two-sided p, 95% interval half-width)."""
    pa, pb = a_hits / a_n, b_hits / b_n
    pooled = (a_hits + b_hits) / (a_n + b_n)
    se_pooled = sqrt(pooled * (1 - pooled) * (1 / a_n + 1 / b_n))
    z = (pb - pa) / se_pooled
    p = 2 * (1 - normal_cdf(abs(z)))
    se = sqrt(pa * (1 - pa) / a_n + pb * (1 - pb) / b_n)
    return pb - pa, z, p, 1.96 * se


def per_arm(p1: float, p2: float, z_alpha: float = 1.96, z_beta: float = 0.8416) -> int:
    """Tickets per arm to detect p1 -> p2 at 5% two-sided and 80% power."""
    n = (z_alpha + z_beta) ** 2 * (p1 * (1 - p1) + p2 * (1 - p2)) / (p2 - p1) ** 2
    return int(n) + (0 if n == int(n) else 1)


def report(name: str, a: tuple[int, int], b: tuple[int, int]) -> None:
    diff, z, p, half = two_proportion(a[0], a[1], b[0], b[1])
    print(
        f"{name}: A {a[0]}/{a[1]} = {a[0] / a[1]:.3f}, B {b[0]}/{b[1]} = {b[0] / b[1]:.3f}; "
        f"B - A = {diff * 100:+.1f} points (95% interval {(diff - half) * 100:+.1f} to {(diff + half) * 100:+.1f}), "
        f"z = {z:.2f}, p = {p:.4f}"
    )


def main() -> None:
    print("=== Chapter 36: did the copilot add value? (EXAMPLE counts, 4 weeks) ===")
    report("resolved within 24 h", (1560, 2400), (1680, 2400))
    report("reopened within 7 days", (78, 1560), (118, 1680))
    print("-- reading it")
    print("primary metric: up, and unlikely to be chance")
    print("guardrail: reopens rose too; read the reopened tickets before you call it a win")
    print("-- the sample the test needed (5% two-sided, 80% power)")
    for p1, p2 in ((0.65, 0.70), (0.65, 0.67), (0.65, 0.655)):
        print(f"detect {p1:.3f} -> {p2:.3f}: {per_arm(p1, p2):,} tickets per arm")
    print("-- the first week alone (novelty: agents try the new tool on easy tickets)")
    report("week 1 resolved within 24 h", (390, 600), (444, 600))


if __name__ == "__main__":
    main()
