/**
 * Exercise 18.2: Execution Budget Guards (Starter)
 *
 * Prevents runaway loops, excessive token consumption, and unbounded dollar costs
 * in autonomous agent execution, providing graceful fallback answers when limits are hit.
 */

export interface BudgetLimits {
  maxSteps?: number;
  maxTokens?: number;
  maxCost?: number;
  inputTokenPricePerMillion?: number;
  outputTokenPricePerMillion?: number;
}

export interface BudgetUsage {
  steps: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalCost: number;
  isExceeded: boolean;
  exceededReason: string | null;
}

export class BudgetGuard {
  readonly maxSteps: number;
  readonly maxTokens: number;
  readonly maxCost: number;
  readonly inputPrice: number;
  readonly outputPrice: number;

  constructor(limits: BudgetLimits = {}) {
    this.maxSteps = limits.maxSteps ?? 10;
    this.maxTokens = limits.maxTokens ?? 50_000;
    this.maxCost = limits.maxCost ?? 1.0;
    this.inputPrice = limits.inputTokenPricePerMillion ?? 3.0;
    this.outputPrice = limits.outputTokenPricePerMillion ?? 15.0;
  }

  recordStep(_inputTokens: number, _outputTokens: number): BudgetUsage {
    // TODO: Track tokens, calculate cost, update limits and reasons
    throw new Error("TODO: implement BudgetGuard.recordStep");
  }

  isExceeded(): boolean {
    // TODO: Check if any budget limit is exceeded
    throw new Error("TODO: implement BudgetGuard.isExceeded");
  }

  getUsage(): BudgetUsage {
    // TODO: Return current usage stats
    throw new Error("TODO: implement BudgetGuard.getUsage");
  }

  generateFallback(_task: string, _partialResults: string[] = []): string {
    // TODO: Return graceful informative fallback message
    throw new Error("TODO: implement BudgetGuard.generateFallback");
  }

  reset(): void {
    // Optional reset
  }
}
