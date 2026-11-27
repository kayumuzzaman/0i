/**
 * Exercise 11.1 · watch the packer drop things.
 *
 * The packer from Lab 11 fits sources into a token budget. This exercise asks
 * you to add the two small pieces a real application puts around it: a way to
 * size the budget from a **percentage** of the window, and a way to show the
 * drop reasons.
 *
 * YOUR TASK: implement ``budgetForPercent`` and ``dropSummary``. The
 * signatures and the error types are fixed by the docstrings below and by the
 * tests; the starter throws an ``Error`` everywhere.
 *
 * The token count is the shared one from ``code/ts/shared/prompts/builder.ts``:
 * ``estimateTokens(text) = ceil(utf8 bytes / 4)``. Use it; do not write a
 * second token counter. The Python twin lives in
 * ``code/py/exercises/11.1/starter/index.ts`` and the two agree name for name
 * and value for value.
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
 * - ``windowTokens`` is the size of the whole context window, in tokens. It
 *   must be a nonnegative number: else raise ``RangeError``.
 * - ``percent`` is how much of that window the context may use: a number from
 *   0 to 100. A value outside that range raises ``RangeError``.
 * - The result is ``floor(windowTokens * percent / 100)``. The rounding is
 *   down, so the packed context never goes over the percentage.
 */
export function budgetForPercent(
  windowTokens: number,
  percent: number,
): number {
  void [windowTokens, percent];
  throw new Error("Implement exercise 11.1 budgetForPercent");
}

/**
 * The dropped sources as one short line each: ``id: reason``.
 *
 * - The sources keep the order they were given in.
 * - A source with no id contributes an empty id, so the line starts with the
 *   reason: ``": budget"``.
 */
export function dropSummary(dropped: Dropped[]): string[] {
  void dropped;
  throw new Error("Implement exercise 11.1 dropSummary");
}
