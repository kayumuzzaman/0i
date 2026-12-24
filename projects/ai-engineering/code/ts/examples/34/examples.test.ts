import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  AdaptiveModelRouter,
  CircuitBreaker,
  ExactPromptCache,
  runDemo,
} from "./cost_reliability.ts";

describe("Chapter 34 examples (TypeScript track)", () => {
  it("matches the recorded output", () => {
    const recorded = readFileSync(
      resolve(__dirname, "cost_reliability.txt"),
      "utf-8",
    ).trim();

    const logs: string[] = [];
    const spy = vi
      .spyOn(console, "log")
      .mockImplementation((line: string) => void logs.push(line));
    runDemo();
    spy.mockRestore();

    expect(logs.join("\n").trim()).toBe(recorded);
  });

  const sonnet = {
    name: "claude-sonnet-5-5",
    inputCostPer1M: 2.0,
    outputCostPer1M: 10.0,
    averageLatencyMs: 650,
  };

  it("prices an estimate of tokens (characters / 4), not characters", () => {
    const router = new AdaptiveModelRouter(
      sonnet,
      sonnet,
      new ExactPromptCache(),
    );
    const res = router.route("x".repeat(400), "t1", []);
    // 100 input and 80 output tokens at $2 and $10 per million.
    expect(res.costUsd).toBeCloseTo(0.001, 9);
  });

  it("keys the cache on tenant, access scope and the whole prompt", () => {
    const cache = new ExactPromptCache(500);
    cache.set("az", "t1", ["hr", "staff"], "answer", 10, 0.001, 0);
    expect(cache.get("az", "t1", ["staff", "hr"], 1)?.response).toBe("answer");
    expect(cache.get("az", "t1", ["staff"], 1)).toBeNull();
    expect(cache.get("az", "t2", ["hr", "staff"], 1)).toBeNull();
    // "az" and "b[" collide in a 32-bit multiply-by-31 hash.
    expect(cache.get("b[", "t1", ["hr", "staff"], 1)).toBeNull();
  });

  it("handles circuit breaker state transitions correctly", () => {
    const breaker = new CircuitBreaker(2, 500, 1);
    expect(breaker.state).toBe("CLOSED");
    breaker.recordFailure(100);
    expect(breaker.state).toBe("CLOSED");
    breaker.recordFailure(200);
    expect(breaker.state).toBe("OPEN");

    expect(breaker.canExecute(300)).toBe(false);
    expect(breaker.canExecute(750)).toBe(true);
    expect(breaker.state).toBe("HALF_OPEN");

    breaker.recordSuccess();
    expect(breaker.state).toBe("CLOSED");
  });

  it("expires cache entries after TTL", () => {
    const cache = new ExactPromptCache(500);
    cache.set("query1", "t1", [], "ans1", 100, 0.001, 1000);
    expect(cache.get("query1", "t1", [], 1200)?.response).toBe("ans1");
    expect(cache.get("query1", "t1", [], 1600)).toBeNull();
  });
});
