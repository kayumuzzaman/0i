import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { estimate } = await load<typeof Solution>("index");

const plain = {
  priceIn: 2,
  priceOut: 10,
  priceCachedIn: 0.1,
  longContext: null,
};
const tiered = {
  priceIn: 0.1,
  priceOut: 0.5,
  priceCachedIn: 0.01,
  longContext: {
    aboveTokens: 100_000,
    priceIn: 0.5,
    priceOut: 2.5,
    priceCachedIn: 0.05,
  },
};
const usage = {
  inputTokens: 20_000,
  cachedInputTokens: 15_000,
  outputTokens: 600,
  thinkingTokens: 0,
};

it("keeps the per-request price: uncached, cached and output tokens each at their own rate", () => {
  // 5,000 x $2 + 15,000 x $0.10 + 600 x $10, per million tokens
  expect(estimate(plain, usage, 1).perRequestUsd).toBeCloseTo(0.0175, 10);
});
it("multiplies the per-request price by requests per day and a 30-day month", () => {
  const e = estimate(plain, usage, 200);
  expect(e.perRequestUsd).toBeCloseTo(0.0175, 10);
  expect(e.monthlyUsd).toBeCloseTo(0.0175 * 200 * 30, 8);
});
it("is zero for zero requests a day", () => {
  expect(estimate(plain, usage, 0).monthlyUsd).toBe(0);
});
it("prices each request on its own prompt, not on the daily total", () => {
  const e = estimate(
    tiered,
    { ...usage, inputTokens: 90_000, cachedInputTokens: 0 },
    5_000,
  );
  // 90,000 tokens is under the 100,000 threshold even though 5,000 requests are not
  expect(e.perRequestUsd).toBeCloseTo(
    (90_000 / 1e6) * 0.1 + (600 / 1e6) * 0.5,
    10,
  );
});
it("uses the long-context rates for a request over the threshold", () => {
  const e = estimate(
    tiered,
    { ...usage, inputTokens: 150_000, cachedInputTokens: 120_000 },
    10,
  );
  const perRequest =
    (30_000 / 1e6) * 0.5 + (120_000 / 1e6) * 0.05 + (600 / 1e6) * 2.5;
  expect(e.perRequestUsd).toBeCloseTo(perRequest, 10);
  expect(e.monthlyUsd).toBeCloseTo(perRequest * 10 * 30, 8);
});
it("rejects a requests-per-day figure that is not a nonnegative whole number", () => {
  for (const n of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => estimate(plain, usage, n)).toThrow(Error);
  }
});
