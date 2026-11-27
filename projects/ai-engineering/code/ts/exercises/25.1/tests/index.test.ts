import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 25.1: Vision Token Calculator", () => {
  it("calculates baseline cost for low detail mode", () => {
    expect(exMod.calculateImageTokens(1920, 1080, "low")).toBe(85);
    expect(exMod.calculateImageTokens(512, 512, "low")).toBe(85);
  });

  it("calculates tiled cost for high detail mode", () => {
    // 512x512 -> 1 tile -> 85 + 170 = 255
    expect(exMod.calculateImageTokens(512, 512, "high")).toBe(255);

    // 1024x1024 -> 2x2 = 4 tiles -> 85 + 4 * 170 = 765
    expect(exMod.calculateImageTokens(1024, 1024, "high")).toBe(765);

    // 1000x500 -> 2x1 = 2 tiles -> 85 + 2 * 170 = 425
    expect(exMod.calculateImageTokens(1000, 500, "high")).toBe(425);
  });

  it("resizes before tiling", () => {
    // Regression: raw tiling of a 2048x2048 image over-counts by 3.7x.
    expect(exMod.calculateImageTokens(2048, 2048, "high")).toBe(765);
    expect(exMod.calculateImageTokens(4096, 2048, "high")).toBe(1105);
    expect(exMod.calculateImageTokens(10000, 10000, "high")).toBe(765);
  });
});
