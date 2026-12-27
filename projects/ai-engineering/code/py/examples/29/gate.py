"""Chapter 29's example: a release gate that knows how many cases it has.

Run it with ``uv run python examples/29/gate.py`` from ``code/py``. The output
is recorded in ``gate.txt``, and the TypeScript twin prints the same lines.

A gate compares a candidate (a new prompt, model or index) with the baseline
on the same golden cases, and decides whether the candidate may ship. This one
has four rules:

1. Too few cases: below MIN_CASES the gate reports and does not decide.
2. Must-pass cases: every case marked must-pass (here, access control) passes.
3. A floor: the 95% Wilson lower bound of the candidate's pass rate is at
   least FLOOR.
4. No significant regression: the gate counts the cases the candidate broke
   and the cases it fixed, and blocks when an exact two-sided sign test on those
   discordant cases says the breaks outnumber the fixes beyond chance (p < 0.05).

The pass/fail vectors are EXAMPLE data, written by hand for this book. Nothing
here calls a model. The exit code is 1 when the main scenario is blocked, which
is what stops a CI job.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

MIN_CASES = 50
FLOOR = 0.70
ALPHA = 0.05


@dataclass
class Suite:
    name: str
    ids: list[str]
    must_pass: set[str]
    baseline: str  # one character per case: "1" passed, "0" failed
    candidate: str


def wilson(successes: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return (0.0, 1.0)
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


# region sign-test
def sign_test_p(broke: int, fixed: int) -> float:
    """Exact two-sided p-value for broke-vs-fixed under 'each is equally likely'."""
    n = broke + fixed
    if n == 0:
        return 1.0
    k = min(broke, fixed)
    tail = sum(math.comb(n, i) for i in range(k + 1)) / 2**n
    return min(1.0, 2 * tail)
# endregion sign-test


def pct(x: float) -> str:
    return f"{x * 100:.1f}%"


# region gate
def gate(suite: Suite) -> tuple[str, list[str]]:
    """Return the decision and the reasons. The decision is SHIP, BLOCK or NO DECISION."""
    n = len(suite.ids)
    passed = suite.candidate.count("1")
    low, high = wilson(passed, n)
    base_passed = suite.baseline.count("1")
    b_low, b_high = wilson(base_passed, n)
    broke = [i for i, b, c in zip(suite.ids, suite.baseline, suite.candidate) if b == "1" and c == "0"]
    fixed = [i for i, b, c in zip(suite.ids, suite.baseline, suite.candidate) if b == "0" and c == "1"]
    p = sign_test_p(len(broke), len(fixed))
    failed_must = [i for i, c in zip(suite.ids, suite.candidate) if i in suite.must_pass and c == "0"]

    lines = [
        f"baseline  {base_passed}/{n} = {pct(base_passed / n)}  95% CI {pct(b_low)} to {pct(b_high)}",
        f"candidate {passed}/{n} = {pct(passed / n)}  95% CI {pct(low)} to {pct(high)}",
        f"broke {len(broke)}, fixed {len(fixed)}, sign test p = {p:.4f}",
        "broken cases to read: " + (", ".join(broke) if broke else "none"),
    ]
    if n < MIN_CASES:
        lines.append(f"only {n} cases (minimum {MIN_CASES}): report the numbers, do not gate on them")
        return "NO DECISION", lines
    reasons: list[str] = []
    if failed_must:
        reasons.append("must-pass cases failed: " + ", ".join(failed_must))
    if low < FLOOR:
        reasons.append(f"Wilson lower bound {pct(low)} is under the floor {pct(FLOOR)}")
    if len(broke) > len(fixed) and p < ALPHA:
        reasons.append(f"significant regression: broke {len(broke)} vs fixed {len(fixed)}, p = {p:.4f}")
    lines.extend(reasons)
    return ("BLOCK" if reasons else "SHIP"), lines
# endregion gate


def ids(n: int) -> list[str]:
    return [f"G{i:02d}" for i in range(1, n + 1)]


# Sixty golden cases; G01-G10 are the access-control cases that must pass.
G60 = ids(60)
MUST = {f"G{i:02d}" for i in range(1, 11)}
BASE = "1111111111" "1101111011" "1110110111" "0111101111" "1011111101" "1110011110"
SUITES = [
    Suite("A better prompt", G60, MUST, BASE,
          "1111111111" "1111111011" "1111110111" "1111101101" "1111111111" "1110011110"),
    Suite("A prompt that breaks things", G60, MUST, BASE,
          "1110111111" "0101011011" "0110110101" "0111100111" "1011101101" "1110011111"),
    Suite("The same change, on ten cases", ids(10), set(), "1101111011", "1111111011"),
]


def main() -> int:
    print("=== How wide is a pass rate? 95% Wilson interval at 80% ===")
    for n in (10, 30, 50, 100, 200, 400):
        low, high = wilson(round(0.8 * n), n)
        print(f"n = {n:>3}: {pct(low)} to {pct(high)} (width {(high - low) * 100:.1f} points)")
    print()
    exit_code = 0
    for k, suite in enumerate(SUITES):
        decision, lines = gate(suite)
        print(f"=== {suite.name} ({len(suite.ids)} cases) ===")
        for line in lines:
            print(line)
        print(f"decision: {decision}")
        print()
        if k == 1 and decision == "BLOCK":
            exit_code = 1
    print("the CI job runs the second scenario as its candidate, so it exits with code", exit_code)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
