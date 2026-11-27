import type { Effort, Price, Question } from "../recordings.ts";

export type EffortSummary = {
  effort: Effort;
  correct: number;
  total: number;
  accuracy: number; // correct / total
  costUsd: number; // the whole question set at this effort
  meanLatencyMs: number;
  reasoningTokens: number; // summed over the question set
};

export type TaskAnalysis = { complexity: number; steps: number };
export type RoutingPolicy = {
  // The complexity at which each level starts; below `low` routes to "none".
  thresholds: { low: number; medium: number; high: number };
  multiStep: number; // a task with at least this many steps gets at least "medium"
  maxCostUsd: number; // per request
  maxLatencyMs: number; // per request
  estimates: Record<Effort, { costUsd: number; latencyMs: number }>;
};

/**
 * Checkpoint 1: compare answers with and without thinking.
 * An answer is correct when it equals `expected` after trimming, collapsing
 * runs of whitespace to one space, ignoring case and dropping one trailing ".".
 * Return the ids of questions whose answers at efforts `a` and `b` differ
 * under the same normalisation, in question order.
 */
export function isCorrect(answer: string, expected: string): boolean {
  void answer;
  void expected;
  throw new Error("Implement isCorrect");
}

export function answersDiffer(
  questions: Question[],
  a: Effort,
  b: Effort,
): string[] {
  void questions;
  void a;
  void b;
  throw new Error("Implement answersDiffer");
}

/**
 * Checkpoint 2: summarise each effort in `efforts`, in that order.
 * Cost is (input tokens × input price + (reasoning + output tokens) × output
 * price) / 1,000,000: reasoning tokens are billed as output even when hidden.
 * Throw an Error for an empty question list, an empty effort list, or a
 * question with no recording for a requested effort (the wording is yours).
 */
export function compareReasoning(
  questions: Question[],
  efforts: Effort[],
  price: Price,
): EffortSummary[] {
  void questions;
  void efforts;
  void price;
  throw new Error("Implement compareReasoning");
}

/**
 * Checkpoint 3: route a task to an effort level.
 * 1. Pick the highest level whose threshold the complexity reaches (>=);
 *    below `thresholds.low` the answer is "none".
 * 2. If steps >= policy.multiStep, raise the level to at least "medium".
 * 3. While the level's estimate exceeds maxCostUsd or maxLatencyMs, step down
 *    one level. Equal to a limit fits. If even "none" does not fit, throw.
 * Throw an Error when complexity is not a number from 0 to 1 or steps is not a
 * positive integer (the wording is yours).
 */
export function routeEffort(task: TaskAnalysis, policy: RoutingPolicy): Effort {
  void task;
  void policy;
  throw new Error("Implement routeEffort");
}
