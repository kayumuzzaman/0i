/**
 * Exercise 34.2 Solution: Model Router with Latency Budget & Circuit Breaker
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
  private lastFailureTime = 0;

  constructor(
    public readonly failureThreshold: number = 2,
    public readonly cooldownMs: number = 500,
    public readonly halfOpenSuccessThreshold: number = 1,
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
    tokenCount: number,
    latencyBudgetMs: number,
    simulateFastFail: boolean = false,
    simulateReasoningFail: boolean = false,
    nowMs: number = 0,
  ): RoutingDecision {
    const prefersReasoning =
      latencyBudgetMs >= this.reasoningModel.expectedLatencyMs;

    if (prefersReasoning) {
      // Primary choice is reasoning
      if (this.reasoningBreaker.canExecute(nowMs)) {
        if (!simulateReasoningFail) {
          this.reasoningBreaker.recordSuccess();
          return {
            selectedModel: this.reasoningModel.name,
            fallbackUsed: false,
            estimatedCost:
              (tokenCount / 1000) * this.reasoningModel.costPer1kTokens,
            expectedLatencyMs: this.reasoningModel.expectedLatencyMs,
          };
        }
        this.reasoningBreaker.recordFailure(nowMs);
      }
      // Fallback to fast
      if (this.fastBreaker.canExecute(nowMs)) {
        if (!simulateFastFail) {
          this.fastBreaker.recordSuccess();
          return {
            selectedModel: this.fastModel.name,
            fallbackUsed: true,
            estimatedCost: (tokenCount / 1000) * this.fastModel.costPer1kTokens,
            expectedLatencyMs: this.fastModel.expectedLatencyMs,
          };
        }
        this.fastBreaker.recordFailure(nowMs);
      }
    } else {
      // Primary choice is fast
      if (this.fastBreaker.canExecute(nowMs)) {
        if (!simulateFastFail) {
          this.fastBreaker.recordSuccess();
          return {
            selectedModel: this.fastModel.name,
            fallbackUsed: false,
            estimatedCost: (tokenCount / 1000) * this.fastModel.costPer1kTokens,
            expectedLatencyMs: this.fastModel.expectedLatencyMs,
          };
        }
        this.fastBreaker.recordFailure(nowMs);
      }
      // Fallback to reasoning: slower than the budget, but better than no answer
      if (this.reasoningBreaker.canExecute(nowMs)) {
        if (!simulateReasoningFail) {
          this.reasoningBreaker.recordSuccess();
          return {
            selectedModel: this.reasoningModel.name,
            fallbackUsed: true,
            estimatedCost:
              (tokenCount / 1000) * this.reasoningModel.costPer1kTokens,
            expectedLatencyMs: this.reasoningModel.expectedLatencyMs,
          };
        }
        this.reasoningBreaker.recordFailure(nowMs);
      }
    }

    return {
      selectedModel: "none",
      fallbackUsed: true,
      estimatedCost: 0,
      expectedLatencyMs: 0,
    };
  }
}
