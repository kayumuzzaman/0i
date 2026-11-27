/**
 * Exercise 18.2: Execution Budget Guards (Reference Solution)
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

  private currentSteps = 0;
  private currentInputTokens = 0;
  private currentOutputTokens = 0;
  private currentCost = 0;
  private reason: string | null = null;

  constructor(limits: BudgetLimits = {}) {
    this.maxSteps = limits.maxSteps ?? 10;
    this.maxTokens = limits.maxTokens ?? 50_000;
    this.maxCost = limits.maxCost ?? 1.0; // $1.00 max
    this.inputPrice = limits.inputTokenPricePerMillion ?? 3.0; // $3 / 1M
    this.outputPrice = limits.outputTokenPricePerMillion ?? 15.0; // $15 / 1M
  }

  recordStep(inputTokens: number, outputTokens: number): BudgetUsage {
    this.currentSteps += 1;
    this.currentInputTokens += inputTokens;
    this.currentOutputTokens += outputTokens;

    const stepCost =
      (inputTokens / 1_000_000) * this.inputPrice +
      (outputTokens / 1_000_000) * this.outputPrice;
    this.currentCost += stepCost;

    if (!this.reason) {
      if (this.currentSteps >= this.maxSteps) {
        this.reason = `Step limit reached: ${this.currentSteps} >= ${this.maxSteps}`;
      } else if (
        this.currentInputTokens + this.currentOutputTokens >=
        this.maxTokens
      ) {
        this.reason = `Token limit reached: ${this.currentInputTokens + this.currentOutputTokens} >= ${this.maxTokens}`;
      } else if (this.currentCost >= this.maxCost) {
        this.reason = `Cost limit reached: $${this.currentCost.toFixed(4)} >= $${this.maxCost.toFixed(4)}`;
      }
    }

    return this.getUsage();
  }

  isExceeded(): boolean {
    return this.reason !== null;
  }

  getUsage(): BudgetUsage {
    const totalTokens = this.currentInputTokens + this.currentOutputTokens;
    return {
      steps: this.currentSteps,
      inputTokens: this.currentInputTokens,
      outputTokens: this.currentOutputTokens,
      totalTokens,
      totalCost: Number(this.currentCost.toFixed(6)),
      isExceeded: this.isExceeded(),
      exceededReason: this.reason,
    };
  }

  generateFallback(task: string, partialResults: string[] = []): string {
    const parts = [
      `Execution stopped early due to budget guardrail: ${this.reason ?? "budget limit reached"}.`,
      `Original task: "${task}".`,
    ];
    if (partialResults.length > 0) {
      parts.push(
        `Partial findings obtained prior to termination:\n- ${partialResults.join("\n- ")}`,
      );
    } else {
      parts.push(
        "No intermediate findings were finalized before the limit was reached.",
      );
    }
    return parts.join("\n");
  }

  reset(): void {
    this.currentSteps = 0;
    this.currentInputTokens = 0;
    this.currentOutputTokens = 0;
    this.currentCost = 0;
    this.reason = null;
  }
}
