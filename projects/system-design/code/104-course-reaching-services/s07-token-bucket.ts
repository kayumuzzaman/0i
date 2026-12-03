// Step 7, rate limiting. One counting style resets on the minute and lets a burst cross the
// boundary twice; the token bucket allows a small burst and then only the refill rate. A bucket in
// every gateway copy multiplies the limit, so the copies need to count in one shared place.
import { Sim } from "./sim.ts";
import { VIDEO_NUMBERS } from "./shop.ts";

// A counter that forgets everything when the minute changes. Requests in the last second before
// the boundary and in the first second after it each get a full allowance.
export class FixedWindow {
  #limit: number;
  #windowMs: number;
  #start = 0;
  #count = 0;

  constructor(limit: number, windowMs: number) {
    this.#limit = limit;
    this.#windowMs = windowMs;
  }

  allow(nowMs: number): boolean {
    const start = Math.floor(nowMs / this.#windowMs) * this.#windowMs;
    if (start !== this.#start) {
      this.#start = start;
      this.#count = 0;
    }
    if (this.#count >= this.#limit) return false;
    this.#count += 1;
    return true;
  }
}

// Capacity is the burst. Tokens refill continuously at refillPerSec; a refusal says when a token
// is expected, so a caller can answer 429 with a Retry-After instead of guessing.
export class TokenBucket {
  #capacity: number;
  #refillPerSec: number;
  #tokens: number;
  #last = 0;

  constructor(capacity: number, refillPerSec: number) {
    this.#capacity = capacity;
    this.#refillPerSec = refillPerSec;
    this.#tokens = capacity;
  }

  take(nowMs: number): { ok: true } | { ok: false; retryAfterMs: number } {
    const elapsed = Math.max(0, nowMs - this.#last);
    this.#tokens = Math.min(this.#capacity, this.#tokens + (elapsed / 1000) * this.#refillPerSec);
    this.#last = nowMs;
    if (this.#tokens >= 1) {
      this.#tokens -= 1;
      return { ok: true };
    }
    return { ok: false, retryAfterMs: Math.ceil(((1 - this.#tokens) / this.#refillPerSec) * 1000) };
  }
}

// What the gateway answers. A refusal becomes 429 Too Many Requests with a Retry-After header,
// which HTTP gives in whole seconds, so the wait is rounded up.
export function admit(bucket: TokenBucket, nowMs: number): { status: 200 | 429; headers: Record<string, string>; waitMs: number } {
  const taken = bucket.take(nowMs);
  if (taken.ok) return { status: 200, headers: {}, waitMs: 0 };
  return { status: 429, headers: { "retry-after": String(Math.ceil(taken.retryAfterMs / 1000)) }, waitMs: taken.retryAfterMs };
}

export type LimiterMode = "none" | "fixed" | "bucket" | "bucket-per-copy" | "bucket-shared";

export interface HotResult {
  normalSuccess: number;   // share of normal clients' requests the service answered
  normalServed: number;
  normalTotal: number;
  hotServed: number;
  hotPerMinute: number;    // steady-state admissions for the hot client
  boundaryAdmitted: number; // fixed window or bucket: of 100 requests a second before a minute boundary and 100 a second after
}

const perSecond = (perMinute: number) => perMinute / 60;
const hotPerSecond = perSecond(VIDEO_NUMBERS.hotClientPerMinute); // 50 a second
const servicePerSecond = 20; // the product service does 1,200 a minute
const copies = VIDEO_NUMBERS.gatewayCopies;

type Gate = (nowMs: number, copy: number) => boolean;

// Every client gets the same limit, 100 a minute, as a bucket of 20 or as a fixed window. Only the
// hot client is spread over the gateway copies; with "bucket-per-copy" each copy keeps its own bucket.
const newBucket = () => new TokenBucket(VIDEO_NUMBERS.bucketSize, perSecond(VIDEO_NUMBERS.limitPerMinute));

function gate(mode: LimiterMode): Gate {
  if (mode === "none") return () => true;
  if (mode === "fixed") {
    const window = new FixedWindow(VIDEO_NUMBERS.limitPerMinute, 60_000);
    return (nowMs) => window.allow(nowMs);
  }
  if (mode === "bucket-per-copy") {
    const buckets = Array.from({ length: copies }, newBucket);
    return (nowMs, copy) => buckets[copy % copies]!.take(nowMs).ok;
  }
  const bucket = newBucket();
  return (nowMs) => bucket.take(nowMs).ok;
}

// The same 200 requests against each limiter: 100 at 59 s, one second before a minute boundary,
// and 100 at 61 s, one second after it.
export function boundaryBurst(limiter: "fixed" | "bucket"): number {
  const window = new FixedWindow(VIDEO_NUMBERS.limitPerMinute, 60_000);
  const bucket = newBucket();
  const allow = (nowMs: number) => (limiter === "fixed" ? window.allow(nowMs) : bucket.take(nowMs).ok);
  let admitted = 0;
  for (const nowMs of [59_000, 61_000]) {
    for (let i = 0; i < VIDEO_NUMBERS.limitPerMinute; i += 1) if (allow(nowMs)) admitted += 1;
  }
  return admitted;
}

// Ten normal clients each ask once a second; one hot client asks fifty times a second. The service
// admits the first twenty requests in each second, in arrival order, and the hot client's requests
// arrive first, so with no limit it starves everyone behind it. That is the worst case, chosen on
// purpose. Arrival times are fixed, so the seed changes nothing here; it only names the run.
async function traffic(mode: LimiterMode, seed: number, minutes: number) {
  const sim = new Sim(seed);
  const hotGate = gate(mode);
  const normalGates = Array.from({ length: 10 }, () => gate(mode === "bucket-per-copy" ? "bucket" : mode));
  const perMinute = new Map<number, number>();
  let hotServed = 0, normalServed = 0, normalTotal = 0;
  let second = -1, used = 0, hotCopy = 0;

  const service = (nowMs: number): boolean => {
    const s = Math.floor(nowMs / 1000);
    if (s !== second) {
      second = s;
      used = 0;
    }
    if (used >= servicePerSecond) return false;
    used += 1;
    return true;
  };

  for (let s = 0; s < minutes * 60; s += 1) {
    for (let k = 0; k < hotPerSecond; k += 1) {
      const nowMs = s * 1000;
      sim.at(nowMs, () => {
        const copy = hotCopy++ % copies;
        if (!hotGate(nowMs, copy) || !service(nowMs)) return;
        hotServed += 1;
        const m = Math.floor(nowMs / 60_000);
        perMinute.set(m, (perMinute.get(m) ?? 0) + 1);
      });
    }
    // The normal clients start one second in. In the first second a full bucket lets the hot client
    // take 20 requests at once, which is every slot the service has in that second: the burst the
    // bucket allows on purpose. From then on the hot client gets one or two a second.
    if (s === 0) continue;
    for (let i = 0; i < 10; i += 1) {
      const nowMs = s * 1000 + 30 + i * 5;
      sim.at(nowMs, () => {
        normalTotal += 1;
        if (!normalGates[i]!(nowMs, 0) || !service(nowMs)) return;
        normalServed += 1;
      });
    }
  }
  await sim.run();
  const later = [...perMinute.entries()].filter(([m]) => m > 0);
  const hotPerMinute = later.length > 0
    ? later.reduce((sum, [, n]) => sum + n, 0) / later.length
    : perMinute.get(0) ?? 0;
  return { hotServed, normalServed, normalTotal, hotPerMinute: Math.round(hotPerMinute) };
}

export async function hotClient(limiter: LimiterMode, seed: number): Promise<HotResult> {
  const minutes = limiter === "bucket-per-copy" || limiter === "bucket-shared" ? 5 : 1;
  const flow = await traffic(limiter, seed, minutes);
  return {
    normalSuccess: flow.normalTotal === 0 ? 0 : flow.normalServed / flow.normalTotal,
    normalServed: flow.normalServed,
    normalTotal: flow.normalTotal,
    hotServed: flow.hotServed,
    hotPerMinute: flow.hotPerMinute,
    boundaryAdmitted: limiter === "fixed" || limiter === "bucket" ? boundaryBurst(limiter) : 0,
  };
}
