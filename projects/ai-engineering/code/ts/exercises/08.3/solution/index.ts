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
const LEVELS = new Set<string>(["none", "low", "medium", "high"]);

export class EffortLearner {
  readonly #efforts: Effort[];
  readonly #target: number;
  readonly #minTrials: number;
  readonly #counts = new Map<string, Stats>();

  constructor({ efforts, target, minTrials }: LearnerOptions) {
    if (
      efforts.length === 0 ||
      new Set(efforts).size !== efforts.length ||
      !efforts.every((e) => LEVELS.has(e))
    ) {
      throw new Error(
        "efforts must be distinct levels: none, low, medium, high",
      );
    }
    if (!(typeof target === "number" && target > 0 && target <= 1)) {
      throw new Error("target must be a number above 0 and at most 1");
    }
    if (!Number.isInteger(minTrials) || minTrials < 1) {
      throw new Error("minTrials must be a positive integer");
    }
    this.#efforts = [...efforts];
    this.#target = target;
    this.#minTrials = minTrials;
  }

  #key(category: string, effort: Effort): string {
    if (!this.#efforts.includes(effort)) {
      throw new Error(`effort ${effort} is not one of this learner's levels`);
    }
    return JSON.stringify([category, effort]);
  }

  record(category: string, effort: Effort, success: boolean): void {
    const key = this.#key(category, effort);
    const { trials, successes } = this.#counts.get(key) ?? {
      trials: 0,
      successes: 0,
    };
    this.#counts.set(key, {
      trials: trials + 1,
      successes: successes + (success ? 1 : 0),
    });
  }

  stats(category: string, effort: Effort): Stats {
    const found = this.#counts.get(this.#key(category, effort));
    return found ? { ...found } : { trials: 0, successes: 0 };
  }

  // #region choose
  choose(category: string): Effort {
    let best = this.#efforts[0];
    let bestRate = -1;
    for (const effort of this.#efforts) {
      const { trials, successes } = this.stats(category, effort);
      if (trials < this.#minTrials) return effort; // explore
      const rate = successes / trials;
      if (rate >= this.#target) return effort; // cheapest good-enough level
      if (rate > bestRate) [best, bestRate] = [effort, rate];
    }
    return best; // nothing reached the target: the best rate seen
  }
  // #endregion choose
}
