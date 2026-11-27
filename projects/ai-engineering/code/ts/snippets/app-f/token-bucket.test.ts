import { describe, expect, it } from "vitest";
import { allow, type Bucket } from "./token-bucket.ts";

// Offline: pure arithmetic on a state object.
describe("Appendix F · token-bucket drill", () => {
  it("spends the burst then refills at the stated rate", () => {
    const state: Bucket = { tokens: 2, lastMs: 0 };
    expect(allow(0, 1, 2, state)).toBe(true);
    expect(allow(100, 1, 2, state)).toBe(true);
    expect(allow(200, 1, 2, state)).toBe(false);
    expect(allow(1200, 1, 2, state)).toBe(true);
    expect(state.tokens).toBeCloseTo(0.2, 10);
  });

  it("never lends more than the capacity", () => {
    const state: Bucket = { tokens: 0, lastMs: 0 };
    expect(allow(10_000, 5, 2, state)).toBe(true);
    expect(state.tokens).toBe(1);
  });
});
