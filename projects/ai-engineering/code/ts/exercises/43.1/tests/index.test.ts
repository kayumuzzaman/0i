import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 43.1: Tenant Quota Enforcer", () => {
  it("allows consumption within quota limit", () => {
    const res = exMod.checkQuota(2000, 500, 5000);
    expect(res.allowed).toBe(true);
    expect(res.remaining).toBe(2500);
  });

  it("rejects consumption exceeding quota limit", () => {
    const res = exMod.checkQuota(4800, 500, 5000);
    expect(res.allowed).toBe(false);
    expect(res.remaining).toBe(200);
  });
});
