/**
 * Chapter 34: retries with backoff and jitter, timeouts and a deadline, a circuit
 * breaker, a fallback provider and idempotent writes.
 *
 * Providers are scripted: each call returns the next recorded outcome, and time is a
 * simulated clock, so nothing sleeps and every run prints the same lines as
 * reliability.py. The jitter comes from the same seeded generator in both languages.
 */
import { mulberry32 } from "./latency.ts";

// #region retry
export interface Outcome {
  status: number;
  latencyMs: number;
  retryAfterS?: number;
}

export class ScriptedProvider {
  calls = 0;
  readonly name: string;
  readonly script: Outcome[];
  constructor(name: string, script: Outcome[]) {
    this.name = name;
    this.script = script;
  }
  call(): Outcome {
    return this.script[Math.min(this.calls++, this.script.length - 1)];
  }
}

// The statuses the Anthropic SDK retries by default: 408, 409, 429 and 500 and above.
export const retryable = (status: number) =>
  status === 408 || status === 409 || status === 429 || status >= 500;

export interface RetryPolicy {
  maxAttempts: number;
  baseMs: number;
  capMs: number;
  attemptTimeoutMs: number;
  deadlineMs: number; // the whole call, retries included, must finish by then
}

export function callWithRetries(
  p: ScriptedProvider,
  policy: RetryPolicy,
  rand: () => number,
  log: string[],
): boolean {
  let now = 0;
  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    if (now + policy.attemptTimeoutMs > policy.deadlineMs) {
      log.push(
        `  t=${now}ms stop: no time left for another attempt before the ${policy.deadlineMs}ms deadline`,
      );
      return false;
    }
    const o = p.call();
    const timedOut = o.latencyMs > policy.attemptTimeoutMs;
    const status = timedOut ? 408 : o.status;
    now += timedOut ? policy.attemptTimeoutMs : o.latencyMs;
    log.push(
      `  t=${now}ms attempt ${attempt}: ${timedOut ? "timed out (408)" : status}`,
    );
    if (status < 400) return true;
    if (!retryable(status)) {
      log.push("  not retryable: fix the request, do not repeat it");
      return false;
    }
    if (attempt === policy.maxAttempts) break;
    const ceiling = Math.min(policy.capMs, policy.baseMs * 2 ** (attempt - 1));
    const wait =
      o.retryAfterS !== undefined
        ? o.retryAfterS * 1000
        : Math.floor(rand() * ceiling);
    log.push(
      `  wait ${wait}ms (${o.retryAfterS !== undefined ? "retry-after header" : `full jitter, ceiling ${ceiling}ms`})`,
    );
    now += wait;
  }
  log.push("  gave up after the last attempt");
  return false;
}
// #endregion retry

// #region breaker
export type State = "CLOSED" | "OPEN" | "HALF_OPEN";

export class CircuitBreaker {
  state: State = "CLOSED";
  private failures = 0;
  private openedAt = 0;
  private probing = false;
  readonly threshold: number;
  readonly cooldownMs: number;
  constructor(threshold: number, cooldownMs: number) {
    this.threshold = threshold;
    this.cooldownMs = cooldownMs;
  }
  /** May a request go to the provider now? In HALF_OPEN only one probe is let through. */
  allow(now: number): boolean {
    if (this.state === "OPEN" && now - this.openedAt >= this.cooldownMs) {
      this.state = "HALF_OPEN";
      this.probing = false;
    }
    if (this.state === "CLOSED") return true;
    if (this.state === "HALF_OPEN" && !this.probing) {
      this.probing = true;
      return true;
    }
    return false;
  }
  success(): void {
    this.state = "CLOSED";
    this.failures = 0;
    this.probing = false;
  }
  failure(now: number): void {
    this.failures++;
    if (this.state === "HALF_OPEN" || this.failures >= this.threshold) {
      this.state = "OPEN";
      this.openedAt = now;
      this.probing = false;
    }
  }
}
// #endregion breaker

// #region fallback
/** Primary behind a breaker, a second provider as fallback. Returns who served the request. */
export function serve(
  now: number,
  breaker: CircuitBreaker,
  primary: ScriptedProvider,
  fallback: ScriptedProvider,
): string {
  if (breaker.allow(now)) {
    const o = primary.call();
    if (!retryable(o.status)) {
      // Success, or a mistake in the request itself: either way the provider answered.
      breaker.success();
      return o.status < 400
        ? `${primary.name} (${o.latencyMs}ms)`
        : `${primary.name} refused the request with ${o.status}: the caller must fix it`;
    }
    // The failure is known only when the call ends.
    breaker.failure(now + o.latencyMs);
    const f = fallback.call();
    return `${fallback.name} after a ${o.status} (${o.latencyMs + f.latencyMs}ms)`;
  }
  const f = fallback.call();
  return `${fallback.name}, breaker open, primary not tried (${f.latencyMs}ms)`;
}

