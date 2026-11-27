export type Rates = {
  priceIn: number; // USD per million tokens
  priceOut: number;
  priceCachedIn: number | null;
};
export type Model = Rates & {
  longContext: (Rates & { aboveTokens: number }) | null;
};
export type Usage = {
  inputTokens: number; // the whole prompt, cached tokens included
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number; // billed as output
};
export type Estimate = { perRequestUsd: number; monthlyUsd: number };

/**
 * The per-request price below already works: a prompt over `longContext.aboveTokens`
 * reprices the whole request, and cached tokens use `priceCachedIn`.
 *
 * YOUR CHANGE: add the monthly estimate. `monthlyUsd` must be
 * `perRequestUsd * requestsPerDay * 30` (a 30-day month; each request is priced on
 * its own prompt, never on the day's total). Today it returns the price of a single
 * request. Contract (the tests check exactly this): throw an Error when
 * `requestsPerDay` is not a nonnegative safe integer.
 */
export function estimate(
  model: Model,
  usage: Usage,
  requestsPerDay: number,
): Estimate {
  const long = model.longContext;
  const rates =
    long !== null && usage.inputTokens > long.aboveTokens ? long : model;
  if (usage.cachedInputTokens > 0 && rates.priceCachedIn === null) {
    throw new Error("no cached-input price confirmed for this model");
  }
  const uncached = usage.inputTokens - usage.cachedInputTokens;
  const perRequestUsd =
    (uncached / 1e6) * rates.priceIn +
    (usage.cachedInputTokens / 1e6) * (rates.priceCachedIn ?? 0) +
    ((usage.outputTokens + usage.thinkingTokens) / 1e6) * rates.priceOut;
  void requestsPerDay;
  return { perRequestUsd, monthlyUsd: perRequestUsd };
}
