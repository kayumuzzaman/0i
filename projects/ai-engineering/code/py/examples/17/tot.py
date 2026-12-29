"""Chapter 17: the search inside Tree of Thoughts, on the Game of 24 (Python track).

Tree of Thoughts asks a model to propose next steps ("thoughts") and to judge how
promising each partial state is, then searches over them. Here both parts are
plain code so that the search itself can be run, counted and compared offline:
  propose  - every way to combine two of the remaining numbers with + - * /
  value    - a cheap one-step look-ahead: how close can the next step get to 24?
  search   - breadth-first, keeping the best `beam` states at each depth
With beam = 1 the search is greedy, the analogue of a single chain of thought.
No model is involved; arithmetic is exact (fractions).
Run: uv run python examples/17/tot.py. The output matches the TypeScript twin.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from fractions import Fraction


# region state
def show(x: Fraction) -> str:
    return f"{x.numerator}" if x.denominator == 1 else f"({x.numerator}/{x.denominator})"


@dataclass
class State:
    numbers: list[Fraction]
    steps: list[str]  # how we got here, e.g. "13-9=4"
# endregion state


# region propose
def propose(state: State) -> list[State]:
    """Every next state: pick two numbers, combine them, keep the rest."""
    out: list[State] = []
    xs = state.numbers
    for i, a in enumerate(xs):
        for j, b in enumerate(xs):
            if i == j:
                continue
            rest = [x for k, x in enumerate(xs) if k not in (i, j)]
            options = [
                ("+", a + b if i < j else None),  # + and * are symmetric
                ("*", a * b if i < j else None),
                ("-", a - b),
                ("/", a / b if b != 0 else None),
            ]
            for op, r in options:
                if r is None:
                    continue
                out.append(State([*rest, r], [*state.steps, f"{show(a)}{op}{show(b)}={show(r)}"]))
    return out
# endregion propose


# region value
def score(state: State) -> float:
    """Lower is better: 0 means solved, or solvable in one more step."""
    if len(state.numbers) == 1:
        return abs(float(state.numbers[0]) - 24)
    best = math.inf
    for nxt in propose(state):
        for x in nxt.numbers:
            best = min(best, abs(float(x) - 24))
    return best
# endregion value


# region search
def search(start: list[int], beam: float) -> tuple[str | None, int]:
    frontier = [State([Fraction(n) for n in start], [])]
    evaluated = 0
    while len(frontier[0].numbers) > 1:
        children = [c for s in frontier for c in propose(s)]
        scored = [(score(c), c) for c in children]
        evaluated += len(scored)
        scored.sort(key=lambda pair: pair[0])  # stable: ties keep proposal order
        frontier = [c for _, c in scored[: int(beam) if beam != math.inf else None]]
    hit = next((s for s in frontier if s.numbers[0] == 24), None)
    return (", ".join(hit.steps) if hit else None), evaluated
# endregion search


PUZZLES = [
    [4, 9, 10, 13],
    [3, 3, 8, 8],
    [1, 5, 5, 5],
    [2, 3, 5, 12],
    [1, 2, 7, 7],
    [6, 6, 6, 6],
]


def main() -> list[str]:
    out: list[str] = []
    for beam in (1, 3, 10, math.inf):
        solved = evaluated = 0
        out.append("beam unlimited (exhaustive):" if beam == math.inf else f"beam {beam}:")
        for p in PUZZLES:
            solution, n = search(p, beam)
            evaluated += n
            solved += 1 if solution else 0
            out.append(f"  {' '.join(map(str, p)):<10} {solution or 'no solution found'}")
        out.append(f"  solved {solved} of {len(PUZZLES)}, states scored: {evaluated}")
    return out


if __name__ == "__main__":
    for line in main():
        print(line)
