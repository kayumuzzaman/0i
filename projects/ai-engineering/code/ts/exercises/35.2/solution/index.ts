/**
 * Exercise 35.2 solution: a retry policy that reads the provider's own signals.
 *
 * The rules follow Anthropic's documented SDK behaviour (Errors page, checked
 * 27 December 2026): obey an `x-should-retry` header when the response has
 * one; otherwise retry connection errors and timeouts and the statuses 408,
 * 409, 429 and 500 and above; wait as long as `retry-after` says, otherwise
 * back off exponentially from 0.5 s up to 8 s. Two choices are this book's:
 * full jitter on the backoff, and giving up (so the caller can fall back)
 * when `retry-after` asks for more than `maxRetryAfterS`. HTTP also allows a
 * date in `retry-after`; this policy reads only seconds and treats anything
 * else as no header, so the usual backoff applies.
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

  retryable(response: ProviderResponse): boolean {
    const flag = response.headers["x-should-retry"];
    if (flag === "true" || flag === "false") return flag === "true";
    if (response.status === null) return true;
    return [408, 409, 429].includes(response.status) || response.status >= 500;
  }

  /** `attempt` counts the failed attempts so far, from 0 for the first. */
  decide(
    attempt: number,
    response: ProviderResponse,
    rand: () => number,
  ): RetryDecision {
    if (
      response.status !== null &&
      response.status >= 200 &&
      response.status < 300
    ) {
      return { retry: false, delayS: 0, reason: "succeeded" };
    }
    if (!this.retryable(response))
      return { retry: false, delayS: 0, reason: "not retryable" };
    if (attempt >= this.maxRetries)
      return { retry: false, delayS: 0, reason: "retry budget spent" };
    const header = response.headers["retry-after"] ?? "";
    if (/^[0-9]+(\.[0-9]+)?$/.test(header)) {
      const wait = Number(header);
      if (wait > this.maxRetryAfterS) {
        return {
          retry: false,
          delayS: 0,
          reason: `retry-after ${wait} s is too long: fall back`,
        };
      }
      return { retry: true, delayS: wait, reason: "retry-after" };
    }
    const ceiling = Math.min(this.capS, this.baseS * 2 ** attempt);
    return {
      retry: true,
      delayS: rand() * ceiling,
      reason: "backoff with full jitter",
    };
  }
}
