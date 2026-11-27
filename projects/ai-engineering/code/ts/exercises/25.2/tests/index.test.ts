import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 25.2: Provenance Attribution Verifier", () => {
  it("approves valid normalized bounding boxes", () => {
    expect(exMod.verifyBoundingBox([100, 150, 200, 350], 1000)).toBe(true);
    expect(exMod.verifyBoundingBox([0, 0, 1000, 1000], 1000)).toBe(true);
  });

  it("rejects inverted, out-of-bounds, or degenerate bounding boxes", () => {
    // Inverted coordinates (ymin > ymax)
    expect(exMod.verifyBoundingBox([300, 100, 200, 400], 1000)).toBe(false);

    // Negative coordinate
    expect(exMod.verifyBoundingBox([-10, 50, 100, 200], 1000)).toBe(false);

    // Exceeds max coordinate
    expect(exMod.verifyBoundingBox([100, 100, 1050, 500], 1000)).toBe(false);

    // Degenerate (zero area: ymin === ymax)
    expect(exMod.verifyBoundingBox([100, 100, 100, 200], 1000)).toBe(false);
  });
});
