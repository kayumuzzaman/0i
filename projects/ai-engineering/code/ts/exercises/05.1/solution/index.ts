export type Budget = { used: number; remaining: number; fits: boolean };

/** Counts are supplied by a tokenizer/accounting layer, not estimated from words. */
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
  const remaining = window - used;
  return { used, remaining, fits: remaining >= 0 };
}
