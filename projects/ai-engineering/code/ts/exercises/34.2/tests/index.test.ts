import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 34.2: Model Router with Latency Budget & Circuit Breaker", () => {
  const fast: ExModule.ModelSpec = {
    name: "claude-3-5-haiku",
    expectedLatencyMs: 200,
    costPer1kTokens: 0.001,
  };
  const reasoning: ExModule.ModelSpec = {
    name: "claude-3-5-sonnet",
    expectedLatencyMs: 800,
    costPer1kTokens: 0.015,
  };

  it("routes to fast model when budget is tight (< 800ms)", () => {
    const router = new exMod.LatencyBudgetRouter(fast, reasoning);
    const decision = router.route(1000, 400);
    expect(decision.selectedModel).toBe("claude-3-5-haiku");
    expect(decision.fallbackUsed).toBe(false);
    expect(decision.estimatedCost).toBeCloseTo(0.001);
  });

  it("routes to reasoning model when budget is generous (>= 800ms)", () => {
    const router = new exMod.LatencyBudgetRouter(fast, reasoning);
    const decision = router.route(1000, 1000);
    expect(decision.selectedModel).toBe("claude-3-5-sonnet");
    expect(decision.fallbackUsed).toBe(false);
    expect(decision.estimatedCost).toBeCloseTo(0.015);
  });

  it("falls back to fast model when reasoning model trips circuit breaker", () => {
    const router = new exMod.LatencyBudgetRouter(fast, reasoning);

    // Fail 1
    const d1 = router.route(1000, 1000, false, true, 100);
    expect(d1.selectedModel).toBe("claude-3-5-haiku");
    expect(d1.fallbackUsed).toBe(true);

    // Fail 2 -> trips reasoning breaker to OPEN
    const _d2 = router.route(1000, 1000, false, true, 200);
    expect(router.reasoningBreaker.state).toBe("OPEN");

    // Next request routes directly to fallback without trying reasoning
    const d3 = router.route(1000, 1000, false, false, 300);
    expect(d3.selectedModel).toBe("claude-3-5-haiku");
    expect(d3.fallbackUsed).toBe(true);
  });
});
