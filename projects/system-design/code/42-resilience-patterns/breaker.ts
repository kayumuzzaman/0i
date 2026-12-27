type State = "closed" | "open" | "half-open";

export class CircuitBreaker {
  private state: State = "closed";
  private failures = 0;
  private openedAt = 0;
  private readonly threshold: number;
  private readonly coolDownMs: number;
  private readonly now: () => number;

  constructor(threshold = 5, coolDownMs = 10_000, now: () => number = Date.now) {
    this.threshold = threshold;                  // consecutive failures before opening
    this.coolDownMs = coolDownMs;                // how long to stay open before testing again
    this.now = now;
  }

  async call<T>(action: () => Promise<T>): Promise<T> {
    if (this.state === "open") {
      if (this.now() - this.openedAt < this.coolDownMs) {
        throw new Error("circuit open");         // fail at once, without touching the dependency
      }
      this.state = "half-open";                  // cool-down over: let a trial request through
    }
    try {
      const result = await action();
      this.state = "closed";
      this.failures = 0;
      return result;
    } catch (error) {
      this.failures += 1;
      if (this.state === "half-open" || this.failures >= this.threshold) {
        this.state = "open";
        this.openedAt = this.now();
      }
      throw error;
    }
  }
}
