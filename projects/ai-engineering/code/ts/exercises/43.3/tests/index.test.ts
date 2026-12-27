import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 43.3: Model Migration Evaluator", () => {
  it("approves promotion when candidate exceeds minimum delta", () => {
    const res = exMod.evaluateMigration([0.8, 0.85], [0.9, 0.95], 0.05);
    expect(res.promote).toBe(true);
    expect(res.delta).toBe(0.1);
  });

  it("rejects promotion when candidate does not satisfy minimum improvement", () => {
    const res = exMod.evaluateMigration([0.8, 0.85], [0.82, 0.84], 0.05);
    expect(res.promote).toBe(false);
    expect(res.delta).toBeLessThan(0.05);
  });

  it("does not promote on an empty list of scores", () => {
    expect(exMod.evaluateMigration([], [0.9], 0).promote).toBe(false);
    expect(exMod.evaluateMigration([0.8], [], -1).promote).toBe(false);
  });
});
