/**
 * Chapter 17: the search inside Tree of Thoughts, on the Game of 24 (TypeScript track).
 *
 * Tree of Thoughts asks a model to propose next steps ("thoughts") and to judge how
 * promising each partial state is, then searches over them. Here both parts are
 * plain code so that the search itself can be run, counted and compared offline:
 *   propose  - every way to combine two of the remaining numbers with + - * /
 *   value    - a cheap one-step look-ahead: how close can the next step get to 24?
 *   search   - breadth-first, keeping the best `beam` states at each depth
 * With beam = 1 the search is greedy, the analogue of a single chain of thought.
 * No model is involved; arithmetic is exact (fractions).
 * Run: node --experimental-strip-types examples/17/tot.ts (or pnpm exec tsx).
 */

// #region state
interface Num {
  n: number; // numerator
  d: number; // denominator, always > 0
}
const gcd = (a: number, b: number): number =>
  b === 0 ? Math.abs(a) : gcd(b, a % b);
function frac(n: number, d = 1): Num {
  const s = d < 0 ? -1 : 1;
  const g = gcd(n, d) || 1;
  return { n: (s * n) / g, d: (s * d) / g };
}
const show = (x: Num) => (x.d === 1 ? `${x.n}` : `(${x.n}/${x.d})`);
const value = (x: Num) => x.n / x.d;

interface State {
  numbers: Num[];
  steps: string[]; // how we got here, e.g. "13-9=4"
}
// #endregion state

// #region propose
/** Every next state: pick two numbers, combine them, keep the rest. */
export function propose(state: State): State[] {
  const out: State[] = [];
  const xs = state.numbers;
  for (let i = 0; i < xs.length; i++) {
    for (let j = 0; j < xs.length; j++) {
      if (i === j) continue;
      const [a, b] = [xs[i], xs[j]];
      const rest = xs.filter((_, k) => k !== i && k !== j);
      const options: [string, Num | null][] = [
        ["+", i < j ? frac(a.n * b.d + b.n * a.d, a.d * b.d) : null], // + and * are symmetric
        ["*", i < j ? frac(a.n * b.n, a.d * b.d) : null],
        ["-", frac(a.n * b.d - b.n * a.d, a.d * b.d)],
        ["/", b.n === 0 ? null : frac(a.n * b.d, a.d * b.n)],
      ];
      for (const [op, r] of options) {
        if (r === null) continue;
        out.push({
          numbers: [...rest, r],
          steps: [...state.steps, `${show(a)}${op}${show(b)}=${show(r)}`],
        });
      }
    }
  }
  return out;
}
// #endregion propose

// #region value
/** Lower is better: 0 means solved, or solvable in one more step. */
export function score(state: State): number {
  if (state.numbers.length === 1) return Math.abs(value(state.numbers[0]) - 24);
  let best = Number.POSITIVE_INFINITY;
  for (const next of propose(state)) {
    for (const x of next.numbers)
      best = Math.min(best, Math.abs(value(x) - 24));
  }
  return best;
}
// #endregion value

// #region search
export function search(
  start: number[],
  beam: number,
): { solution: string | null; evaluated: number } {
  let frontier: State[] = [{ numbers: start.map((n) => frac(n)), steps: [] }];
  let evaluated = 0;
  while (frontier[0].numbers.length > 1) {
    const children = frontier.flatMap(propose);
    const scored = children.map((s) => ({ s, v: score(s) }));
    evaluated += scored.length;
    scored.sort((a, b) => a.v - b.v); // stable: ties keep proposal order
    frontier = scored.slice(0, beam).map((x) => x.s);
  }
  const hit = frontier.find(
    (s) => s.numbers[0].n === 24 && s.numbers[0].d === 1,
  );
  return { solution: hit ? hit.steps.join(", ") : null, evaluated };
}
// #endregion search

export const PUZZLES = [
  [4, 9, 10, 13],
  [3, 3, 8, 8],
  [1, 5, 5, 5],
  [2, 3, 5, 12],
  [1, 2, 7, 7],
  [6, 6, 6, 6],
];

export function main(): string[] {
  const out: string[] = [];
  for (const beam of [1, 3, 10, Number.POSITIVE_INFINITY]) {
    let solved = 0;
    let evaluated = 0;
    out.push(
      beam === Number.POSITIVE_INFINITY
        ? "beam unlimited (exhaustive):"
        : `beam ${beam}:`,
    );
    for (const p of PUZZLES) {
      const r = search(p, beam);
      evaluated += r.evaluated;
      if (r.solution) solved += 1;
      out.push(
        `  ${p.join(" ").padEnd(10)} ${r.solution ?? "no solution found"}`,
      );
    }
    out.push(
      `  solved ${solved} of ${PUZZLES.length}, states scored: ${evaluated}`,
    );
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const line of main()) console.log(line);
}
