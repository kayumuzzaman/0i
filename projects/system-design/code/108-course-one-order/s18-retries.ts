// Step 18, retries, backoff and jitter. A thousand checkouts that fail together and retry at
// once are a retry storm. Waiting 1, 2 and 4 s without jitter merely moves the storm; a random
// wait spreads it. Only transient errors are retried, and every attempt keeps the same key.
import { HttpError } from "./contract.ts";
import { VIDEO_NUMBERS } from "./shop.ts";
import { Sim } from "./sim.ts";
import { withTimeout } from "./s17-timeouts.ts";

export class CallTimeout extends Error {
  constructor(message = "call timed out") {
    super(message);
    this.name = "CallTimeout";
  }
}

// 429 means "later", and 502, 503 and 504 mean the other side or the path to it is struggling.
// A 400 or 404 will fail the same way again, and a declined card is the customer's answer.
const TRANSIENT = new Set([429, 502, 503, 504]);

export function shouldRetry(error: unknown): boolean {
  if (error instanceof CallTimeout) return true; // no answer: lost, or slow
  if (error instanceof HttpError) return TRANSIENT.has(error.status);
  return false; // a decline, an open breaker, anything unknown
}

export const PAYMENT_POLICY = {
  timeoutMs: VIDEO_NUMBERS.timeoutMs,
  attempts: VIDEO_NUMBERS.retryAttempts,
  backoffsMs: [1000, 2000], // jitter is drawn from these windows
  budgetMs: VIDEO_NUMBERS.paymentBudgetMs,
} as const;

export interface RetryPolicy { readonly timeoutMs: number; readonly attempts: number; readonly backoffsMs: readonly number[] }

export function worstCaseMs(policy: RetryPolicy = PAYMENT_POLICY): number {
  return policy.attempts * policy.timeoutMs + policy.backoffsMs.reduce((sum, ms) => sum + ms, 0);
}

function attemptWithTimeout<T>(sim: Sim, operation: Promise<T>, ms: number): Promise<T> {
  return withTimeout(sim, operation, ms).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 504) throw new CallTimeout();
    throw error;
  });
}

export async function withRetry<T>(
  sim: Sim, operation: (attempt: number) => Promise<T>, policy: RetryPolicy = PAYMENT_POLICY,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await attemptWithTimeout(sim, operation(attempt), policy.timeoutMs);
    } catch (error) {
      if (attempt >= policy.attempts || !shouldRetry(error)) throw error;
      const backoff = policy.backoffsMs[Math.min(attempt - 1, policy.backoffsMs.length - 1)]!;
      // Retry-After is an instruction; otherwise take a random wait inside the backoff window.
      const waitMs = error instanceof HttpError && error.status === 429 && error.retryAfterMs !== undefined
        ? error.retryAfterMs
        : Math.floor(sim.random() * backoff);
      await sim.sleep(waitMs);
    }
  }
}

export type OutageStrategy = "immediate" | "backoff" | "backoff-jitter";

export interface OutageResult { peakCallsPerSec: number }

// The peak is the busiest one-millisecond slice, scaled to a rate per second. That is why the
// video can say jitter leaves about one retry per millisecond: a thousand calls in one instant
// would be a million a second.
export async function outage(strategy: OutageStrategy, seed: number): Promise<OutageResult> {
  const sim = new Sim(seed);
  const callsAt: number[] = [];
  const backoffs = [1000, 2000, 4000];
  for (let i = 0; i < 1000; i += 1) {
    sim.at(0, () => {
      const retry = (attempt: number): void => {
        const backoff = backoffs[Math.min(attempt - 1, backoffs.length - 1)]!;
        const waitMs = strategy === "immediate" ? 0
          : strategy === "backoff" ? backoff
          : Math.floor(sim.random() * backoff);
        sim.after(waitMs, () => {
          callsAt.push(sim.now());
          if (attempt < VIDEO_NUMBERS.retryAttempts) retry(attempt + 1);
        });
      };
      retry(1);
    });
  }
  await sim.run();
  const perMs = new Map<number, number>();
  for (const at of callsAt) perMs.set(at, (perMs.get(at) ?? 0) + 1);
  return { peakCallsPerSec: Math.max(...perMs.values()) * 1000 };
}

export type RetryOwner = "every-layer" | "one-layer";

// Three layers making three attempts each turn one click into 27 calls. If only one layer
// retries, the other layers pass the answer through and the click is three calls.
export function callsPerClick(layers: number, attemptsPerLayer: number, owner: RetryOwner): number {
  return owner === "every-layer" ? attemptsPerLayer ** layers : attemptsPerLayer;
}
