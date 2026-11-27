import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 35.1: Multi-Tenant Token Quota & Cost Attribution Tracker", () => {
  it("tracks token consumption and costs within quota limit", () => {
    const tracker = new exMod.TenantQuotaTracker();
    tracker.registerTenant("acme-corp", 10_000, 0.00002);

    const r1 = tracker.consumeTokens("acme-corp", 4_000);
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(6_000);
    expect(r1.costUsd).toBeCloseTo(0.08);

    const r2 = tracker.consumeTokens("acme-corp", 5_000);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(1_000);
    expect(r2.costUsd).toBeCloseTo(0.18);
  });

  it("blocks consumption when quota is exceeded", () => {
    const tracker = new exMod.TenantQuotaTracker();
    tracker.registerTenant("startup-dev", 1_000, 0.00001);

    tracker.consumeTokens("startup-dev", 800);
    const breach = tracker.consumeTokens("startup-dev", 300); // 800 + 300 = 1100 > 1000

    expect(breach.allowed).toBe(false);
    expect(breach.remaining).toBe(200);

    const usage = tracker.getTenantUsage("startup-dev");
    expect(usage?.tokensUsed).toBe(800);
  });

  it("resets period and returns accurate usage summary", () => {
    const tracker = new exMod.TenantQuotaTracker();
    tracker.registerTenant("enterprise-x", 5_000, 0.00005);
    tracker.consumeTokens("enterprise-x", 4_000);

    tracker.resetPeriod("enterprise-x");
    const usage = tracker.getTenantUsage("enterprise-x");
    expect(usage?.tokensUsed).toBe(0);
    expect(usage?.remaining).toBe(5_000);

    const r3 = tracker.consumeTokens("enterprise-x", 2_000);
    expect(r3.allowed).toBe(true);
    expect(r3.remaining).toBe(3_000);
  });
});
