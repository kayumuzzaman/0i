/**
 * Retry a model call with backoff that listens to the server first.
 *
 * Contract (the tests check exactly this):
 * - `call()` resolves to a reply with a numeric `status` and lower-case `headers`.
 *   Statuses 429, 500, 502, 503, 504 and 529 are retried; any other reply is returned
 *   at once. An exception from `call` propagates unchanged and is not retried.
 * - Before a retry, wait `serverDelayMs(headers, now())` when it gives a number;
 *   otherwise wait `random() * min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1))`
 *   ("full jitter"), where `attempt` is the number of calls made so far.
 * - If the server asks for more than `maxDelayMs`, reject with an Error whose message
 *   contains "too long", without sleeping.
 * - After `maxAttempts` calls that all needed a retry, reject with an Error whose message
 *   contains "gave up after N attempts".
 * - Options: `maxAttempts` a positive integer; `baseDelayMs` and `maxDelayMs` finite and
 *   nonnegative. Anything else rejects with an Error before the first call.
 *
 * `serverDelayMs` reads, in order of precedence:
 * 1. `retry-after` in seconds ("2", "1.5"); other forms are ignored.
 * 2. OpenAI's `x-ratelimit-reset-requests` / `-tokens` durations ("250ms", "1s",
 *    "6m0s", "1h2m3.5s"); the larger value wins.
 * 3. Claude's `anthropic-ratelimit-*-reset` RFC 3339 times; the latest wins, and a time
 *    already passed means 0.
 * It returns undefined when none of these is present and valid.
 */
export type Reply = { status: number; headers: Record<string, string> };
export type RetryOptions = {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  random: () => number;
};

export function serverDelayMs(
  headers: Record<string, string>,
  nowMs: number,
): number | undefined {
  void [headers, nowMs];
  throw new Error("not implemented yet");
}

export async function withRetry<T extends Reply>(
  call: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  void options;
  return call(); // no retries yet
}
