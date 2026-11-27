import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 43.2: Canary Circuit Breaker", () => {
  it("trips circuit breaker after exceeding consecutive error threshold", () => {
    const breaker = new exMod.CanaryCircuitBreaker(3);
    expect(breaker.isTripped()).toBe(false);

    breaker.recordOutcome(false);
    breaker.recordOutcome(false);
    expect(breaker.isTripped()).toBe(false);

    breaker.recordOutcome(true); // reset
    expect(breaker.isTripped()).toBe(false);

    breaker.recordOutcome(false);
    breaker.recordOutcome(false);
    breaker.recordOutcome(false); // 3 consecutive failures
    expect(breaker.isTripped()).toBe(true);

    breaker.reset();
    expect(breaker.isTripped()).toBe(false);
  });
});
