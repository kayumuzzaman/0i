/**
 * Exercise 43.2 Solution: Canary Circuit Breaker
 */

export class CanaryCircuitBreaker {
  private consecutiveErrors = 0;
  private tripped = false;

  constructor(private maxConsecutiveErrors: number = 3) {}

  recordOutcome(success: boolean): void {
    if (success) {
      this.consecutiveErrors = 0;
    } else {
      this.consecutiveErrors++;
      if (this.consecutiveErrors >= this.maxConsecutiveErrors) {
        this.tripped = true;
      }
    }
  }

  isTripped(): boolean {
    return this.tripped;
  }

  reset(): void {
    this.consecutiveErrors = 0;
    this.tripped = false;
  }
}
