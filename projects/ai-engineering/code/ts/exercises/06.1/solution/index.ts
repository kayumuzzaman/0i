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

const DAYS_PER_MONTH = 30;

export function estimate(
  model: Model,
  usage: Usage,
  requestsPerDay: number,
): Estimate {
  if (!Number.isSafeInteger(requestsPerDay) || requestsPerDay < 0) {
    throw new Error("requestsPerDay must be a nonnegative whole number");
  }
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
  return {
    perRequestUsd,
    monthlyUsd: perRequestUsd * requestsPerDay * DAYS_PER_MONTH,
  };
}
