import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AdaptiveModelRouter,
  CircuitBreaker,
  ExactPromptCache,
  type ModelTier,
} from "./cost_reliability.ts";

describe("Chapter 34 examples (TypeScript track)", () => {
  it("matches the recorded output", () => {
    const recorded = readFileSync(
      resolve(__dirname, "cost_reliability.txt"),
      "utf-8",
    ).trim();

    const cache = new ExactPromptCache(10_000);
    const primary: ModelTier = {
      name: "claude-3-5-sonnet",
      inputCostPer1M: 3.0,
      outputCostPer1M: 15.0,
      averageLatencyMs: 650,
    };
    const fallback: ModelTier = {
      name: "claude-3-5-haiku",
      inputCostPer1M: 0.25,
      outputCostPer1M: 1.25,
      averageLatencyMs: 220,
    };
    const router = new AdaptiveModelRouter(primary, fallback, cache);

    const logs: string[] = [];
    logs.push("=== Chapter 34: Cost, Latency and Reliability Gateway ===");
    const r1 = router.route("Explain token bucket rate limiting", false, 1000);
    logs.push(
      `Req 1: ${r1.servedBy} | Cache: ${r1.fromCache} | Latency: ${r1.latencyMs}ms | Cost: $${r1.costUsd.toFixed(6)}`,
    );
    const r2 = router.route("Explain token bucket rate limiting", false, 1100);
    logs.push(
      `Req 2: ${r2.servedBy} | Cache: ${r2.fromCache} | Latency: ${r2.latencyMs}ms | Cost: $${r2.costUsd.toFixed(6)}`,
    );
    const r3 = router.route("Analyze database migration deadlock", true, 1200);
    logs.push(
      `Req 3 (Primary Err 1): ${r3.servedBy} | Circuit: ${router.primaryBreaker.state}`,
    );
    const r4 = router.route("Analyze memory leak in Node.js", true, 1300);
    logs.push(
      `Req 4 (Primary Err 2): ${r4.servedBy} | Circuit: ${router.primaryBreaker.state}`,
    );
    const r5 = router.route("Summarize release notes", false, 1400);
    logs.push(
      `Req 5 (Circuit Open): ${r5.servedBy} | Latency: ${r5.latencyMs}ms | Circuit: ${router.primaryBreaker.state}`,
    );
    const r6 = router.route("Generate SQL schema for billing", false, 2500);
    logs.push(
      `Req 6 (Probe Recovery): ${r6.servedBy} | Circuit: ${router.primaryBreaker.state}`,
    );
    logs.push(`Cache Stats: ${cache.hits} hits, ${cache.misses} misses`);
    logs.push("=== End Gateway Run ===");

    expect(logs.join("\n").trim()).toBe(recorded);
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
    cache.set("query1", "ans1", 100, 0.001, 1000);
    expect(cache.get("query1", 1200)?.response).toBe("ans1");
    expect(cache.get("query1", 1600)).toBeNull();
  });
});
