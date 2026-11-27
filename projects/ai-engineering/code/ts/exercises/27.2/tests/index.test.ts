import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 27.2: LoRA Parameter Calculator", () => {
  it("calculates LoRA parameters for 4096 hidden dim with rank 16", () => {
    const stats = exMod.computeLoraStats({
      dIn: 4096,
      dOut: 4096,
      r: 16,
      alpha: 32,
    });

    expect(stats.baseParams).toBe(16777216); // 4096 * 4096
    expect(stats.adapterParams).toBe(131072); // 4096*16 + 16*4096
    expect(stats.paramReductionPercent).toBeCloseTo(99.21875, 4);
    expect(stats.scalingFactor).toBe(2.0); // 32 / 16
  });

  it("handles multiple target modules (e.g. q, k, v, o across layers)", () => {
    const stats = exMod.computeLoraStats({
      dIn: 2048,
      dOut: 2048,
      r: 8,
      alpha: 16,
      targetModules: 4,
    });

    expect(stats.baseParams).toBe(2048 * 2048 * 4);
    expect(stats.adapterParams).toBe((2048 * 8 + 8 * 2048) * 4);
    expect(stats.scalingFactor).toBe(2.0);
  });

  it("rejects non-positive dimensions or rank", () => {
    expect(() => {
      exMod.computeLoraStats({ dIn: -10, dOut: 100, r: 8, alpha: 16 });
    }).toThrow();
  });
});
