/**
 * Chapter 41 example: measuring Lore the way v5 does.
 *
 * 1. Retrieval: recall@3 and MRR from the shared metrics layer, on a held-out set.
 * 2. The agent: pass@1 against pass^k over recorded trials, with a Wilson interval.
 * 3. Triage of bad answers: which half failed (retrieval, the handed context, generation).
 * 4. Drift: the mean of a recent window against a baseline, with a threshold.
 *
 * The rankings, the trial outcomes and the answers are EXAMPLE data written for this
 * book; every number printed is computed from them here. No model runs.
 * Run: node examples/41/lore_evals.ts
 */
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  meanReciprocalRank,
  recallAtKFromLists,
} from "../../shared/metrics/index.ts";

// #region retrieval
/** Held-out questions: what the retriever returned, and what a person marked relevant. */
export const HELD_OUT = [
  {
    q: "restart the pager",
    ranked: ["sre-01", "sre-04", "sre-02"],
    relevant: ["sre-01"],
  },
  {
    q: "deploy freeze",
    ranked: ["sre-04", "sre-02", "sre-01"],
    relevant: ["sre-02"],
  },
  {
    q: "who is on call",
    ranked: ["sre-02", "sre-01", "sre-09"],
    relevant: ["sre-04"],
  },
  {
    q: "credential rotation",
    ranked: ["sre-03", "sre-01", "sre-04"],
    relevant: ["sre-03"],
  },
  {
    q: "batch size limit",
    ranked: ["ing-01", "ing-02", "sre-01"],
    relevant: ["ing-02", "ing-01"],
  },
];
// #endregion retrieval

// #region reliability
/** Four recorded runs of each agent task: did the turn end with the right action? */
export const TRIALS: Record<string, boolean[]> = {
  "restart auth-service": [true, true, true, true],
  "file a follow-up ticket": [true, true, false, true],
  "find the deploy freeze": [true, true, true, true],
  "rotate nothing (refuse)": [true, false, true, false],
  "summarise the incident": [true, true, true, true],
  "check p99 before acting": [false, true, true, true],
};

/** pass@1: the share of all trials that succeeded. */
export const passAt1 = (cases: boolean[][]) => {
  const all = cases.flat();
  return all.filter(Boolean).length / all.length;
};

/** n choose k, exact for the small counts of recorded trials; 0 when k > n. */
const choose = (n: number, k: number) => {
  let result = 1;
  for (let i = 0; i < k; i++) result = (result * (n - i)) / (i + 1);
  return result;
};

/**
 * pass^k as tau-bench estimates it: for a task with c successes in n trials, the
 * chance that k trials drawn from them all succeeded, C(c, k) / C(n, k); averaged over
 * tasks. It does not depend on the order the trials ran in.
 */
export const passHatK = (cases: boolean[][], k: number) => {
  let sum = 0;
  for (const t of cases) {
    sum += choose(t.filter(Boolean).length, k) / choose(t.length, k);
  }
  return sum / cases.length;
};

/** The 95% Wilson score interval for s successes in n trials. */
export function wilson(s: number, n: number, z = 1.96): [number, number] {
  const p = s / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const denominator = 1 + (z * z) / n;
  return [(centre - margin) / denominator, (centre + margin) / denominator];
}
// #endregion reliability

// #region triage
export type Fault = "retrieval_miss" | "context_lost" | "generation" | "ok";

/** Which half of the pipeline to fix: read the trace from the end backwards. */
export function triage(c: {
  expected: string;
  retrieved: string[];
  relevant: string;
  handed: string;
  answer: string;
}): Fault {
  if (c.answer.includes(c.expected)) return "ok";
  if (!c.retrieved.includes(c.relevant)) return "retrieval_miss";
  if (!c.handed.includes(c.expected)) return "context_lost";
  return "generation";
}

export const BAD_ANSWERS = [
  {
    id: "INC-402",
    expected: "200",
    retrieved: ["ing-02"],
    relevant: "ing-02",
    handed: "batches are capped at 200 records",
    answer: "The batch size is 500 records.",
  },
  {
    id: "INC-417",
    expected: "Friday noon",
    retrieved: ["sre-04"],
    relevant: "sre-02",
    handed: "The pager rota lives in the on-call sheet",
    answer: "There is no freeze.",
  },
  {
    id: "INC-420",
    expected: "1000 ms",
    retrieved: ["sre-12"],
    relevant: "sre-12",
    handed: "Restart auth-service when p99",
    answer: "Restart when it is slow.",
  },
  {
    id: "INC-431",
    expected: "on-call sheet",
    retrieved: ["sre-04"],
    relevant: "sre-04",
    handed: "The pager rota lives in the on-call sheet",
    answer: "It is in the on-call sheet.",
  },
];
// #endregion triage

// #region drift
export function drift(baseline: number, recent: number[], threshold: number) {
  const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
  const drop = (baseline - mean) / baseline; // negative when it got better
  return { mean, drop, alert: drop >= threshold };
}
// #endregion drift

const f = (x: number, d = 3) => x.toFixed(d);

function main(): void {
  console.log("1. Retrieval on 5 held-out questions");
  const ranked = HELD_OUT.map((h) => h.ranked);
  const relevant = HELD_OUT.map((h) => h.relevant);
  console.log(
    `   recall@1 ${f(recallAtKFromLists(ranked, relevant, 1))}   recall@3 ${f(recallAtKFromLists(ranked, relevant, 3))}`,
  );
  console.log(
    `   MRR ${f(meanReciprocalRank(HELD_OUT.map((h) => ({ ranked: h.ranked, relevant: h.relevant }))))}`,
  );
  for (const h of HELD_OUT) {
    const first = h.ranked.findIndex((id) => h.relevant.includes(id));
    console.log(
      `   ${h.q.padEnd(22)} first relevant at ${first < 0 ? "none" : first + 1}`,
    );
  }

  console.log("\n2. The agent over 6 tasks x 4 recorded trials");
  const cases = Object.values(TRIALS);
  const successes = cases.flat().filter(Boolean).length;
  const [low, high] = wilson(successes, cases.flat().length);
  console.log(
    `   pass@1 ${f(passAt1(cases))} (${successes}/24), 95% Wilson [${f(low)}, ${f(high)}]`,
  );
  for (const k of [1, 2, 4])
    console.log(`   pass^${k} ${f(passHatK(cases, k))}`);
  const flaky = Object.entries(TRIALS)
    .filter(([, t]) => !t.every(Boolean))
    .map(([name]) => name);
  console.log(`   flaky tasks: ${flaky.join("; ")}`);

  console.log("\n3. Which half failed");
  for (const c of BAD_ANSWERS) console.log(`   ${c.id}: ${triage(c)}`);

  console.log("\n4. Drift of recall@3 (baseline 0.92, alert at a 15% drop)");
  const windows = {
    "last week": [0.94, 0.9, 0.92, 0.93],
    "this week": [0.8, 0.74, 0.7, 0.72],
  };
  for (const [name, recent] of Object.entries(windows)) {
    const d = drift(0.92, recent, 0.15);
    console.log(
      `   ${name.padEnd(10)} mean ${f(d.mean)}, drop ${f(d.drop * 100, 1)}%, alert ${d.alert}`,
    );
  }
}

const entry = process.argv[1];
if (
  entry &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
) {
  main();
}
