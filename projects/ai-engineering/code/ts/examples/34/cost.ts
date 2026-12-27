/**
 * Chapter 34: what a feature costs, worked from the provider's price list.
 *
 * Prices are US dollars per million tokens, copied from Anthropic's pricing page on
 * 27 December 2026 (see the chapter's Verified detail box). The traffic numbers are the
 * chapter's EXAMPLE workload for Lore, not measurements. Prints the same lines as cost.py.
 */

// #region prices
export interface Price {
  model: string;
  input: number; // $ per million uncached input tokens
  output: number;
  cacheWrite5m: number; // writing a prefix to the 5-minute cache
  cacheRead: number; // a cache hit
}

export const PRICES: Record<string, Price> = {
  sonnet: {
    model: "claude-sonnet-5-6",
    input: 2,
    output: 10,
    cacheWrite5m: 2.5,
    cacheRead: 0.1,
  },
  haiku: {
    model: "claude-haiku-5-5",
    input: 0.1,
    output: 0.5,
    cacheWrite5m: 0.125,
    cacheRead: 0.01,
  },
  haikuLong: {
    model: "claude-haiku-5-5 (prompt over 100k)",
    input: 0.5,
    output: 2.5,
    cacheWrite5m: 0.625,
    cacheRead: 0.05,
  },
};
export const BATCH_DISCOUNT = 0.5; // the Batch API charges half, input and output
// #endregion prices

// #region estimate
export interface Usage {
  cachedPrefix: number; // tokens of the shared prefix (system prompt, tools, examples)
  freshInput: number; // tokens that change per request (question, retrieved chunks)
  output: number;
}

/** Cost of one request. `cache` is "none", "write" (first request) or "hit". */
export function requestCost(
  u: Usage,
  p: Price,
  cache: "none" | "write" | "hit",
  batch = false,
): number {
  const prefixRate =
    cache === "none"
      ? p.input
      : cache === "write"
        ? p.cacheWrite5m
        : p.cacheRead;
  const dollars =
    (u.cachedPrefix * prefixRate +
      u.freshInput * p.input +
      u.output * p.output) /
    1_000_000;
  return batch ? dollars * BATCH_DISCOUNT : dollars;
}

/** Average cost when a fraction `hitRate` of requests find the prefix in the cache. */
export function blendedCost(u: Usage, p: Price, hitRate: number): number {
  return (
    hitRate * requestCost(u, p, "hit") +
    (1 - hitRate) * requestCost(u, p, "write")
  );
}
// #endregion estimate

// #region scenarios
export function scenarios(): string[] {
  const chat: Usage = { cachedPrefix: 5_000, freshInput: 1_500, output: 350 };
  const perMonth = 200_000; // Lore's chat requests in a month (EXAMPLE)
  const hitRate = 0.95; // assumed: steady traffic keeps the 5-minute cache warm
  const sonnetNone = requestCost(chat, PRICES.sonnet, "none");
  const sonnetCached = blendedCost(chat, PRICES.sonnet, hitRate);
  const haikuCached = blendedCost(chat, PRICES.haiku, hitRate);
  const routed = 0.3 * sonnetCached + 0.7 * haikuCached;
  const money = (x: number) => `$${x.toFixed(6)}`;
  const month = (x: number) => `$${(x * perMonth).toFixed(2).padStart(9)}`;
  const out = [
    `chat request: ${chat.cachedPrefix} prefix + ${chat.freshInput} fresh input + ${chat.output} output tokens, ${perMonth} a month`,
    `A  Sonnet, no caching               ${money(sonnetNone)} a request  ${month(sonnetNone)} a month`,
    `B  Sonnet, prefix cached (95% hits) ${money(sonnetCached)} a request  ${month(sonnetCached)} a month`,
    `C  B, with 70% routed to Haiku      ${money(routed)} a request  ${month(routed)} a month`,
  ];
  const summary: Usage = { cachedPrefix: 0, freshInput: 2_000, output: 200 };
  const nightly = 100_000;
  const realtime = requestCost(summary, PRICES.sonnet, "none") * nightly;
  const batched = requestCost(summary, PRICES.sonnet, "none", true) * nightly;
  out.push(
    `nightly summaries of ${nightly} tickets on Sonnet: realtime $${realtime.toFixed(2)}, Batch API $${batched.toFixed(2)}`,
  );
  const long: Usage = { cachedPrefix: 0, freshInput: 120_000, output: 1_000 };
  out.push(
    `one 120k-token prompt: Haiku ${money(requestCost(long, PRICES.haikuLong, "none"))}, Sonnet ${money(requestCost(long, PRICES.sonnet, "none"))}`,
  );
  return out;
}
// #endregion scenarios

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const line of scenarios()) console.log(line);
}
