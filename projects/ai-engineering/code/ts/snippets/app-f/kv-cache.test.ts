import { describe, expect, it } from "vitest";
import { decodeStep, type KvCache } from "./kv-cache.ts";

// Offline: only array arithmetic, no model, no provider, no key.
describe("Appendix F · KV-cache decode drill", () => {
  it("returns the value vector when only one key is cached", () => {
    const cache: KvCache = { k: [], v: [] };
    const out = decodeStep([1, 0], [1, 0], [0.2, 0.8], cache);
    expect(out).toHaveLength(2);
    expect(out[0]).toBeCloseTo(0.2, 10);
    expect(out[1]).toBeCloseTo(0.8, 10);
    expect(cache.k).toEqual([[1, 0]]);
    expect(cache.v).toEqual([[0.2, 0.8]]);
  });

  it("weights both cached values and keeps the result finite", () => {
    const cache: KvCache = { k: [], v: [] };
    decodeStep([1, 0], [1, 0], [0.2, 0.8], cache);
    const out = decodeStep([0, 1], [0, 1], [0.9, 0.1], cache);
    expect(out).toHaveLength(2);
    expect(out.every(Number.isFinite)).toBe(true);
    expect(out[0]).toBeCloseTo(0.6688, 3);
    expect(out[1]).toBeCloseTo(0.3312, 3);
    expect(cache.k).toHaveLength(2);
  });
});
