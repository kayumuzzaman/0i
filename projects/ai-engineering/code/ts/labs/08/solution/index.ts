import type { Effort, Price, Question } from "../recordings.ts";

export type EffortSummary = {
  effort: Effort;
  correct: number;
  total: number;
  accuracy: number;
  costUsd: number;
  meanLatencyMs: number;
  reasoningTokens: number;
};

export type TaskAnalysis = { complexity: number; steps: number };
export type RoutingPolicy = {
  thresholds: { low: number; medium: number; high: number };
  multiStep: number;
  maxCostUsd: number;
  maxLatencyMs: number;
  estimates: Record<Effort, { costUsd: number; latencyMs: number }>;
};

const LADDER: Effort[] = ["none", "low", "medium", "high"];

// #region normalise
function normalise(text: string): string {
  const flat = text.trim().replace(/\s+/g, " ").toLowerCase();
  return flat.endsWith(".") ? flat.slice(0, -1) : flat;
}
// #endregion normalise

export function isCorrect(answer: string, expected: string): boolean {
  return normalise(answer) === normalise(expected);
}

export function answersDiffer(
  questions: Question[],
  a: Effort,
  b: Effort,
): string[] {
  return questions
    .filter((q) => !isCorrect(q.runs[a].answer, q.runs[b].answer))
    .map((q) => q.id);
}

// #region compare
export function compareReasoning(
  questions: Question[],
  efforts: Effort[],
  price: Price,
): EffortSummary[] {
  if (questions.length === 0) throw new Error("no questions to compare");
  if (efforts.length === 0) throw new Error("no effort levels to compare");
  return efforts.map((effort) => {
    let correct = 0;
    let cost = 0;
    let latency = 0;
    let reasoning = 0;
    for (const q of questions) {
      const run = q.runs[effort];
      if (!run) throw new Error(`${q.id} has no recording at ${effort}`);
      if (isCorrect(run.answer, q.expected)) correct++;
      // Reasoning tokens are billed as output, even when you never see them.
      const output = run.reasoningTokens + run.outputTokens;
      cost +=
        run.inputTokens * price.inputPerMTok + output * price.outputPerMTok;
      latency += run.latencyMs;
      reasoning += run.reasoningTokens;
    }
    const total = questions.length;
    return {
      effort,
      correct,
      total,
      accuracy: correct / total,
      costUsd: cost / 1_000_000,
      meanLatencyMs: latency / total,
      reasoningTokens: reasoning,
    };
  });
}
// #endregion compare

// #region route
export function routeEffort(task: TaskAnalysis, policy: RoutingPolicy): Effort {
  const { complexity, steps } = task;
  if (!Number.isFinite(complexity) || complexity < 0 || complexity > 1) {
    throw new Error("complexity must be a number from 0 to 1");
  }
  if (!Number.isInteger(steps) || steps < 1) {
    throw new Error("steps must be a positive integer");
  }
  const { low, medium, high } = policy.thresholds;
  let level = 0; // "none"
  if (complexity >= low) level = 1;
  if (complexity >= medium) level = 2;
  if (complexity >= high) level = 3;
  if (steps >= policy.multiStep) level = Math.max(level, 2); // multi-step work
  for (; level >= 0; level--) {
    const estimate = policy.estimates[LADDER[level]];
    if (
      estimate.costUsd <= policy.maxCostUsd &&
      estimate.latencyMs <= policy.maxLatencyMs
    ) {
      return LADDER[level];
    }
  }
  throw new Error("no effort level fits the cost and latency budget");
}
// #endregion route
