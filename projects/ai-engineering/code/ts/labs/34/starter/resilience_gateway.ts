/**
 * Lab 34 Starter: Resilience gateway over injected providers.
 * Complete the TODO sections to pass all checkpoints.
 */
import { type LiveProvider, liveProvider } from "../../../shared/live/index.ts";

export interface CacheEntry {
  prompt: string;
  response: string;
  tokensSaved: number;
  costSavedUsd: number;
  timestampMs: number;
}

export class PromptCache {
  hits = 0;
  misses = 0;
  totalTokensSaved = 0;
  totalCostSavedUsd = 0;

  constructor(
    readonly ttlMs: number = 30_000,
    public model: string = "",
    public promptVersion: string = "v1",
  ) {}

  get(
    _prompt: string,
    _tenantId: string,
    _accessGroups: string[],
    _nowMs: number = 0,
  ): CacheEntry | null {
    // TODO: key on a SHA-256 of (normalized prompt, tenant, sorted access
    // groups, this.model, this.promptVersion), evict expired entries, account
    // for savings.
    return null;
  }

  set(
    _prompt: string,
    _tenantId: string,
    _accessGroups: string[],
    _response: string,
    _tokens: number,
    _costPerToken: number,
    _nowMs: number = 0,
  ): void {
    // TODO: store a cache entry with a timestamp.
  }
}

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export class CircuitBreaker {
  state: CircuitState = "CLOSED";
  failureCount = 0;
  successCount = 0;
  lastFailureTime = 0;

  constructor(
    readonly failureThreshold: number = 3,
    readonly cooldownMs: number = 1000,
    readonly halfOpenSuccessThreshold: number = 2,
  ) {}

  canExecute(_nowMs: number = 0): boolean {
    // TODO: OPEN -> HALF_OPEN after cooldown; block while OPEN.
    return true;
  }

  recordSuccess(): void {
    // TODO: close the breaker after enough half-open successes.
  }

  recordFailure(_nowMs: number = 0): void {
    // TODO: trip OPEN at the threshold or on a half-open failure.
  }
}

export interface ProviderResult {
  text: string;
  tokens: number;
  latencyMs: number;
}

export interface ModelProvider {
  readonly name: string;
  readonly costPerToken: number;
  generate(prompt: string): ProviderResult;
}

/** Recorded provider behaviour used by the checkpoint tests. */
export class ScriptedProvider implements ModelProvider {
  calls = 0;

  constructor(
    readonly name: string,
    readonly costPerToken: number,
    private readonly responses: Record<string, ProviderResult>,
    private readonly failureCalls: readonly number[] = [],
  ) {}

  generate(prompt: string): ProviderResult {
    // TODO: implement scripted failures by call index and prompt-keyed outputs.
    this.calls++;
    void prompt;
    void this.responses;
    void this.failureCalls;
    throw new Error("not implemented");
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
  breaker = new CircuitBreaker();
  cache = new PromptCache();

  constructor(
    readonly primary: ModelProvider,
    readonly fallback: ModelProvider,
    _failureThreshold: number = 3,
    _cooldownMs: number = 1000,
    _cacheTtlMs: number = 30_000,
  ) {}

  route(_req: GatewayRequest, _nowMs: number = 0): GatewayResponse {
    // TODO: cache, primary with breaker, fallback, graceful degradation.
    throw new Error("not implemented");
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
  _gateway: ResilienceGateway,
  _requests: GatewayRequest[],
  _slo: GatewaySLO,
  _startMs: number = 1000,
): LoadTestReport {
  // TODO: drive real calls through the gateway and aggregate the outcomes.
  throw new Error("not implemented");
}
