export class SlidingWindowCounter {
  private windowStart = 0;
  private current = 0;
  private previous = 0;
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  allow(now = Date.now()): boolean {
    const start = Math.floor(now / this.windowMs) * this.windowMs;
    if (start !== this.windowStart) {
      // Move on. A gap of more than one window means the previous one was empty.
      this.previous = start - this.windowStart === this.windowMs ? this.current : 0;
      this.current = 0;
      this.windowStart = start;
    }
    const elapsed = (now - start) / this.windowMs;                     // 0 to 1 through this window
    const estimate = this.previous * (1 - elapsed) + this.current;     // weight the previous window
    if (estimate >= this.limit) return false;
    this.current += 1;
    return true;
  }
}

// Not in the chapter as a listing: the fixed window it is compared with.
export class FixedWindowCounter {
  private windowStart = 0;
  private count = 0;
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  allow(now = Date.now()): boolean {
    const start = Math.floor(now / this.windowMs) * this.windowMs;
    if (start !== this.windowStart) {
      this.windowStart = start;
      this.count = 0;
    }
    if (this.count >= this.limit) return false;
    this.count += 1;
    return true;
  }
}
