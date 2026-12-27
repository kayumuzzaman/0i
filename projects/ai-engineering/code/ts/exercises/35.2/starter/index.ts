/**
 * Exercise 35.2 starter: a retry policy that reads the provider's own signals.
 *
 * Implement `RetryPolicy.retryable` and `RetryPolicy.decide`. The rules:
 * - a 2xx response is not retried;
 * - an `x-should-retry` header of `true` or `false` wins over everything
 *   that follows;
 * - otherwise a failed connection or a timeout (`status` is null) and the
 *   statuses 408, 409, 429 and 500 and above are retryable; nothing else is;
 * - no retry once `attempt` has reached `maxRetries`;
 * - a `retry-after` header (seconds) is the delay, unless it is longer than
 *   `maxRetryAfterS`: then give up, so the caller can fall back;
 * - otherwise wait `rand() * Math.min(capS, baseS * 2 ** attempt)`:
 *   exponential backoff with full jitter.
 */

export interface ProviderResponse {
  status: number | null; // null: the connection failed or timed out
  headers: Record<string, string>; // lower-case names
}

export interface RetryDecision {
  retry: boolean;
  delayS: number;
  reason: string;
}

export class RetryPolicy {
  readonly maxRetries: number;
  readonly baseS: number;
  readonly capS: number;
  readonly maxRetryAfterS: number;

  constructor(maxRetries = 2, baseS = 0.5, capS = 8, maxRetryAfterS = 60) {
    this.maxRetries = maxRetries;
    this.baseS = baseS;
    this.capS = capS;
    this.maxRetryAfterS = maxRetryAfterS;
  }

  retryable(_response: ProviderResponse): boolean {
    // TODO: x-should-retry first, then the status rules.
    return true;
  }

  /** `attempt` counts the failed attempts so far, from 0 for the first. */
  decide(
    _attempt: number,
    _response: ProviderResponse,
    _rand: () => number,
  ): RetryDecision {
    // TODO: success, not retryable, budget, retry-after, then backoff.
    return { retry: true, delayS: 1, reason: "always retry" };
  }
}
