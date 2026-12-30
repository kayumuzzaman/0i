// Step 19, the circuit breaker. After too many failed calls the order service stops calling
// payment at all: closed lets calls through, open fails them in no virtual time, half-open lets a
// few trials through. A declined card is a customer's answer, not a broken dependency, so it does
// not count. Time is the Sim's clock, so the 30 s cool-down costs no wall-clock time.
import { HttpError, customerId, idempotencyKey, orderId } from "./contract.ts";
import { VIDEO_NUMBERS } from "./shop.ts";
import { Sim } from "./sim.ts";
import { PaymentCompany } from "./world.ts";
import { withTimeout } from "./s17-timeouts.ts";
import { PAYMENT_POLICY, shouldRetry, withRetry } from "./s18-retries.ts";

export type BreakerState = "closed" | "open" | "half-open";

export interface BreakerConfig {
  failureRate?: number;
  window?: number;
  minCalls?: number;
  openMs?: number;
  halfOpenProbes?: number;
}

export const DEFAULT_BREAKER_CONFIG = {
  failureRate: 0.5, window: 20, minCalls: 20, openMs: 30_000, halfOpenProbes: 3,
} as const;

export class BreakerOpen extends Error {
  constructor(message = "the payment breaker is open") {
    super(message);
    this.name = "BreakerOpen";
  }
}

export class CircuitBreaker {
  #cfg: Required<BreakerConfig>;
  #state: BreakerState = "closed";
  #openUntil = 0;
  #outcomes: boolean[] = [];
  #probes = 0;
  #lastFailures = 0;
  #halfOpenEntries = 0;
  #halfOpenGeneration = 0;

  constructor(config: BreakerConfig = {}) {
    this.#cfg = { ...DEFAULT_BREAKER_CONFIG, ...config };
  }

  get lastFailures(): number {
    return this.#lastFailures;
  }

  // How many times the cool-down ended and the breaker went half-open; the tests count cycles with it.
  get halfOpenEntries(): number {
    return this.#halfOpenEntries;
  }

  get outcomes(): readonly boolean[] {
    return this.#outcomes;
  }

  state(sim: Sim): BreakerState {
    if (this.#state === "open" && sim.now() >= this.#openUntil) {
      this.#state = "half-open";
      this.#halfOpenEntries += 1;
      this.#halfOpenGeneration += 1;
    }
    return this.#state;
  }

  async call<T>(sim: Sim, work: () => Promise<T>): Promise<T> {
    const state = this.state(sim);
    if (state === "open") throw new BreakerOpen();
    if (state === "half-open" && this.#probes >= this.#cfg.halfOpenProbes) throw new BreakerOpen("too many trials");
    const trial = state === "half-open";
    const generation = this.#halfOpenGeneration;
    if (trial) this.#probes += 1;
    try {
      const result = await work();
      this.#record(sim, true, trial, generation); // a declined card arrives here as a result, not a failure
      return result;
    } catch (error) {
      // A server error is a failure even when the retry rule would not repeat it. A client
      // error or a decline is the caller's answer, not evidence that payment is broken.
      const failure = shouldRetry(error) || (error instanceof HttpError && error.status >= 500);
      this.#record(sim, !failure, trial, generation);
      throw error;
    } finally {
      if (trial) this.#probes -= 1;
    }
  }

  // For tests that already know the answer, and for the "declined cards never trip it" case.
  observe(sim: Sim, ok: boolean): void {
    this.#record(sim, ok, false);
  }

  #open(sim: Sim): void {
    this.#state = "open";
    this.#openUntil = sim.now() + this.#cfg.openMs;
  }

