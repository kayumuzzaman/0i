import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");
const T = true;
const F = false;

describe("Exercise 30.1: measured pass@k and pass^k", () => {
  it("measures one task by drawing without replacement", () => {
    const r = exMod.measureReliability([[T, T, T, T, F]], 2);
    expect(r.pooledP).toBeCloseTo(0.8, 10);
    expect(r.passHatK).toBeCloseTo(0.6, 10); // C(4,2)/C(5,2) = 6/10
    expect(r.passAtK).toBe(1); // only one failure: any two draws include a pass
    expect(r.predictedPassHatK).toBeCloseTo(0.64, 10);
  });

  it("says pass^5 is 0 when one of five trials failed", () => {
    const r = exMod.measureReliability([[T, T, T, T, F]], 5);
    expect(r.passHatK).toBe(0);
    expect(r.predictedPassHatK).toBeCloseTo(0.32768, 10);
  });

  it("averages over tasks, so clustered failures stay visible", () => {
    // Same pooled rate (0.75) two ways: failures spread, or all on one task.
    const spread = exMod.measureReliability(
      [
        [T, T, T, F],
        [T, T, T, F],
      ],
      4,
    );
    const clustered = exMod.measureReliability(
      [
        [T, T, T, T],
        [T, T, F, F],
      ],
      4,
    );
    expect(spread.pooledP).toBeCloseTo(clustered.pooledP, 10);
    expect(spread.passHatK).toBe(0);
    expect(clustered.passHatK).toBeCloseTo(0.5, 10);
    expect(clustered.passAtK).toBe(1);
  });

  it("matches the chapter's six tasks", () => {
    const task = (passes: number) =>
      Array.from({ length: 8 }, (_, i) => i < passes);
    const six = [8, 3, 6, 8, 6, 7].map(task);
    const r = exMod.measureReliability(six, 8);
    expect(r.passHatK).toBeCloseTo(2 / 6, 10);
    expect(exMod.measureReliability(six, 4).passHatK).toBeCloseTo(0.4881, 4);
  });

  it("refuses to measure pass^k with fewer than k trials", () => {
    expect(() => exMod.measureReliability([[T, T, T]], 5)).toThrow();
    expect(() => exMod.measureReliability([], 1)).toThrow();
    expect(() => exMod.measureReliability([[T]], 0)).toThrow();
  });
});
