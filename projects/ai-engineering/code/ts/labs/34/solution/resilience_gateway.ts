/**
 * Lab 34 Solution: Resilience gateway over injected providers.
 *
 * The gateway calls real provider functions at a typed seam, caches exact
 * prompts, opens a circuit breaker on thrown errors, falls back, and runs a
 * load test that records the outcomes of those real calls. There is no live
 * model endpoint offline: ScriptedProvider injects recorded outputs keyed by
 * prompt, so different prompts yield different responses and an unrecorded
 * prompt fails closed instead of receiving a canned reply.
 */
import { createHash } from "node:crypto";
import { type LiveProvider, liveProvider } from "../../../shared/live/index.ts";

export interface CacheEntry {
  prompt: string;
  response: string;
  tokensSaved: number;
  costSavedUsd: number;
  timestampMs: number;
}

export class PromptCache {
  private store = new Map<string, CacheEntry>();
  public hits = 0;
  public misses = 0;
  public totalTokensSaved = 0;
  public totalCostSavedUsd = 0;

  constructor(
    public readonly ttlMs: number = 30_000,
    public model: string = "",
    public promptVersion: string = "v1",
  ) {}

  /**
   * Everything that changes the right answer: a cached one never crosses a
   * tenant, an access scope, a model or a prompt version.
   */
  private key(
    prompt: string,
    tenantId: string,
    accessGroups: string[],
  ): string {
    const scope = [...new Set(accessGroups)].sort();
    return createHash("sha256")
      .update(
        JSON.stringify([
          prompt.trim().toLowerCase(),
          tenantId,
          scope,
          this.model,
          this.promptVersion,
        ]),
      )
      .digest("hex");
  }

  get(
    prompt: string,
    tenantId: string,
    accessGroups: string[],
    nowMs: number = 0,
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
    this.totalTokensSaved += entry.tokensSaved;
    this.totalCostSavedUsd += entry.costSavedUsd;
    return entry;
  }

