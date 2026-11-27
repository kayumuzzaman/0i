/** Prices in US dollars per million tokens (MTok), as providers quote them. */
export type Price = { inputPerMTok: number; outputPerMTok: number };

/**
 * Estimates the cost of one request from its token counts.
 *
 * Contract (the tests check exactly this): throw an Error when a token count is not a
 * nonnegative safe integer, or a price is negative or not finite.
 */
export function estimateCost(
  tokensIn: number,
  tokensOut: number,
  price: Price,
): number {
  for (const n of [tokensIn, tokensOut]) {
    if (!Number.isSafeInteger(n) || n < 0) {
      throw new Error("token counts must be nonnegative integers");
    }
  }
  for (const p of [price.inputPerMTok, price.outputPerMTok]) {
    if (!Number.isFinite(p) || p < 0) {
      throw new Error("prices must be finite and nonnegative");
    }
  }
  return (
    (tokensIn / 1_000_000) * price.inputPerMTok +
    (tokensOut / 1_000_000) * price.outputPerMTok
  );
}