  #record(sim: Sim, ok: boolean, trial: boolean, generation = this.#halfOpenGeneration): void {
    if (trial) {
      // A trial only speaks for the half-open window that admitted it. A late result from an
      // earlier window must not close a reopened breaker or stretch its cool-down.
      if (this.#state !== "half-open" || generation !== this.#halfOpenGeneration) return;
      if (ok) {
        this.#state = "closed"; // one good trial is enough; the remaining probes are unused
        this.#outcomes = [];
      } else {
        this.#open(sim);
      }
      return;
    }
    // The same holds for a call that started while the breaker was closed: once it has opened, a
    // late failure says nothing new and must not start the cool-down again.
    if (this.#state !== "closed" || generation !== this.#halfOpenGeneration) return;
    this.#outcomes.push(ok);
    if (this.#outcomes.length > this.#cfg.window) this.#outcomes.shift();
    const failures = this.#outcomes.filter((x) => !x).length;
    if (this.#outcomes.length >= this.#cfg.minCalls && failures > this.#outcomes.length * this.#cfg.failureRate) {
      this.#lastFailures = failures;
      this.#open(sim);
    }
  }
}

export type OutageMode = "no-breaker" | "breaker";

export interface PaymentDownResult {
  checkouts: number;
  failed: number;
  callsToPayment: number;
  meanWaitMs: number;
  maxWaitMs: number;
  peakCheckoutsWaiting: number; // checkouts in progress at once: each one holds a thread
  callsBeforeFirstOpen: number; // breaker mode: calls that reached payment while the breaker was closed
  trialCalls: number; // breaker mode: calls that reached payment as half-open trials
  halfOpenCycles: number; // breaker mode: how many times the cool-down ended and trials began
}

// Payment stops answering for ten minutes while 20 checkouts arrive every second. Every attempt has
// its two-second timeout inside the breaker, so the breaker sees the timeout as a failure. Without
// a breaker each checkout runs the whole retry policy; with one, it fails as soon as the breaker is open.
export async function paymentDown(mode: OutageMode, seed: number): Promise<PaymentDownResult> {
  const sim = new Sim(seed);
  const pay = new PaymentCompany(sim, { latencyMs: VIDEO_NUMBERS.normalPaymentMs, lostRequest: 1 });
  const breaker = new CircuitBreaker();
  const checkouts = VIDEO_NUMBERS.checkoutsPerSecond * 10 * 60;
  let failed = 0, callsToPayment = 0, waiting = 0, peak = 0, totalWait = 0, maxWait = 0;
  let callsWhileClosed = 0, trialCalls = 0;

  for (let i = 0; i < checkouts; i += 1) {
    sim.at(i * (1000 / VIDEO_NUMBERS.checkoutsPerSecond), () => {
      const order = orderId(`o-${String(i + 1).padStart(5, "0")}`);
      const req = { order, customer: customerId("c01"), amountCents: 9000, idempotencyKey: idempotencyKey(`${order}:authorize`) };
      const attempt = () => {
        callsToPayment += 1;
        if (mode === "breaker") {
          if (breaker.state(sim) === "half-open") trialCalls += 1;
          else callsWhileClosed += 1;
        }
        return pay.authorize(req);
      };
      // The timeout sits inside the breaker, so a call that never answers counts as a failure.
      const guarded = () => breaker.call(sim, () => withTimeout(sim, attempt(), PAYMENT_POLICY.timeoutMs));
      const started = sim.now();
      waiting += 1;
      peak = Math.max(peak, waiting);
      void withRetry(sim, mode === "breaker" ? guarded : attempt)
        .catch(() => { failed += 1; })
        .then(() => {
          waiting -= 1;
          const waited = sim.now() - started;
          totalWait += waited;
          maxWait = Math.max(maxWait, waited);
        });
    });
  }

  await sim.run();
  return {
    checkouts, failed, callsToPayment, meanWaitMs: Math.round(totalWait / checkouts), maxWaitMs: maxWait, peakCheckoutsWaiting: peak,
    callsBeforeFirstOpen: callsWhileClosed, trialCalls, halfOpenCycles: breaker.halfOpenEntries,
  };
}
