/**
 * Chapter 29's example: a release gate that knows how many cases it has.
 *
 * Run it with `pnpm exec tsx examples/29/gate.ts` from `code/ts`. The output is
 * recorded in `gate.txt`, and the Python twin prints the same lines.
 *
 * A gate compares a candidate (a new prompt, model or index) with the baseline
 * on the same golden cases, and decides whether the candidate may ship. This
 * one has four rules:
 *
 * 1. Too few cases: below MIN_CASES the gate reports and does not decide.
 * 2. Must-pass cases: every case marked must-pass (here, access control) passes.
 * 3. A floor: the 95% Wilson lower bound of the candidate's pass rate is at
 *    least FLOOR.
 * 4. No significant regression: the gate counts the cases the candidate broke
 *    and the cases it fixed, and blocks when an exact two-sided sign test on
 *    those discordant cases says the breaks outnumber the fixes beyond chance
 *    (p < 0.05).
 *
 * The pass/fail vectors are EXAMPLE data, written by hand for this book.
 * Nothing here calls a model. The exit code is 1 when the main scenario is
 * blocked, which is what stops a CI job.
 */

export const MIN_CASES = 50;
export const FLOOR = 0.7;
export const ALPHA = 0.05;

export interface Suite {
  name: string;
  ids: string[];
  mustPass: Set<string>;
  /** One character per case: "1" passed, "0" failed. */
  baseline: string;
  candidate: string;
}

export function wilson(
  successes: number,
  n: number,
  z = 1.96,
): [number, number] {
  if (n === 0) return [0, 1];
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half =
    (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

function comb(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

// #region sign-test
/** Exact two-sided p-value for broke-vs-fixed under "each is equally likely". */
export function signTestP(broke: number, fixed: number): number {
  const n = broke + fixed;
  if (n === 0) return 1;
  const k = Math.min(broke, fixed);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += comb(n, i);
  return Math.min(1, (2 * tail) / 2 ** n);
}
// #endregion sign-test

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const count1 = (s: string) => [...s].filter((ch) => ch === "1").length;

// #region gate
/** Return the decision and the reasons. The decision is SHIP, BLOCK or NO DECISION. */
export function gate(suite: Suite): [string, string[]] {
  const n = suite.ids.length;
  const passed = count1(suite.candidate);
  const [low, high] = wilson(passed, n);
  const basePassed = count1(suite.baseline);
  const [bLow, bHigh] = wilson(basePassed, n);
  const broke = suite.ids.filter(
    (_, i) => suite.baseline[i] === "1" && suite.candidate[i] === "0",
  );
  const fixed = suite.ids.filter(
    (_, i) => suite.baseline[i] === "0" && suite.candidate[i] === "1",
  );
  const p = signTestP(broke.length, fixed.length);
  const failedMust = suite.ids.filter(
    (id, i) => suite.mustPass.has(id) && suite.candidate[i] === "0",
  );

  const lines = [
    `baseline  ${basePassed}/${n} = ${pct(basePassed / n)}  95% CI ${pct(bLow)} to ${pct(bHigh)}`,
    `candidate ${passed}/${n} = ${pct(passed / n)}  95% CI ${pct(low)} to ${pct(high)}`,
    `broke ${broke.length}, fixed ${fixed.length}, sign test p = ${p.toFixed(4)}`,
    `broken cases to read: ${broke.length ? broke.join(", ") : "none"}`,
  ];
  if (n < MIN_CASES) {
    lines.push(
      `only ${n} cases (minimum ${MIN_CASES}): report the numbers, do not gate on them`,
    );
    return ["NO DECISION", lines];
  }
  const reasons: string[] = [];
  if (failedMust.length)
    reasons.push(`must-pass cases failed: ${failedMust.join(", ")}`);
  if (low < FLOOR)
    reasons.push(
      `Wilson lower bound ${pct(low)} is under the floor ${pct(FLOOR)}`,
    );
  if (broke.length > fixed.length && p < ALPHA) {
    reasons.push(
      `significant regression: broke ${broke.length} vs fixed ${fixed.length}, p = ${p.toFixed(4)}`,
    );
  }
  lines.push(...reasons);
  return [reasons.length ? "BLOCK" : "SHIP", lines];
}
// #endregion gate

const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `G${String(i + 1).padStart(2, "0")}`);

// Sixty golden cases; G01-G10 are the access-control cases that must pass.
const G60 = ids(60);
const MUST = new Set(ids(10));
const BASE =
  "1111111111" +
  "1101111011" +
  "1110110111" +
  "0111101111" +
  "1011111101" +
  "1110011110";
export const SUITES: Suite[] = [
  {
    name: "A better prompt",
    ids: G60,
    mustPass: MUST,
    baseline: BASE,
    candidate:
      "1111111111" +
      "1111111011" +
      "1111110111" +
      "1111101101" +
      "1111111111" +
      "1110011110",
  },
  {
    name: "A prompt that breaks things",
    ids: G60,
    mustPass: MUST,
    baseline: BASE,
    candidate:
      "1110111111" +
      "0101011011" +
      "0110110101" +
      "0111100111" +
      "1011101101" +
      "1110011111",
  },
  {
    name: "The same change, on ten cases",
    ids: ids(10),
    mustPass: new Set(),
    baseline: "1101111011",
    candidate: "1111111011",
  },
];

export function main(): number {
  console.log("=== How wide is a pass rate? 95% Wilson interval at 80% ===");
  for (const n of [10, 30, 50, 100, 200, 400]) {
    const [low, high] = wilson(Math.round(0.8 * n), n);
    console.log(
      `n = ${String(n).padStart(3)}: ${pct(low)} to ${pct(high)} (width ${((high - low) * 100).toFixed(1)} points)`,
    );
  }
  console.log();
  let exitCode = 0;
  SUITES.forEach((suite, k) => {
    const [decision, lines] = gate(suite);
    console.log(`=== ${suite.name} (${suite.ids.length} cases) ===`);
    for (const line of lines) console.log(line);
    console.log(`decision: ${decision}`);
    console.log();
    if (k === 1 && decision === "BLOCK") exitCode = 1;
  });
  console.log(
    "the CI job runs the second scenario as its candidate, so it exits with code",
    exitCode,
  );
  return exitCode;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
