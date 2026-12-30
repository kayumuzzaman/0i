import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const ex = await load<typeof ExModule>("index");
const half = () => 0.5; // a fixed "random" draw keeps the tests exact
const resp = (status: number | null, headers: Record<string, string> = {}) => ({
  status,
  headers,
});

describe("Exercise 35.2: a retry policy that reads the provider's own signals", () => {
  it("retries only retryable failures", () => {
    const policy = new ex.RetryPolicy();
    for (const status of [null, 408, 409, 429, 500, 503, 529]) {
      expect(policy.decide(0, resp(status), half).retry).toBe(true);
    }
    for (const status of [200, 400, 401, 403, 404, 413]) {
      expect(policy.decide(0, resp(status), half).retry).toBe(false);
    }
  });

  it("lets the provider's header win", () => {
    const policy = new ex.RetryPolicy();
    expect(
      policy.decide(0, resp(500, { "x-should-retry": "false" }), half).retry,
    ).toBe(false);
    expect(
      policy.decide(0, resp(400, { "x-should-retry": "true" }), half).retry,
    ).toBe(true);
  });

  it("doubles the backoff with full jitter and stops at the cap", () => {
    const policy = new ex.RetryPolicy(10);
    const delays = [0, 1, 2, 3, 4, 5, 6].map(
      (a) => policy.decide(a, resp(529), half).delayS,
    );
    expect(delays).toEqual([0.25, 0.5, 1, 2, 4, 4, 4]);
    expect(policy.decide(3, resp(529), () => 0).delayS).toBe(0);
  });

  it("obeys retry-after unless it is too long", () => {
    const policy = new ex.RetryPolicy();
    const d = policy.decide(0, resp(429, { "retry-after": "3" }), half);
    expect(d.retry).toBe(true);
    expect(d.delayS).toBeCloseTo(3, 9);
    expect(
      policy.decide(0, resp(429, { "retry-after": "120" }), half).retry,
    ).toBe(false);
    // HTTP also allows a date here. A value that is not a number of seconds means the usual backoff.
    for (const value of [
      "Wed, 21 Oct 2026 07:28:00 GMT",
      "soon",
      "",
      "-5",
      "nan",
    ]) {
      const d = policy.decide(0, resp(429, { "retry-after": value }), half);
      expect(d).toMatchObject({ retry: true, delayS: 0.25 });
    }
  });

  it("respects the retry budget", () => {
    const policy = new ex.RetryPolicy(2);
    expect(policy.decide(1, resp(529), half).retry).toBe(true);
    expect(policy.decide(2, resp(529), half).retry).toBe(false);
  });
});
