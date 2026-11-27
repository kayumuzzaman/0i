export type Effort = "none" | "low" | "medium" | "high";
export type Stats = { trials: number; successes: number };
export type LearnerOptions = {
  efforts: Effort[]; // cheapest first, for example ["low", "medium", "high"]
  target: number; // the success rate a level must reach, above 0 and at most 1
  minTrials: number; // trials needed before a level's rate is trusted
};

/**
 * An effort router that learns from past results: a simple bandit that keeps
 * a success count for each (task category, effort level) pair.
 *
 * constructor: throw an Error (the wording is yours) when efforts is empty,
 *   repeats a level or holds a value other than "none", "low", "medium" or
 *   "high"; when target is not a number with 0 < target <= 1; or when
 *   minTrials is not a positive integer.
 * record(category, effort, success): add one trial (and one success if
 *   success is true). Throw an Error for an effort not in `efforts`.
 * stats(category, effort): the counts so far; { trials: 0, successes: 0 } for
 *   a pair never recorded. Throw an Error for an effort not in `efforts`.
 * choose(category): walk `efforts` in order (cheapest first).
 *   - A level with fewer than minTrials trials is returned at once (explore).
 *   - A level whose success rate (successes / trials) is at least target is
 *     returned at once (the cheapest level that is good enough).
 *   - If no level was returned, return the level with the highest success
 *     rate; on a tie, the earlier (cheaper) one.
 * Categories are independent of each other.
 */
export class EffortLearner {
  constructor(options: LearnerOptions) {
    void options;
    throw new Error("Implement EffortLearner");
  }

  record(category: string, effort: Effort, success: boolean): void {
    void category;
    void effort;
    void success;
    throw new Error("Implement record");
  }

  stats(category: string, effort: Effort): Stats {
    void category;
    void effort;
    throw new Error("Implement stats");
  }

  choose(category: string): Effort {
    void category;
    throw new Error("Implement choose");
  }
}
