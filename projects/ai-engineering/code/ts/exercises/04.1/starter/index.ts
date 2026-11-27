/** Prices in US dollars. */
export type Price = { inputPer1K: number; outputPer1K: number };

/**
 * Estimates the cost of one request from its token counts.
 *
 * This starter works, but it reads prices quoted per thousand tokens. YOUR CHANGE:
 * providers quote prices per million tokens (MTok). Change the price input to
 * `{ inputPerMTok, outputPerMTok }`, in dollars per million tokens, and change the
 * arithmetic to match: 1,000,000 input tokens at inputPerMTok 2 cost 2 dollars.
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
  for (const p of [price.inputPer1K, price.outputPer1K]) {
    if (!Number.isFinite(p) || p < 0) {
      throw new Error("prices must be finite and nonnegative");
    }
  }
  return (
    (tokensIn / 1000) * price.inputPer1K +
    (tokensOut / 1000) * price.outputPer1K
  );
}
