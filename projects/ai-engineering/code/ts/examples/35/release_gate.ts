// Chapter 35: an eval gate in front of a release.
//
// A release is a pinned model id plus a prompt version plus settings (see
// config_check.ts). Before any user sees a candidate, it runs the same frozen
// eval set as the release in production, and a gate decides PROMOTE (go to
// the canary) or HOLD (with the reasons). It reads paired results (cases the
// candidate fixed and broke, with an exact sign test), slices, p95 latency and
// cost per 1,000 requests.
//
// The pass/fail strings, latencies and costs are EXAMPLE data written for the
// book, not a measurement of a real model. The Python twin, release_gate.py,
// prints the same.

export interface EvalRun {
  release: string;
  // One string per slice, one character per case: P passed, F failed.
  results: Record<string, string>;
  latencyMs: number[];
  costPer1kUsd: number;
}

export interface GatePolicy {
  minCases: number;
  maxOverallDrop: number;
  maxSliceDrop: number;
  p95BudgetMs: number;
  costBudgetPer1kUsd: number;
}

export const DEFAULT_POLICY: GatePolicy = {
  minCases: 40,
  maxOverallDrop: 0, // the candidate may not be worse overall
  maxSliceDrop: 0.1, // no slice may lose more than 10 points
  p95BudgetMs: 2500,
  costBudgetPer1kUsd: 8,
};

const count = (s: string) => [...s].filter((c) => c === "P").length;
export const passRate = (s: string) => count(s) / s.length;

/** Nearest-rank 95th percentile. */
export function p95(values: number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((95 * ordered.length) / 100);
  return ordered[rank - 1];
}

function choose(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/** Two-sided exact sign test on the discordant pairs. */
export function signTest(wins: number, losses: number): number {
  const n = wins + losses;
  if (n === 0) return 1;
  const k = Math.min(wins, losses);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += choose(n, i);
  return Math.min(1, (2 * tail) / 2 ** n);
}

/** Deterministic EXAMPLE latencies: base plus a repeating spread. */
const latencies = (base: number, spread: number, n: number, step: number) =>
  Array.from({ length: n }, (_, i) => base + ((i * step) % spread));

const pad = (s: string | number, w: number) => String(s).padStart(w);

export function gate(
  baseline: EvalRun,
  candidate: EvalRun,
  policy: GatePolicy,
): string[] {
  console.log(`-- ${candidate.release} against ${baseline.release}`);
  const reasons: string[] = [];
  const slices = Object.keys(baseline.results);
  const baseAll = slices.map((s) => baseline.results[s]).join("");
  const candAll = slices.map((s) => candidate.results[s]).join("");
  const n = baseAll.length;
  if (n < policy.minCases)
    reasons.push(`only ${n} cases; the gate needs ${policy.minCases}`);
  let wins = 0;
  let losses = 0;
  for (let i = 0; i < n; i++) {
    if (baseAll[i] === "F" && candAll[i] === "P") wins++;
    if (baseAll[i] === "P" && candAll[i] === "F") losses++;
  }
  const baseRate = passRate(baseAll);
  const candRate = passRate(candAll);
  console.log(
    `overall: ${count(baseAll)}/${n} -> ${count(candAll)}/${n} ` +
      `(${baseRate.toFixed(3)} -> ${candRate.toFixed(3)}); fixed ${wins}, broke ${losses}, ` +
      `sign test p = ${signTest(wins, losses).toFixed(4)}`,
  );
  if (candRate < baseRate - policy.maxOverallDrop) {
    reasons.push(
      `overall pass rate fell from ${baseRate.toFixed(3)} to ${candRate.toFixed(3)}`,
    );
  }
  for (const name of slices) {
    const b = baseline.results[name];
    const c = candidate.results[name];
    const drop = passRate(b) - passRate(c);
    const mark = drop > policy.maxSliceDrop ? "  <- regression" : "";
    console.log(
      `  slice ${name.padEnd(16)} ${pad(count(b), 2)}/${b.length} -> ${pad(count(c), 2)}/${c.length}${mark}`,
    );
    if (drop > policy.maxSliceDrop)
      reasons.push(`slice ${name} dropped ${(drop * 100).toFixed(1)} points`);
  }
  const baseP95 = p95(baseline.latencyMs);
  const candP95 = p95(candidate.latencyMs);
  console.log(
    `p95 latency: ${baseP95} ms -> ${candP95} ms (budget ${policy.p95BudgetMs} ms)`,
  );
  if (candP95 > policy.p95BudgetMs) {
    reasons.push(
      `p95 latency ${candP95} ms is over the ${policy.p95BudgetMs} ms budget`,
    );
  }
  console.log(
    `cost per 1k requests: $${baseline.costPer1kUsd.toFixed(2)} -> ` +
      `$${candidate.costPer1kUsd.toFixed(2)} (budget $${policy.costBudgetPer1kUsd.toFixed(2)})`,
  );
  if (candidate.costPer1kUsd > policy.costBudgetPer1kUsd)
    reasons.push("cost per 1k requests is over budget");
  console.log(
    reasons.length === 0 ? "decision: PROMOTE to canary" : "decision: HOLD",
  );
  for (const reason of reasons) console.log(`  - ${reason}`);
  return reasons;
}

function main(): void {
  const baseline: EvalRun = {
    release: "v3.2.0 on model A",
    results: {
      bug: "PPPPPPPPPPFF",
      question: "PPPPPPPPPFFF",
      "feature-request": "PPPPPPPPFF",
      billing: "PPPPPF",
    },
    latencyMs: latencies(900, 1400, 40, 37),
    costPer1kUsd: 6.4,
  };
  const newPrompt: EvalRun = {
    release: "v3.3.0 on model A",
    results: {
      bug: "PPPPPPPFPPPP",
      question: "PPPPPPPPPPPF",
      "feature-request": "PPPPPPPPPF",
      billing: "PPPPPF",
    },
    latencyMs: latencies(950, 1400, 40, 37),
    costPer1kUsd: 6.9,
  };
  const cheaperModel: EvalRun = {
    release: "v3.2.0 on model B",
    results: {
      bug: "PPPPPPPPPPPP",
      question: "PPPPPPPPPPPF",
      "feature-request": "PPPPPPPPPF",
      billing: "PPPFFF",
    },
    latencyMs: latencies(500, 900, 40, 37),
    costPer1kUsd: 1.9,
  };
  const slowModel: EvalRun = {
    release: "v3.2.0 on model C",
    results: {
      bug: "PPPPPPPPPPPF",
      question: "PPPPPPPPPPFF",
      "feature-request": "PPPPPPPPPF",
      billing: "PPPPPF",
    },
    latencyMs: latencies(1600, 1500, 40, 37),
    costPer1kUsd: 14.2,
  };
  console.log(
    "=== Chapter 35: the eval gate (EXAMPLE results, 40 frozen cases) ===",
  );
  for (const candidate of [newPrompt, cheaperModel, slowModel])
    gate(baseline, candidate, DEFAULT_POLICY);
  console.log("=== what 40 cases can and cannot tell you ===");
  for (const [wins, losses] of [
    [2, 0],
    [5, 1],
    [10, 2],
  ]) {
    console.log(
      `fixed ${pad(wins, 2)}, broke ${losses}: p = ${signTest(wins, losses).toFixed(4)}`,
    );
  }
}

main();