  set(
    prompt: string,
    tenantId: string,
    accessGroups: string[],
    response: string,
    tokens: number,
    costPerToken: number,
    nowMs: number = 0,
  ): void {
    this.store.set(this.key(prompt, tenantId, accessGroups), {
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
  public lastFailureTime = 0;

  constructor(
    public readonly failureThreshold: number = 3,
    public readonly cooldownMs: number = 1000,
    public readonly halfOpenSuccessThreshold: number = 2,
  ) {}

  canExecute(nowMs: number = 0): boolean {
    if (this.state === "OPEN") {
      if (nowMs - this.lastFailureTime >= this.cooldownMs) {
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

  recordFailure(nowMs: number = 0): void {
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

export interface ProviderResult {
  text: string;
  tokens: number;
  latencyMs: number;
}

/** The typed seam the gateway calls. `generate` throws on a real outage. */
export interface ModelProvider {
  readonly name: string;
  readonly costPerToken: number;
  generate(prompt: string): ProviderResult;
}

/** Recorded provider behaviour: outputs keyed by prompt, scripted failures by call. */
export class ScriptedProvider implements ModelProvider {
  public calls = 0;
  private readonly failureCalls: Set<number>;

  constructor(
    readonly name: string,
    readonly costPerToken: number,
    private readonly responses: Record<string, ProviderResult>,
    failureCalls: readonly number[] = [],
  ) {
    this.failureCalls = new Set(failureCalls);
  }

  generate(prompt: string): ProviderResult {
    this.calls++;
    if (this.failureCalls.has(this.calls)) {
      throw new Error(`${this.name} outage on call ${this.calls}`);
    }
    const recorded = this.responses[prompt];
    if (!recorded)
      throw new Error(`${this.name} has no recorded response for prompt`);
    return recorded;
  }
}

/**
 * A local model behind the same seam (`LIVE=1`, `shared/live`). A server error or
 * an unreachable model throws, so the breaker and the fallback react to a real
 * outage, and the latency is the measured wall time of the call.
 */
export class LiveModelProvider implements ModelProvider {
  public calls = 0;
  constructor(
    readonly name: string,
    readonly costPerToken: number,
    private readonly live: LiveProvider,
  ) {}

  generate(prompt: string): ProviderResult {
    this.calls++;
    const started = performance.now();
    const result = this.live.chatSync([{ role: "user", content: prompt }]);
    return {
      text: result.text,
      tokens: result.usage.inputTokens + result.usage.outputTokens,
      latencyMs: Math.round(performance.now() - started),
    };
  }
}

/** Offline: `recorded`, unchanged. With `LIVE=1`: a local model, same name and price. */
export function modelProviderFromEnv(recorded: ModelProvider): ModelProvider {
  const live = liveProvider();
  return live
    ? new LiveModelProvider(recorded.name, recorded.costPerToken, live)
    : recorded;
}

export interface GatewayRequest {
  id: string;
  prompt: string;
  tenantId: string;
  accessGroups: string[];
}

export interface GatewayResponse {
  requestId: string;
  response: string;
  servedBy: string;
  fromCache: boolean;
  latencyMs: number;
  costUsd: number;
  error?: string;
}

export class ResilienceGateway {
  public breaker: CircuitBreaker;
  public cache: PromptCache;

  constructor(
    public readonly primary: ModelProvider,
    public readonly fallback: ModelProvider,
    failureThreshold: number = 3,
    cooldownMs: number = 1000,
    cacheTtlMs: number = 30_000,
  ) {
    this.breaker = new CircuitBreaker(failureThreshold, cooldownMs, 2);
    // only the primary's answers are cached
    this.cache = new PromptCache(cacheTtlMs, primary.name);
  }

  route(req: GatewayRequest, nowMs: number = 0): GatewayResponse {
    const cached = this.cache.get(
      req.prompt,
      req.tenantId,
      req.accessGroups,
      nowMs,
    );
    if (cached) {
      return {
        requestId: req.id,
        response: cached.response,
        servedBy: "cache",
        fromCache: true,
        latencyMs: 8,
        costUsd: 0,
      };
    }

    if (this.breaker.canExecute(nowMs)) {
      try {
        const result = this.primary.generate(req.prompt);
        this.breaker.recordSuccess();
        this.cache.set(
          req.prompt,
          req.tenantId,
          req.accessGroups,
          result.text,
          result.tokens,
          this.primary.costPerToken,
          nowMs,
        );
        return {
          requestId: req.id,
          response: result.text,
          servedBy: this.primary.name,
          fromCache: false,
          latencyMs: result.latencyMs,
          costUsd: result.tokens * this.primary.costPerToken,
        };
      } catch {
        this.breaker.recordFailure(nowMs);
      }
    }

    try {
      const result = this.fallback.generate(req.prompt);
      return {
        requestId: req.id,
        response: result.text,
        servedBy: this.fallback.name,
        fromCache: false,
        latencyMs: result.latencyMs,
        costUsd: result.tokens * this.fallback.costPerToken,
      };
    } catch {
      return {
        requestId: req.id,
        response: "Service temporarily unavailable. Please retry shortly.",
        servedBy: "none",
        fromCache: false,
        latencyMs: 15,
        costUsd: 0,
        error: "All providers failed",
      };
    }
  }
}

export interface GatewaySLO {
  maxP95LatencyMs: number;
  minAvailability: number;
}

export interface LoadTestReport {
  totalRequests: number;
  cacheHits: number;
  primaryServed: number;
  fallbackServed: number;
  failedRequests: number;
  p95LatencyMs: number;
  availability: number;
  totalCostUsd: number;
  costSavingsUsd: number;
  sloPassed: boolean;
}

export function runLoadTest(
  gateway: ResilienceGateway,
  requests: GatewayRequest[],
  slo: GatewaySLO,
  startMs: number = 1000,
): LoadTestReport {
  const latencies: number[] = [];
  let cacheHits = 0;
  let primaryServed = 0;
  let fallbackServed = 0;
  let failedRequests = 0;
  let totalCostUsd = 0;

  for (let i = 0; i < requests.length; i++) {
    const res = gateway.route(requests[i], startMs + i * 50);
    latencies.push(res.latencyMs);
    totalCostUsd += res.costUsd;
    if (res.fromCache) cacheHits++;
    else if (res.servedBy === gateway.primary.name) primaryServed++;
    else if (res.servedBy === gateway.fallback.name) fallbackServed++;
    else failedRequests++;
  }

  latencies.sort((a, b) => a - b);
  const p95Index = Math.min(
    Math.floor(latencies.length * 0.95),
    latencies.length - 1,
  );
  const p95LatencyMs = latencies[p95Index] ?? 0;
  const availability =
    requests.length > 0
      ? (requests.length - failedRequests) / requests.length
      : 1.0;

  return {
    totalRequests: requests.length,
    cacheHits,
    primaryServed,
    fallbackServed,
    failedRequests,
    p95LatencyMs,
    availability,
    totalCostUsd,
    costSavingsUsd: gateway.cache.totalCostSavedUsd,
    sloPassed:
      p95LatencyMs <= slo.maxP95LatencyMs &&
      availability >= slo.minAvailability,
  };
}
