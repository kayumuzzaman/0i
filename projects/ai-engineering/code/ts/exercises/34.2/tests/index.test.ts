import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 34.2: Model Router with Latency Budget & Circuit Breaker", () => {
  const fast: ExModule.ModelSpec = {
    name: "claude-haiku-5-5",
    expectedLatencyMs: 200,
    costPer1kTokens: 0.0005,
  };
  const reasoning: ExModule.ModelSpec = {
    name: "claude-sonnet-5-6",
    expectedLatencyMs: 800,
    costPer1kTokens: 0.01,
  };

  it("routes to fast model when budget is tight (< 800ms)", () => {
    const router = new exMod.LatencyBudgetRouter(fast, reasoning);
    const decision = router.route(1000, 400);
    expect(decision.selectedModel).toBe("claude-haiku-5-5");
    expect(decision.fallbackUsed).toBe(false);
    expect(decision.estimatedCost).toBeCloseTo(0.0005, 6);
  });

  it("routes to reasoning model when budget is generous (>= 800ms)", () => {
    const router = new exMod.LatencyBudgetRouter(fast, reasoning);
    const decision = router.route(1000, 1000);
    expect(decision.selectedModel).toBe("claude-sonnet-5-6");
    expect(decision.fallbackUsed).toBe(false);
    expect(decision.estimatedCost).toBeCloseTo(0.01, 6);
  });

  it("falls back to fast model when reasoning model trips circuit breaker", () => {
    const router = new exMod.LatencyBudgetRouter(fast, reasoning);

    // Fail 1
    const d1 = router.route(1000, 1000, false, true, 100);
    expect(d1.selectedModel).toBe("claude-haiku-5-5");
    expect(d1.fallbackUsed).toBe(true);

    // Fail 2 -> trips reasoning breaker to OPEN
    const _d2 = router.route(1000, 1000, false, true, 200);
    expect(router.reasoningBreaker.state).toBe("OPEN");

    // Next request routes directly to fallback without trying reasoning
    const d3 = router.route(1000, 1000, false, false, 300);
    expect(d3.selectedModel).toBe("claude-haiku-5-5");
    expect(d3.fallbackUsed).toBe(true);
  });

  it("records a failure of the fallback too", () => {
    const router = new exMod.LatencyBudgetRouter(
      {
        name: "claude-haiku-5-5",
        expectedLatencyMs: 200,
        costPer1kTokens: 0.0005,
      },
      {
        name: "claude-sonnet-5-6",
        expectedLatencyMs: 800,
        costPer1kTokens: 0.01,
      },
    );
    // Both tiers fail twice: each breaker opens, whichever tier was the fallback.
    expect(router.route(1000, 1000, true, true, 100).selectedModel).toBe(
      "none",
    );
    expect(router.route(1000, 1000, true, true, 200).selectedModel).toBe(
      "none",
    );
    expect(router.reasoningBreaker.state).toBe("OPEN");
    expect(router.fastBreaker.state).toBe("OPEN");
  });
});
