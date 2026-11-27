export type Budget = { used: number; remaining: number; fits: boolean };

/**
 * Counts come from a tokenizer or accounting layer, not from word estimates.
 *
 * This starter works for budgets that fit. YOUR CHANGE: when the allocation is
 * over budget it hides the size of the problem. Make `remaining` report the
 * deficit as a negative number (window 100, used 101 -> remaining -1), and keep
 * `fits` true exactly when `remaining` is zero or more.
 *
 * Contract (the tests check exactly this): throw an Error for a zero window, any
 * count that is not a nonnegative safe integer, and a total above the safe range.
 */
export function budget(
  window: number,
  inputParts: number[],
  output: number,
  margin: number,
): Budget {
  const counts = [window, ...inputParts, output, margin];
  if (counts.some((n) => !Number.isSafeInteger(n) || n < 0) || window === 0) {
    throw new Error(
      "counts must be nonnegative safe integers; window must be positive",
    );
  }
  const used = inputParts.reduce((a, b) => a + b, 0) + output + margin;
  if (!Number.isSafeInteger(used)) throw new Error("count overflow");
  const remaining = Math.max(0, window - used);
  return { used, remaining, fits: used <= window };
}
