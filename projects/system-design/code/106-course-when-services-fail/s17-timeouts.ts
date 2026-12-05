// Step 17, timeouts. The payment hold normally takes 300 ms; one afternoon the link takes 30 s.
// At 20 checkouts a second the 200 threads are all busy by 10 s, and order history, which never
// calls payment, cannot get a thread. A two-second timeout frees the threads; a budget passed
// downstream lets the callee notice that its work is already too late. No code sleeps in real time.
import { HttpError, customerId, idempotencyKey, orderId } from "./contract.ts";
import type { OrderId, PaymentRequest, PaymentResult } from "./contract.ts";
import { VIDEO_NUMBERS } from "./shop.ts";
import { call, Pool, Sim } from "./sim.ts";
import type { Link, Release } from "./sim.ts";
import { PaymentCompany } from "./world.ts";

export type CheckoutMode = "no-timeout" | "timeout" | "deadline";

// Twenty seconds of an ordinary afternoon: 20 checkouts and 10 order-history views every second.
// The first ten seconds fill the pool; the next ten show what happens to everything else.
export const TRAFFIC = { seconds: 20, checkoutsPerSecond: VIDEO_NUMBERS.checkoutsPerSecond, historyViewsPerSecond: 10 } as const;
const PAGE_PATIENCE_MS = 2000; // the web page stops waiting for a thread after two seconds

export interface CheckoutResult {
  orderHistoryServed: number;
  checkoutsFailed: number;
  threadsBusyAt10s: number;
  chargedButTimedOut: number;
  chargesSkipped: number; // holds the callee skipped because the budget was spent (the check is in `hold`)
}

// The caller stops waiting after `ms` of virtual time. The work it started carries on regardless.
export function withTimeout<T>(sim: Sim, promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    promise.then(
      (value) => { if (!settled) { settled = true; resolve(value); } },
      (error) => { if (!settled) { settled = true; reject(error); } },
    );
    sim.after(ms, () => {
      if (!settled) { settled = true; reject(new HttpError(504, "call timed out")); }
    });
  });
}

// The kernel's Pool has no patience of its own. Here a waiter can give up, and a slot that arrives
// later is handed straight back instead of being held by someone who has gone.
function acquireFor(sim: Sim, pool: Pool, ms: number): Promise<Release | null> {
  return new Promise((resolve) => {
    let settled = false;
    void pool.acquire().then((release) => {
      if (settled) release();
      else { settled = true; resolve(release); }
    });
    if (Number.isFinite(ms)) {
      sim.after(ms, () => { if (!settled) { settled = true; resolve(null); } });
    }
  });
}

// The handler runs after the link's latency. With a deadline it checks what is left before it
// spends any time on the charge: a late answer is skipped, not silently performed.
function hold(
  sim: Sim, link: Link, pay: PaymentCompany, req: PaymentRequest, deadlineAt: number | undefined, skipped: () => void,
): Promise<PaymentResult | "skipped"> {
  return call<PaymentResult | "skipped">(sim, link, () => {
    if (deadlineAt !== undefined && deadlineAt - sim.now() < VIDEO_NUMBERS.normalPaymentMs) { skipped(); return "skipped" as const; }
    return pay.authorize(req);
  });
}

export async function checkout(mode: CheckoutMode, seed: number): Promise<CheckoutResult> {
  const sim = new Sim(seed);
  const pay = new PaymentCompany(sim, { latencyMs: VIDEO_NUMBERS.normalPaymentMs });
  const slowLink: Link = { latencyMs: VIDEO_NUMBERS.slowPaymentMs };
  const threads = new Pool(sim, VIDEO_NUMBERS.threads);
  let busyAt10s = 0, historyServed = 0, failed = 0, skipped = 0;
  const timedOut = new Set<OrderId>();

  sim.at(10_000, () => { busyAt10s = threads.inUse(); });

  const checkouts = TRAFFIC.checkoutsPerSecond * TRAFFIC.seconds;
  for (let i = 0; i < checkouts; i += 1) {
    sim.at(i * (1000 / TRAFFIC.checkoutsPerSecond), () => {
      const order = orderId(`o-${String(i + 1).padStart(4, "0")}`);
      const req: PaymentRequest = {
        order, customer: customerId("c01"), amountCents: 9000,
        idempotencyKey: idempotencyKey(`${order}:authorize`),
      };
      void (async () => {
        // a checkout waits for a thread no longer than the payment step's whole budget
        const slot = await acquireFor(sim, threads, VIDEO_NUMBERS.paymentBudgetMs);
        if (!slot) { failed += 1; return; }
        try {
          const deadlineAt = mode === "deadline" ? sim.now() + VIDEO_NUMBERS.paymentBudgetMs : undefined;
          const answer = hold(sim, slowLink, pay, req, deadlineAt, () => { skipped += 1; });
          const guarded = mode === "no-timeout" ? answer : withTimeout(sim, answer, VIDEO_NUMBERS.timeoutMs);
          const result = await guarded;
          if (result === "skipped" || result.status === "declined") failed += 1;
        } catch {
          failed += 1;
          timedOut.add(order); // the company may still do the work after the caller has left
        } finally {
          slot();
        }
      })();
    });
  }

  // Order history never touches payment. It only needs a thread for 5 ms, and the web page gives
  // up after two seconds rather than letting the customer stare at a spinner.
  const views = TRAFFIC.historyViewsPerSecond * TRAFFIC.seconds;
  for (let i = 0; i < views; i += 1) {
    sim.at(i * (1000 / TRAFFIC.historyViewsPerSecond), () => {
      void (async () => {
        const slot = await acquireFor(sim, threads, PAGE_PATIENCE_MS);
        if (!slot) return;
        await sim.sleep(5);
        slot();
        historyServed += 1;
      })();
    });
  }

  await sim.run();

  // A timed-out hold can land later: the company keeps the idempotency key and charges once.
  let chargedButTimedOut = 0;
  for (const order of timedOut) if (pay.charges(order) > 0) chargedButTimedOut += 1;
  return { orderHistoryServed: historyServed, checkoutsFailed: failed, threadsBusyAt10s: busyAt10s, chargedButTimedOut, chargesSkipped: skipped };
}
