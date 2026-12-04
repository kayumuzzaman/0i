// Step 20, bulkheads. At 100 checkouts a second the recommendation call takes 1.8 s, under the
// 2 s timeout, so nothing fails. Yet slow successful calls fill the shared 200-thread pool and
// payment waits behind them. Give each dependency its own limited pool and a short wait.
import { Sim } from "./sim.ts";
import { VIDEO_NUMBERS } from "./shop.ts";
import { withTimeout } from "./s17-timeouts.ts";
import { CircuitBreaker } from "./s19-breaker.ts";
import type { BreakerState } from "./s19-breaker.ts";

export type PageMode = "shared-pool" | "bulkheads";

export interface PageResult {
  paymentWaitsP99Ms: number; // from asking for a slot to payment's answer, so 300 ms is no queue at all
  recsRejected: number;
  breakerState: BreakerState; // the breaker around recommendations
  recsSlotsPeak: number; // the most slots recommendations held at one moment
  waitingAt5s: number; // callers queued for a slot, all pools together, five seconds into the peak
  waitingAt10s: number; // and when the ten seconds of traffic have all arrived
  checkoutsCompleted: number;
}

const INVENTORY_MS = 100; // not from the video: a quick stock check
const MAX_WAIT_MS = 50;

interface Waiter {
  give: (release: () => void) => void;
  drop: () => void;
}

// The kernel's Pool has no wait limit. A bulkhead needs one, so it lives here in the step file.
class LimitedPool {
  readonly size: number;
  readonly maxWaitMs: number;
  #inUse = 0;
  #waiters: Waiter[] = [];

  constructor(_sim: Sim, size: number, maxWaitMs: number) {
    this.size = size;
    this.maxWaitMs = maxWaitMs;
  }

  acquire(sim: Sim): Promise<(() => void) | null> {
    if (this.#inUse < this.size) {
      this.#inUse += 1;
      return Promise.resolve(this.#releaser());
    }
    return new Promise((resolve) => {
      let settled = false;
      const waiter: Waiter = {
        give: (release) => { if (settled) release(); else { settled = true; resolve(release); } },
        drop: () => {
          if (settled) return;
          settled = true;
          const i = this.#waiters.indexOf(waiter);
          if (i >= 0) this.#waiters.splice(i, 1);
          resolve(null);
        },
      };
      this.#waiters.push(waiter);
      if (Number.isFinite(this.maxWaitMs)) sim.after(this.maxWaitMs, () => waiter.drop());
    });
  }

  inUse(): number {
    return this.#inUse;
  }

  waiting(): number {
    return this.#waiters.length;
  }

  #releaser(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.#waiters.shift();
      if (next) next.give(this.#releaser());
      else this.#inUse -= 1;
    };
  }
}

function p99(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.99) - 1)] ?? 0;
}

export async function page(mode: PageMode, seed: number): Promise<PageResult> {
  const sim = new Sim(seed);
  const breaker = new CircuitBreaker(); // around recommendations, the slow dependency
  // Shared: one pool of 200 slots for every call, and a caller waits as long as it takes.
  // Bulkheads: the same 200 slots divided, recommendations 20 and the other two 90 each, and a
  // caller that cannot get a slot within 50 ms is turned away.
  const shared = new LimitedPool(sim, VIDEO_NUMBERS.threads, Infinity);
  const share = (VIDEO_NUMBERS.threads - VIDEO_NUMBERS.recommendationsPool) / 2;
  const recsPool = mode === "shared-pool" ? shared : new LimitedPool(sim, VIDEO_NUMBERS.recommendationsPool, MAX_WAIT_MS);
  const stockPool = mode === "shared-pool" ? shared : new LimitedPool(sim, share, MAX_WAIT_MS);
  const paymentPool = mode === "shared-pool" ? shared : new LimitedPool(sim, share, MAX_WAIT_MS);

  const pools = [...new Set([recsPool, stockPool, paymentPool])];
  const waitingNow = () => pools.reduce((n, p) => n + p.waiting(), 0);
  let waitingAt5s = 0, waitingAt10s = 0;
  sim.at(5000, () => { waitingAt5s = waitingNow(); });
  sim.at(10_000, () => { waitingAt10s = waitingNow(); });

  const paymentWaits: number[] = [];
  let recsRejected = 0, recsHeld = 0, recsPeak = 0, completed = 0;
  const peak = VIDEO_NUMBERS.peakCheckoutsPerSecond;
  const count = peak * 10; // ten seconds of the evening peak; in the shared pool the queue grows all the while

  for (let i = 0; i < count; i += 1) {
    sim.at((i * 1000) / peak, () => {
      void (async () => {
        // "Customers also bought": optional. A rejected call means no suggestions, not no order.
        const recsSlot = await recsPool.acquire(sim);
        if (recsSlot === null) recsRejected += 1;
        else {
          recsHeld += 1;
          recsPeak = Math.max(recsPeak, recsHeld);
          // 1,800 ms is under the 2,000 ms timeout, so the call succeeds and the breaker sees no failure
          await breaker.call(sim, () => withTimeout(sim, sim.sleep(VIDEO_NUMBERS.slowRecommendationsMs), VIDEO_NUMBERS.timeoutMs));
          recsHeld -= 1;
          recsSlot();
        }
        const stockSlot = await stockPool.acquire(sim);
        if (stockSlot === null) return;
        await sim.sleep(INVENTORY_MS);
        stockSlot();
        const started = sim.now();
        const paySlot = await paymentPool.acquire(sim);
        if (paySlot === null) return;
        await sim.sleep(VIDEO_NUMBERS.normalPaymentMs);
        paySlot();
        paymentWaits.push(sim.now() - started);
        completed += 1;
      })();
    });
  }

  await sim.run();
  return {
    paymentWaitsP99Ms: p99(paymentWaits), recsRejected, breakerState: breaker.state(sim),
    recsSlotsPeak: recsPeak, waitingAt5s, waitingAt10s, checkoutsCompleted: completed,
  };
}
