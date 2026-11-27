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

const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);
const UNITS: Record<string, number> = {
  h: 3_600_000,
  m: 60_000,
  s: 1000,
  ms: 1,
};

// #region duration
/** "6m0s" -> 360000. Units h, m, s and ms; a missing or unknown unit is invalid. */
export function durationMs(text: string): number | undefined {
  const parts = [...text.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)];
  if (parts.length === 0 || parts.map((p) => p[0]).join("") !== text)
    return undefined;
  return parts.reduce(
    (sum, [, n, unit]) => sum + Number(n) * (UNITS[unit as string] ?? 0),
    0,
  );
}
// #endregion duration

export function serverDelayMs(
  headers: Record<string, string>,
  nowMs: number,
): number | undefined {
  const retryAfter = headers["retry-after"]?.trim();
  if (retryAfter && /^\d+(\.\d+)?$/.test(retryAfter))
    return Number(retryAfter) * 1000;

  const openai = ["x-ratelimit-reset-requests", "x-ratelimit-reset-tokens"]
    .map((name) =>
      headers[name] === undefined
        ? undefined
        : durationMs(headers[name].trim()),
    )
    .filter((ms): ms is number => ms !== undefined);
  if (openai.length > 0) return Math.max(...openai);

  const claude = Object.entries(headers)
    .filter(([name]) => /^anthropic-ratelimit-.+-reset$/.test(name))
    .map(([, value]) => Date.parse(value))
    .filter((time) => Number.isFinite(time));
  if (claude.length > 0) return Math.max(0, Math.max(...claude) - nowMs);
  return undefined;
}

export async function withRetry<T extends Reply>(
  call: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const { maxAttempts, baseDelayMs, maxDelayMs } = options;
  if (
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 1 ||
    ![baseDelayMs, maxDelayMs].every((n) => Number.isFinite(n) && n >= 0)
  ) {
    throw new Error(
      "maxAttempts must be a positive integer; delays finite and nonnegative",
    );
  }
  for (let attempt = 1; ; attempt += 1) {
    const reply = await call();
    if (!RETRYABLE.has(reply.status)) return reply;
    if (attempt === maxAttempts) {
      throw new Error(
        `gave up after ${maxAttempts} attempts (last status ${reply.status})`,
      );
    }
    const asked = serverDelayMs(reply.headers, options.now());
    if (asked !== undefined && asked > maxDelayMs) {
      throw new Error(
        `server asked to wait ${asked} ms: too long (max ${maxDelayMs} ms)`,
      );
    }
    const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
    await options.sleep(asked ?? options.random() * backoff);
  }
}
