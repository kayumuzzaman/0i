// Replays the Lab 08 fixture: every effort level, then the router. Offline only.
import {
  EFFORTS,
  type Effort,
  EXAMPLE_PRICE,
  PROVENANCE,
  QUESTIONS,
} from "./recordings.ts";

const args = process.argv.slice(2);
if (args.some((x) => x !== "--solution") || args.length > 1)
  throw new Error("usage: run.ts [--solution]");
const { compareReasoning, routeEffort } = args.includes("--solution")
  ? await import("./solution/index.ts")
  : await import("./starter/index.ts");

const rows = compareReasoning(QUESTIONS, EFFORTS, EXAMPLE_PRICE);
// The router's per-request estimates come from the comparison you just ran.
const estimates = Object.fromEntries(
  rows.map((r) => [
    r.effort,
    { costUsd: r.costUsd / r.total, latencyMs: r.meanLatencyMs },
  ]),
) as Record<Effort, { costUsd: number; latencyMs: number }>;
const policy = {
  thresholds: { low: 0.2, medium: 0.5, high: 0.8 },
  multiStep: 3,
  maxCostUsd: 0.05,
  maxLatencyMs: 10_000,
  estimates,
};

const routes = QUESTIONS.map((q) => routeEffort(q, policy));
const routed = QUESTIONS.map(
  (q, i) => compareReasoning([q], [routes[i]], EXAMPLE_PRICE)[0],
);
const sum = (pick: (r: (typeof rows)[number]) => number) =>
  routed.reduce((total, r) => total + pick(r), 0);

const line = (
  label: string,
  correct: number,
  cost: number,
  latency: number,
  tokens: number,
) =>
  `${label.padEnd(7)} ${`${correct}/${QUESTIONS.length}`.padEnd(8)} ${cost.toFixed(5).padEnd(11)} ${`${latency.toFixed(0)} ms`.padEnd(11)} ${tokens}`;

console.log(PROVENANCE);
console.log("effort  correct  cost (USD)  mean delay  reasoning tokens");
for (const r of rows) {
  console.log(
    line(r.effort, r.correct, r.costUsd, r.meanLatencyMs, r.reasoningTokens),
  );
}
console.log(
  line(
    "router",
    sum((r) => r.correct),
    sum((r) => r.costUsd),
    sum((r) => r.meanLatencyMs) / QUESTIONS.length,
    sum((r) => r.reasoningTokens),
  ),
);
console.log(
  `routes: ${QUESTIONS.map((q, i) => `${q.id}=${routes[i]}`).join(" ")}`,
);
