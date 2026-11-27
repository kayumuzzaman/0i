/**
 * Exercise 11.1 · watch the packer drop things — the reference solution.
 *
 * The TypeScript twin lives in ``code/py/exercises/11.1/solution/index.py`` and
 * the two agree name for name and value for value.
 */

/** One source the packer did not fit, and why it did not fit. */
export type Dropped = {
  /** A short name, used in the drop reasons. */
  id: string;
  /** Why it was dropped: "budget" or "reserve". */
  reason: string;
};

/**
 * The budget to hand the packer, in tokens.
 *
 * The rounding is down, so the packed context never goes over the percentage.
 */
export function budgetForPercent(
  windowTokens: number,
  percent: number,
): number {
  if (!Number.isFinite(windowTokens) || windowTokens < 0) {
    throw new RangeError("the window must be a nonnegative number of tokens");
  }
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError("the percentage must be between 0 and 100");
  }
  return Math.floor((windowTokens * percent) / 100);
}

/**
 * The dropped sources as one short line each: ``id: reason``.
 */
export function dropSummary(dropped: Dropped[]): string[] {
  return dropped.map((item) => `${item.id}: ${item.reason}`);
}
