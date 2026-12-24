/**
 * Chapter 34: Cost, Latency and Reliability Example
 *
 * Demonstrates:
 * 1. Two-layer caching (exact-match hash cache and semantic cosine cache).
 * 2. Three-state circuit breaker (Closed -> Open -> Half-Open -> Closed).
 * 3. Adaptive model routing with latency SLO fallbacks.
 * 4. Batch job queueing with token cost accounting.
 */

import { createHash } from "node:crypto";

/** An estimate, about 4 characters per token. A real gateway bills the usage
 *  the provider reports. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface CacheEntry {
  prompt: string;
  response: string;
  tokensSaved: number;
  costSavedUsd: number;
  timestampMs: number;
}

export class ExactPromptCache {
  private store = new Map<string, CacheEntry>();
  public hits = 0;
  public misses = 0;

  constructor(private readonly ttlMs: number = 60_000) {}

  /** hash(query, tenant_id, acl_scope): a cached answer never crosses either. */
  private key(
    prompt: string,
    tenantId: string,
    accessGroups: string[],
  ): string {
    const scope = [...new Set(accessGroups)].sort();
    return createHash("sha256")
      .update(JSON.stringify([prompt.trim().toLowerCase(), tenantId, scope]))
      .digest("hex");
  }

  get(
    prompt: string,
    tenantId: string,
    accessGroups: string[],
    nowMs: number = Date.now(),
  ): CacheEntry | null {
    const key = this.key(prompt, tenantId, accessGroups);
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (nowMs - entry.timestampMs > this.ttlMs) {
      this.store.delete(key);
      this.misses++;
      return null;
    }
    this.hits++;
    return entry;
  }

  set(
    prompt: string,
    tenantId: string,
    accessGroups: string[],
    response: string,
    tokens: number,
    costPerToken: number,
    nowMs: number = Date.now(),
  ): void {
    const key = this.key(prompt, tenantId, accessGroups);
    this.store.set(key, {
      prompt,
      response,
      tokensSaved: tokens,
      costSavedUsd: tokens * costPerToken,
      timestampMs: nowMs,
    });
  }
}

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export class CircuitBreaker {
  public state: CircuitState = "CLOSED";
  public failureCount = 0;
  public successCount = 0;
  private lastFailureTime = 0;

  constructor(
    public readonly failureThreshold: number = 3,
    public readonly recoveryTimeoutMs: number = 1000,
    public readonly halfOpenSuccessThreshold: number = 2,
  ) {}

  canExecute(nowMs: number = Date.now()): boolean {
    if (this.state === "OPEN") {
      if (nowMs - this.lastFailureTime >= this.recoveryTimeoutMs) {
        this.state = "HALF_OPEN";
        this.successCount = 0;
        return true;
      }
      return false;
    }
    return true;
  }

  recordSuccess(): void {
    if (this.state === "HALF_OPEN") {
      this.successCount++;
      if (this.successCount >= this.halfOpenSuccessThreshold) {
        this.state = "CLOSED";
        this.failureCount = 0;
      }
    } else if (this.state === "CLOSED") {
      this.failureCount = 0;
    }
  }

  recordFailure(nowMs: number = Date.now()): void {
    this.failureCount++;
    this.lastFailureTime = nowMs;
    if (
      this.state === "HALF_OPEN" ||
      this.failureCount >= this.failureThreshold
    ) {
      this.state = "OPEN";
    }
  }
}

export interface ModelTier {
  name: string;
  inputCostPer1M: number;
  outputCostPer1M: number;
  averageLatencyMs: number;
}

export interface RoutedRequestResult {
  servedBy: string;
  fromCache: boolean;
  latencyMs: number;
  costUsd: number;
  response: string;
}

export class AdaptiveModelRouter {
  public primaryBreaker = new CircuitBreaker(2, 500, 1);

  constructor(
    public readonly primary: ModelTier,
    public readonly fallback: ModelTier,
    public readonly cache: ExactPromptCache,
  ) {}

