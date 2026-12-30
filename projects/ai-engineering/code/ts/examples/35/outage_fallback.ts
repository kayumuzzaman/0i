// Chapter 35: a provider outage, with retries, a circuit breaker and fallbacks.
//
// Five simulated minutes, one request every 2 s, on a simulated clock (nothing
// sleeps and nothing calls a network). The primary answers HTTP 529 from
// t=60 s to t=180 s; in the third scenario the secondary is also down from
// t=100 s to t=140 s.
//
// The client retries a retryable error at most twice with exponential backoff
// and full jitter (seeded, so both tracks draw the same numbers), keeps a
// circuit breaker on the primary (OPEN after 5 failed attempts in a row, one
// probe after 30 s), and falls back per request: primary, then the secondary
// provider, then an honest degraded answer. It is compared with a naive client
// that has no breaker. All timings are EXAMPLE values. The Python twin,
// outage_fallback.py, prints the same.

/** Park-Miller minimal standard generator: exact in both languages. */
export class Rng {
  state: number;
  constructor(seed: number) {
    this.state = seed;
  }
  next(): number {
    this.state = (this.state * 48271) % 2147483647;
    return this.state / 2147483647;
  }
}

export class Provider {
  calls = 0;
  readonly name: string;
  readonly down: [number, number][];
  readonly okLatency: number;
  constructor(name: string, down: [number, number][], okLatency: number) {
    this.name = name;
    this.down = down;
    this.okLatency = okLatency;
  }
  /** Return [succeeded, seconds the attempt took]. */
  call(now: number): [boolean, number] {
    this.calls += 1;
    if (this.down.some(([start, end]) => start <= now && now < end))
      return [false, 0.3]; // a fast 529
    return [true, this.okLatency];
  }
}

const t = (now: number) => `t=${now.toFixed(1).padStart(5)}s`;

export class Breaker {
  state: "CLOSED" | "OPEN" | "HALF-OPEN" = "CLOSED";
  failures = 0;
  openedAt = 0;
  log: string[] = [];
  readonly threshold: number;
  readonly cooldown: number;
  constructor(threshold = 5, cooldown = 30) {
    this.threshold = threshold;
    this.cooldown = cooldown;
  }
  allow(now: number): boolean {
    if (this.state === "OPEN" && now - this.openedAt >= this.cooldown) {
      this.state = "HALF-OPEN";
      this.log.push(`${t(now)} HALF-OPEN: one probe goes through`);
      return true;
    }
    return this.state === "CLOSED"; // HALF-OPEN: wait for the result of the probe
  }
  success(now: number): void {
    if (this.state === "HALF-OPEN")
      this.log.push(`${t(now)} CLOSED: the probe succeeded`);
    this.state = "CLOSED";
    this.failures = 0;
  }
  failure(now: number): void {
    this.failures += 1;
    if (this.state === "HALF-OPEN") {
      this.log.push(`${t(now)} OPEN again: the probe failed`);
      this.state = "OPEN";
      this.openedAt = now;
    } else if (this.failures >= this.threshold) {
      this.log.push(
        `${t(now)} OPEN after ${this.failures} failed attempts in a row`,
      );
      this.state = "OPEN";
      this.openedAt = now;
    }
  }
}

/** Try one provider. Return [succeeded, seconds spent]. */
export function callWithRetries(
  provider: Provider,
  start: number,
  rng: Rng,
  breaker: Breaker | null,
  maxRetries = 2,
): [boolean, number] {
  let spent = 0;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const now = start + spent;
    if (breaker && !breaker.allow(now)) return [false, spent];
    const [ok, took] = provider.call(now);
    spent += took;
    if (ok) {
      breaker?.success(start + spent);
      return [true, spent];
    }
    if (breaker) {
      breaker.failure(start + spent);
      if (breaker.state === "OPEN") return [false, spent];
    }
    if (attempt < maxRetries) spent += rng.next() * 0.5 * 2 ** attempt; // full jitter: 0..0.5, 0..1.0
  }
  return [false, spent];
}

function p95(values: number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.ceil((95 * ordered.length) / 100) - 1];
}

function scenario(
  title: string,
  secondaryDown: [number, number][],
  useBreaker: boolean,
): void {
  console.log(`== ${title}`);
  const primary = new Provider("primary", [[60, 180]], 1.2);
  const secondary = new Provider("secondary", secondaryDown, 1.8);
  const breaker = useBreaker ? new Breaker() : null;
  const rng = new Rng(20261227);
  const paths = { primary: 0, secondary: 0, degraded: 0 };
  const waits: number[] = [];
  for (let n = 0; n < 150; n++) {
    const start = n * 2;
    let [ok, spent] = callWithRetries(primary, start, rng, breaker);
    if (ok) paths.primary += 1;
    else {
      const [ok2, spent2] = callWithRetries(
        secondary,
        start + spent,
        rng,
        null,
        1,
      );
      spent += spent2;
      if (ok2) paths.secondary += 1;
      else paths.degraded += 1;
    }
    waits.push(spent);
  }
  for (const line of breaker?.log ?? []) console.log(`  ${line}`);
  console.log(
    `  answered by primary ${paths.primary}, secondary ${paths.secondary}, degraded ${paths.degraded} (of 150)`,
  );
  console.log(
    `  calls sent to the primary: ${primary.calls}; to the secondary: ${secondary.calls}`,
  );
  console.log(
    `  user wait: p95 ${p95(waits).toFixed(2)} s, worst ${Math.max(...waits).toFixed(2)} s`,
  );
}

function main(): void {
  console.log(
    "=== Chapter 35: a provider outage (EXAMPLE timings, simulated clock) ===",
  );
  scenario("naive: retry the primary, then fall back, no breaker", [], false);
  scenario("with a circuit breaker on the primary", [], true);
  scenario("both providers down from 100 s to 140 s", [[100, 140]], true);
}

main();