/** A write that is safe to retry: the same idempotency key returns the stored result. */
export class EmailService {
  sent = 0;
  private readonly done = new Map<string, string>();
  send(to: string, key?: string): string {
    if (key && this.done.has(key)) return this.done.get(key) as string;
    this.sent++;
    const id = `msg-${this.sent}`;
    if (key) this.done.set(key, id);
    return id;
  }
}
// #endregion fallback

function retryDemo(): string[] {
  const policy: RetryPolicy = {
    maxAttempts: 4,
    baseMs: 500,
    capMs: 8000,
    attemptTimeoutMs: 5000,
    deadlineMs: 15000,
  };
  const rand = mulberry32(7);
  const out: string[] = [];
  const cases: [string, Outcome[]][] = [
    [
      "overloaded, then rate limited, then fine",
      [
        { status: 529, latencyMs: 300 },
        { status: 429, latencyMs: 40, retryAfterS: 2 },
        { status: 200, latencyMs: 900 },
      ],
    ],
    ["a bad request", [{ status: 400, latencyMs: 60 }]],
    ["a provider that hangs", [{ status: 200, latencyMs: 30000 }]],
  ];
  for (const [label, script] of cases) {
    out.push(`${label}:`);
    const ok = callWithRetries(
      new ScriptedProvider("p", script),
      policy,
      rand,
      out,
    );
    out.push(`  result: ${ok ? "success" : "failure"}`);
  }
  return out;
}

function breakerDemo(): string[] {
  const breaker = new CircuitBreaker(3, 1000);
  const events: [number, boolean][] = [
    [0, false],
    [100, false],
    [200, false],
    [300, true],
    [1300, false],
    [1400, true],
    [2400, true],
    [2500, true],
  ];
  return events.map(([t, ok]) => {
    const at = `t=${String(t).padStart(4)}ms`;
    if (!breaker.allow(t))
      return `${at} ${"rejected without calling".padEnd(24)} -> ${breaker.state}`;
    const kind = breaker.state === "HALF_OPEN" ? "probe" : "call";
    if (ok) breaker.success();
    else breaker.failure(t);
    return `${at} ${`${kind} ${ok ? "succeeded" : "failed"}`.padEnd(24)} -> ${breaker.state}`;
  });
}

function fallbackDemo(): string[] {
  const breaker = new CircuitBreaker(3, 1000);
  const primary = new ScriptedProvider("vendor-a", [
    { status: 503, latencyMs: 2000 },
    { status: 503, latencyMs: 2000 },
    { status: 503, latencyMs: 2000 },
    { status: 200, latencyMs: 700 },
  ]);
  const fallback = new ScriptedProvider("vendor-b", [
    { status: 200, latencyMs: 450 },
  ]);
  const out = [0, 2500, 5000, 7500, 7600, 8100].map(
    (t, i) =>
      `request ${i + 1} at t=${t}ms: ${serve(t, breaker, primary, fallback)}`,
  );
  const mail = new EmailService();
  mail.send("dana@acme.example", "reply-8812"); // the provider sent it, but the response was lost
  mail.send("dana@acme.example", "reply-8812"); // so the client retried with the same key
  const plain = new EmailService();
  plain.send("dana@acme.example");
  plain.send("dana@acme.example");
  out.push(
    `emails sent after one retry: with an idempotency key ${mail.sent}, without ${plain.sent}`,
  );
  return out;
}

const SECTIONS: Record<string, [string, () => string[]]> = {
  retry: [
    "Retries: backoff with full jitter, retry-after, a deadline",
    retryDemo,
  ],
  breaker: ["A circuit breaker: threshold 3, cooldown 1000 ms", breakerDemo],
  fallback: [
    "Fallback to a second provider, and idempotent writes",
    fallbackDemo,
  ],
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(SECTIONS);
  wanted.forEach((key, i) => {
    const [title, demo] = SECTIONS[key];
    console.log(`${i ? "\n" : ""}== ${title} ==`);
    for (const line of demo()) console.log(line);
  });
}
