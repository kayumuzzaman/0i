/**
 * Exercise 34.2 Starter: Model Router with Latency Budget & Circuit Breaker
 */

export interface ModelSpec {
  name: string;
  expectedLatencyMs: number;
  costPer1kTokens: number;
}

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export class CircuitBreaker {
  public state: CircuitState = "CLOSED";
  public failureCount = 0;
  public successCount = 0;
  public lastFailureTime = 0;

  constructor(
    public readonly failureThreshold: number = 2,
    public readonly cooldownMs: number = 500,
    public readonly halfOpenSuccessThreshold: number = 1,
  ) {}

  canExecute(_nowMs: number = 0): boolean {
    return true;
  }

  recordSuccess(): void {}

  recordFailure(_nowMs: number = 0): void {}
}

export interface RoutingDecision {
  selectedModel: string;
  fallbackUsed: boolean;
  estimatedCost: number;
  expectedLatencyMs: number;
}

export class LatencyBudgetRouter {
  public fastBreaker = new CircuitBreaker(2, 500, 1);
  public reasoningBreaker = new CircuitBreaker(2, 500, 1);

  constructor(
    public readonly fastModel: ModelSpec,
    public readonly reasoningModel: ModelSpec,
  ) {}

  route(
    _tokenCount: number,
    _latencyBudgetMs: number,
    _simulateFastFail: boolean = false,
    _simulateReasoningFail: boolean = false,
    _nowMs: number = 0,
  ): RoutingDecision {
    // TODO: Route based on budget, fall back if breaker open or primary fails
    return {
      selectedModel: "unimplemented",
      fallbackUsed: false,
      estimatedCost: 0,
      expectedLatencyMs: 0,
    };
  }
}
