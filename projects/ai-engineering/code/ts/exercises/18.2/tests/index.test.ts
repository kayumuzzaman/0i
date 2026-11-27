import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Ex182 from "../solution/index.ts";

const { BudgetGuard } = await load<typeof Ex182>("index");

describe("Exercise 18.2: Execution Budget Guards", () => {
  it("tracks steps and token counts accurately across turns", () => {
    const guard = new BudgetGuard({
      maxSteps: 5,
      maxTokens: 10_000,
      maxCost: 0.5,
    });
    expect(guard.isExceeded()).toBe(false);

    guard.recordStep(100, 50);
    const u1 = guard.getUsage();
    expect(u1.steps).toBe(1);
    expect(u1.inputTokens).toBe(100);
    expect(u1.outputTokens).toBe(50);
    expect(u1.totalTokens).toBe(150);
    expect(u1.isExceeded).toBe(false);
  });

  it("calculates cost using input and output token pricing", () => {
    // input: $3/1M, output: $15/1M
    const guard = new BudgetGuard({
      maxCost: 1.0,
      maxTokens: 500_000,
      inputTokenPricePerMillion: 3.0,
      outputTokenPricePerMillion: 15.0,
    });

    // 100,000 input tokens = $0.30; 20,000 output tokens = $0.30 -> total = $0.60
    guard.recordStep(100_000, 20_000);
    const usage = guard.getUsage();
    expect(usage.totalCost).toBeCloseTo(0.6, 4);
    expect(usage.isExceeded).toBe(false);
  });

  it("test_agent_respects_token_budget: stops execution when token limit exceeded", () => {
    const guard = new BudgetGuard({ maxTokens: 1_000 });

    guard.recordStep(600, 200); // 800 total
    expect(guard.isExceeded()).toBe(false);

    guard.recordStep(200, 100); // 1,100 total -> exceeded!
    expect(guard.isExceeded()).toBe(true);
    expect(guard.getUsage().exceededReason).toContain("Token limit reached");
  });

  it("stops execution when dollar cost limit exceeded", () => {
    const guard = new BudgetGuard({
      maxCost: 0.05,
      inputTokenPricePerMillion: 10.0,
      outputTokenPricePerMillion: 30.0,
    });

    // 2,000 input tokens ($0.02) + 2,000 output tokens ($0.06) = $0.08 >= $0.05
    guard.recordStep(2_000, 2_000);
    expect(guard.isExceeded()).toBe(true);
    expect(guard.getUsage().exceededReason).toContain("Cost limit reached");
  });

  it("generates structured graceful fallback response with partial findings", () => {
    const guard = new BudgetGuard({ maxSteps: 2 });
    guard.recordStep(50, 25);
    guard.recordStep(50, 25); // steps = 2 >= 2

    expect(guard.isExceeded()).toBe(true);

    const fallback = guard.generateFallback("Find database bottlenecks", [
      "Query cache hit rate is 42%",
      "Indexed queries average 1.2ms latency",
    ]);

    expect(fallback).toContain(
      "Execution stopped early due to budget guardrail",
    );
    expect(fallback).toContain("Step limit reached");
    expect(fallback).toContain("Query cache hit rate is 42%");
    expect(fallback).toContain("Find database bottlenecks");
  });
});
