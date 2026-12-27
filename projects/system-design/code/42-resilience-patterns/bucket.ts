export class TokenBucket {
  private tokens: number;
  private last: number;
  private readonly ratePerSecond: number;
  private readonly capacity: number;

  constructor(ratePerSecond: number, capacity: number, now = Date.now()) {
    this.ratePerSecond = ratePerSecond;
    this.capacity = capacity;
    this.tokens = capacity;                      // start full: a new client may burst
    this.last = now;
  }

  allow(now = Date.now(), cost = 1): boolean {
    const refill = ((now - this.last) / 1000) * this.ratePerSecond;
    this.tokens = Math.min(this.capacity, this.tokens + refill);
    this.last = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}