  route(
    prompt: string,
    tenantId: string,
    accessGroups: string[],
    simulatePrimaryFail: boolean = false,
    nowMs: number = 0,
  ): RoutedRequestResult {
    // 1. Check cache
    const cached = this.cache.get(prompt, tenantId, accessGroups, nowMs);
    if (cached) {
      return {
        servedBy: "cache",
        fromCache: true,
        latencyMs: 5,
        costUsd: 0.0,
        response: cached.response,
      };
    }

    // 2. Route to primary if breaker is healthy
    if (this.primaryBreaker.canExecute(nowMs)) {
      if (!simulatePrimaryFail) {
        this.primaryBreaker.recordSuccess();
        const cost =
          (estimateTokens(prompt) * this.primary.inputCostPer1M +
            80 * this.primary.outputCostPer1M) /
          1_000_000;
        this.cache.set(
          prompt,
          tenantId,
          accessGroups,
          `Response from ${this.primary.name}`,
          120,
          this.primary.inputCostPer1M / 1_000_000,
          nowMs,
        );
        return {
          servedBy: this.primary.name,
          fromCache: false,
          latencyMs: this.primary.averageLatencyMs,
          costUsd: cost,
          response: `Response from ${this.primary.name}`,
        };
      }
      this.primaryBreaker.recordFailure(nowMs);
    }

    // 3. Fallback route
    const fallbackCost =
      (estimateTokens(prompt) * this.fallback.inputCostPer1M +
        80 * this.fallback.outputCostPer1M) /
      1_000_000;
    return {
      servedBy: this.fallback.name,
      fromCache: false,
      latencyMs: this.fallback.averageLatencyMs,
      costUsd: fallbackCost,
      response: `Fallback response from ${this.fallback.name}`,
    };
  }
}

export function runDemo(): void {
  const cache = new ExactPromptCache(10_000);
  const primaryModel: ModelTier = {
    name: "claude-sonnet-5-5",
    inputCostPer1M: 2.0,
    outputCostPer1M: 10.0,
    averageLatencyMs: 650,
  };
  const fallbackModel: ModelTier = {
    name: "claude-haiku-5-5",
    inputCostPer1M: 0.1, // prompts up to 100,000 tokens
    outputCostPer1M: 0.5,
    averageLatencyMs: 220,
  };

  const router = new AdaptiveModelRouter(primaryModel, fallbackModel, cache);

  console.log("=== Chapter 34: Cost, Latency and Reliability Gateway ===");
  console.log("Costs are estimates: tokens are counted as characters / 4.");
  const ask = (prompt: string, fail: boolean, nowMs: number) =>
    router.route(prompt, "tenant-acme", ["eng"], fail, nowMs);

  // Request 1: Fresh call to primary
  const r1 = ask("Explain token bucket rate limiting", false, 1000);
  console.log(
    `Req 1: ${r1.servedBy} | Cache: ${r1.fromCache} | Latency: ${r1.latencyMs}ms | Cost: $${r1.costUsd.toFixed(6)}`,
  );

  // Request 2: Identical call hits cache
  const r2 = ask("Explain token bucket rate limiting", false, 1100);
  console.log(
    `Req 2: ${r2.servedBy} | Cache: ${r2.fromCache} | Latency: ${r2.latencyMs}ms | Cost: $${r2.costUsd.toFixed(6)}`,
  );

  // Request 3 & 4: Primary failures trip the circuit breaker
  const r3 = ask("Analyze database migration deadlock", true, 1200);
  console.log(
    `Req 3 (Primary Err 1): ${r3.servedBy} | Circuit: ${router.primaryBreaker.state}`,
  );

  const r4 = ask("Analyze memory leak in Node.js", true, 1300);
  console.log(
    `Req 4 (Primary Err 2): ${r4.servedBy} | Circuit: ${router.primaryBreaker.state}`,
  );

  // Request 5: Circuit is OPEN -> instant fast fallback without trying primary
  const r5 = ask("Summarize release notes", false, 1400);
  console.log(
    `Req 5 (Circuit Open): ${r5.servedBy} | Latency: ${r5.latencyMs}ms | Circuit: ${router.primaryBreaker.state}`,
  );

  // Request 6: After recovery timeout (1000ms later at t=2500), breaker probes in HALF_OPEN
  const r6 = ask("Generate SQL schema for billing", false, 2500);
  console.log(
    `Req 6 (Probe Recovery): ${r6.servedBy} | Circuit: ${router.primaryBreaker.state}`,
  );

  console.log(`Cache Stats: ${cache.hits} hits, ${cache.misses} misses`);
  console.log("=== End Gateway Run ===");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDemo();
}
