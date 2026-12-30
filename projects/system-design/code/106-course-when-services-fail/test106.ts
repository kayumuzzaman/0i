import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HttpError, customerId, idempotencyKey, orderId } from "./contract.ts";
import { VIDEO_NUMBERS } from "./shop.ts";
import { Sim } from "./sim.ts";
import { PaymentCompany } from "./world.ts";
import { TRAFFIC, checkout } from "./s17-timeouts.ts";
import { PAYMENT_POLICY, CallTimeout, callsPerClick, outage, shouldRetry, worstCaseMs, withRetry } from "./s18-retries.ts";
import { BreakerOpen, CircuitBreaker, DEFAULT_BREAKER_CONFIG, paymentDown } from "./s19-breaker.ts";
import { page } from "./s20-bulkheads.ts";
import { DEPENDENCY_CLASS, fallbackCounts, productPage, productPageWithoutFallbacks } from "./s21-fallbacks.ts";
import { ALERTS, SIGNALS, Telemetry, traceOrder } from "./s22-observability.ts";

async function play<T>(sim: Sim, fn: () => Promise<T>): Promise<T> {
  const result = fn();
  await sim.run();
  return result;
}

const fmt = (n: number) => n.toLocaleString("en-US");

// --- s17: timeouts
{
  const views = TRAFFIC.historyViewsPerSecond * TRAFFIC.seconds;
  const checkouts = TRAFFIC.checkoutsPerSecond * TRAFFIC.seconds;
  assert.equal(TRAFFIC.checkoutsPerSecond, 20);
  assert.equal(TRAFFIC.historyViewsPerSecond, 10);
  assert.equal(VIDEO_NUMBERS.normalPaymentMs, 300);
  assert.equal(VIDEO_NUMBERS.slowPaymentMs, 30000);

  const starved = await checkout("no-timeout", 17);
  assert.equal(starved.threadsBusyAt10s, VIDEO_NUMBERS.threads);
  assert.equal(starved.orderHistoryServed, 100); // order history fails, though it never calls payment
  assert.equal(starved.checkoutsFailed, 200);
  assert.equal(starved.chargedButTimedOut, 0);
  console.log(`s17 no timeout: ${starved.threadsBusyAt10s} of ${VIDEO_NUMBERS.threads} threads busy at 10 s; order history served ${starved.orderHistoryServed} of ${views}; checkouts failed ${starved.checkoutsFailed} of ${checkouts}; charged but timed out ${starved.chargedButTimedOut}`);

  const quick = await checkout("timeout", 17);
  assert.equal(quick.threadsBusyAt10s, 40);
  assert.equal(quick.orderHistoryServed, views);
  assert.equal(quick.checkoutsFailed, checkouts); // payment still takes 30 s, so every hold times out
  assert.equal(quick.chargedButTimedOut, 400); // a timed-out call may still have worked
  console.log(`s17 2 s timeout: ${quick.threadsBusyAt10s} of ${VIDEO_NUMBERS.threads} threads busy at 10 s; order history served ${quick.orderHistoryServed} of ${views}; checkouts failed ${quick.checkoutsFailed} of ${checkouts}; charged but timed out ${quick.chargedButTimedOut}`);

  const budget = await checkout("deadline", 17);
  assert.equal(budget.threadsBusyAt10s, 40);
  assert.equal(budget.orderHistoryServed, views);
  assert.equal(budget.chargedButTimedOut, 0);
  assert.equal(budget.chargesSkipped, 400); // the callee saw the budget was spent and did no work
  assert.equal(budget.chargesSkipped, checkouts);
  console.log(`s17 deadline: ${budget.threadsBusyAt10s} of ${VIDEO_NUMBERS.threads} threads busy at 10 s; order history served ${budget.orderHistoryServed} of ${views}; charged but timed out ${budget.chargedButTimedOut}; charges skipped by the callee ${budget.chargesSkipped}`);
}

// --- s18: retries, backoff and jitter
{
  const immediate = await outage("immediate", 18);
  const backoff = await outage("backoff", 18);
  const jitter = await outage("backoff-jitter", 18);
  assert.equal(immediate.peakCallsPerSec, 3_000_000);
  assert.equal(backoff.peakCallsPerSec, 1_000_000);
  assert.equal(jitter.peakCallsPerSec, 6000);
  console.log(`s18 peak retry rate: immediate ${fmt(immediate.peakCallsPerSec)} per second, backoff ${fmt(backoff.peakCallsPerSec)}, backoff with jitter ${fmt(jitter.peakCallsPerSec)}`);

  assert.equal(shouldRetry(new HttpError(503, "unavailable")), true);
  assert.equal(shouldRetry(new HttpError(429, "slow down", 500)), true);
  assert.equal(shouldRetry(new CallTimeout()), true);
  assert.equal(shouldRetry(new HttpError(400, "bad request")), false);
  assert.equal(shouldRetry({ status: "declined" }), false);
  console.log(`s18 retryable: 503 ${shouldRetry(new HttpError(503, "x"))}, 429 ${shouldRetry(new HttpError(429, "x", 1))}, timeout ${shouldRetry(new CallTimeout())}; not retryable: 400 ${shouldRetry(new HttpError(400, "x"))}, declined ${shouldRetry({ status: "declined" })}`);

  const everyLayer = callsPerClick(3, 3, "every-layer");
  const oneLayer = callsPerClick(3, 3, "one-layer");
  assert.equal(everyLayer, VIDEO_NUMBERS.callsPerClickAllLayersRetry);
  assert.equal(oneLayer, 3);
  console.log(`s18 one click, computed by callsPerClick: ${everyLayer} calls when every layer retries, ${oneLayer} when one layer owns retries`);

  assert.equal(worstCaseMs(), 9000);
  assert.ok(worstCaseMs() <= PAYMENT_POLICY.budgetMs);
  console.log(`s18 payment policy: ${PAYMENT_POLICY.attempts} attempts of ${fmt(PAYMENT_POLICY.timeoutMs)} ms plus up to ${PAYMENT_POLICY.backoffsMs.map(fmt).join(" + ")} ms of jittered waits; worst case ${fmt(worstCaseMs())} ms inside ${fmt(PAYMENT_POLICY.budgetMs)} ms`);

  const sim = new Sim(18);
  const pay = new PaymentCompany(sim);
  const req = {
    order: orderId("o-18"), customer: customerId("c01"), amountCents: 9000,
    idempotencyKey: idempotencyKey("o-18:authorize"),
  };
  pay.link = { latencyMs: 20, lostReply: 1 };
  const held = await play(sim, () => withRetry(sim, (attempt) => {
    if (attempt > 1) pay.link = { latencyMs: 20 };
    return pay.authorize(req);
  }));
  assert.equal(held.status, "authorized");
  assert.equal(pay.charges(orderId("o-18")), 1);
  console.log(`s18 retry after a lost reply with one idempotency key: charges ${pay.charges(orderId("o-18"))}`);

  const sim429 = new Sim(19);
  let firstAt = -1, secondAt = -1;
  const waited = await play(sim429, () => withRetry(sim429, (attempt) => {
    if (attempt === 1) { firstAt = sim429.now(); throw new HttpError(429, "slow down", 500); }
    secondAt = sim429.now();
    return Promise.resolve("served");
  }));
  assert.equal(waited, "served");
  assert.equal(secondAt - firstAt, 500);
  console.log(`s18 429 with Retry-After 500 ms: second attempt ${secondAt - firstAt} ms after the first`);
}

// --- s19: circuit breaker
{
  assert.deepEqual({ ...DEFAULT_BREAKER_CONFIG }, { failureRate: 0.5, window: 20, minCalls: 20, openMs: 30000, halfOpenProbes: 3 });

  const without = await paymentDown("no-breaker", 19);
  assert.equal(without.failed, without.checkouts);
  assert.equal(without.callsToPayment, without.checkouts * PAYMENT_POLICY.attempts);
  assert.equal(without.checkouts, 12_000);
  assert.equal(without.meanWaitMs, 7500);
  assert.equal(without.maxWaitMs, 8980); // the whole 9 s policy, then failure
  assert.ok(without.maxWaitMs <= worstCaseMs());
  assert.equal(without.peakCheckoutsWaiting, 161);
  console.log(`s19 payment down for 10 minutes, no breaker: ${fmt(without.failed)} of ${fmt(without.checkouts)} checkouts failed after ${fmt(without.meanWaitMs)} ms on average (longest ${fmt(without.maxWaitMs)} ms); ${fmt(without.callsToPayment)} calls to payment; ${without.peakCheckoutsWaiting} checkouts waiting at once`);

  const withBreaker = await paymentDown("breaker", 19);
  assert.equal(withBreaker.failed, withBreaker.checkouts); // still failures: a fallback has to answer them
  assert.equal(without.callsToPayment, 36_000);
  assert.equal(withBreaker.callsToPayment, 124);
  assert.equal(withBreaker.meanWaitMs, 26);
  assert.equal(withBreaker.peakCheckoutsWaiting, 60);
  console.log(`s19 same outage with a breaker: ${fmt(withBreaker.failed)} of ${fmt(withBreaker.checkouts)} checkouts failed after ${fmt(withBreaker.meanWaitMs)} ms on average; ${fmt(withBreaker.callsToPayment)} calls to payment; ${withBreaker.peakCheckoutsWaiting} checkouts waiting at once`);

  // The 124 calls split into those that opened the breaker and the half-open trials after it.
  assert.equal(withBreaker.callsBeforeFirstOpen, 70);
  assert.equal(withBreaker.trialCalls, 54);
  assert.equal(withBreaker.halfOpenCycles, 18);
  assert.equal(withBreaker.callsBeforeFirstOpen + withBreaker.trialCalls, withBreaker.callsToPayment);
  assert.equal(withBreaker.trialCalls, withBreaker.halfOpenCycles * DEFAULT_BREAKER_CONFIG.halfOpenProbes);
  assert.equal(without.trialCalls, 0);
  console.log(`s19 the ${withBreaker.callsToPayment} calls: ${withBreaker.callsBeforeFirstOpen} calls before the breaker opened, ${withBreaker.trialCalls} trial calls in ${withBreaker.halfOpenCycles} half-open cycles of ${DEFAULT_BREAKER_CONFIG.halfOpenProbes}`);

  const half = new CircuitBreaker();
  const halfSim = new Sim(20);
  for (let i = 0; i < 10; i += 1) half.observe(halfSim, true);
  for (let i = 0; i < 10; i += 1) half.observe(halfSim, false);
  assert.equal(half.state(halfSim), "closed"); // exactly half is not more than half
  console.log(`s19 10 of 20 failures: breaker ${half.state(halfSim)}, since the rule is more than half`);

  const sim = new Sim(20);
  const breaker = new CircuitBreaker();
  for (let i = 0; i < 9; i += 1) breaker.observe(sim, true);
  for (let i = 0; i < 11; i += 1) breaker.observe(sim, false);
  assert.equal(breaker.state(sim), "open");
  assert.equal(breaker.lastFailures, 11);
  const at = sim.now();
  await assert.rejects(breaker.call(sim, async () => "skipped"), BreakerOpen);
  assert.equal(sim.now() - at, 0);
  assert.equal(shouldRetry(new BreakerOpen()), false);
  console.log(`s19 ${breaker.lastFailures} of 20 failures: breaker open, next call fails in ${sim.now() - at} ms, and retries stop`);

  await play(sim, () => sim.sleep(VIDEO_NUMBERS.breakerOpenMs));
  assert.equal(breaker.state(sim), "half-open");
  console.log(`s19 after ${fmt(VIDEO_NUMBERS.breakerOpenMs)} ms: breaker ${breaker.state(sim)}`);

  await assert.rejects(breaker.call(sim, async () => { throw new HttpError(503, "still down"); }), HttpError);
  assert.equal(breaker.state(sim), "open");
  console.log(`s19 one failed trial: breaker ${breaker.state(sim)} again`);

  await play(sim, () => sim.sleep(VIDEO_NUMBERS.breakerOpenMs));
  assert.equal(breaker.state(sim), "half-open");
  await breaker.call(sim, async () => "ok");
  assert.equal(breaker.state(sim), "closed");
  console.log(`s19 one successful trial: breaker ${breaker.state(sim)}`);

  const few = new CircuitBreaker();
  few.observe(sim, false);
  few.observe(sim, false);
  few.observe(sim, true);
  assert.equal(few.state(sim), "closed");
  console.log(`s19 2 failures in 3 calls, fewer than ${VIDEO_NUMBERS.breakerWindow} calls: breaker ${few.state(sim)}`);

  // A server error is a failure for the breaker even when the retry rule would not repeat it.
  const serverError = new CircuitBreaker();
  let serverErrors = 0;
  for (let i = 0; i < VIDEO_NUMBERS.breakerWindow; i += 1) {
    const error = new HttpError(500, "server error");
    assert.equal(shouldRetry(error), false);
    await assert.rejects(serverError.call(sim, async () => { throw error; }), HttpError);
    serverErrors += 1;
  }
  assert.equal(serverErrors, 20);
  assert.equal(serverError.state(sim), "open");
  console.log(`s19 ${serverErrors} server errors the retry rule skips, a 500: breaker ${serverError.state(sim)}`);

  // Client errors the retry rule does not retry are not failures for the breaker either.
  const skipped = new CircuitBreaker();
  for (let i = 0; i < VIDEO_NUMBERS.breakerWindow; i += 1) {
    const error = new HttpError(i % 2 === 0 ? 400 : 404, "client error");
    assert.equal(shouldRetry(error), false);
    await assert.rejects(skipped.call(sim, async () => { throw error; }), HttpError);
  }
  assert.equal(skipped.state(sim), "closed");
  console.log(`s19 ${VIDEO_NUMBERS.breakerWindow} errors the retry rule skips, a 400 or a 404: breaker ${skipped.state(sim)}`);

  const declines = new CircuitBreaker();
  for (let i = 0; i < VIDEO_NUMBERS.breakerWindow; i += 1) {
    await declines.call(sim, async () => ({ status: "declined", reason: "card declined" }));
  }
  assert.equal(declines.state(sim), "closed");
  console.log(`s19 ${VIDEO_NUMBERS.breakerWindow} declined cards: breaker ${declines.state(sim)}`);

  // A trial result that arrives after the breaker has left half-open must be ignored.
  const stale = new CircuitBreaker();
  const staleSim = new Sim(20);
  for (let i = 0; i < 9; i += 1) stale.observe(staleSim, true);
  for (let i = 0; i < 11; i += 1) stale.observe(staleSim, false);
  assert.equal(stale.state(staleSim), "open");
  await play(staleSim, () => staleSim.sleep(VIDEO_NUMBERS.breakerOpenMs));
  assert.equal(stale.state(staleSim), "half-open");
  const good = stale.call(staleSim, async () => { await staleSim.sleep(10); return "ok"; });
  const late = assert.rejects(stale.call(staleSim, async () => { await staleSim.sleep(20); throw new HttpError(503, "late failure"); }), HttpError);
  await staleSim.run();
  await late;
  assert.equal(await good, "ok");
  assert.equal(stale.state(staleSim), "closed");
  console.log(`s19 a late failed trial after a good one: breaker ${stale.state(staleSim)}`);

  // So must a failure from a call that started while the breaker was closed and ends after it opened.
  const slow = new CircuitBreaker();
  const slowSim = new Sim(22);
  for (let i = 0; i < 9; i += 1) slow.observe(slowSim, true);
  const straggler = assert.rejects(slow.call(slowSim, async () => { await slowSim.sleep(2_000); throw new HttpError(503, "late failure"); }), HttpError);
  for (let i = 0; i < 11; i += 1) slow.observe(slowSim, false);
  assert.equal(slow.state(slowSim), "open");
  await slowSim.run();
  await straggler;
  await play(slowSim, () => slowSim.sleep(VIDEO_NUMBERS.breakerOpenMs - 2_000));
  assert.equal(slow.state(slowSim), "half-open");

  const cool = new CircuitBreaker();
  const coolSim = new Sim(21);
  for (let i = 0; i < 9; i += 1) cool.observe(coolSim, true);
  for (let i = 0; i < 11; i += 1) cool.observe(coolSim, false);
  assert.equal(cool.state(coolSim), "open");
  await play(coolSim, () => coolSim.sleep(VIDEO_NUMBERS.breakerOpenMs));
  assert.equal(cool.state(coolSim), "half-open");
  const early = assert.rejects(cool.call(coolSim, async () => { await coolSim.sleep(5); throw new HttpError(503, "early failure"); }), HttpError);
  const later = assert.rejects(cool.call(coolSim, async () => { await coolSim.sleep(10); throw new HttpError(503, "late failure"); }), HttpError);
  await coolSim.run();
  await early;
  await later;
  assert.equal(cool.state(coolSim), "open");
  await play(coolSim, () => coolSim.sleep(VIDEO_NUMBERS.breakerOpenMs - 5));
  assert.equal(cool.state(coolSim), "half-open");
  console.log(`s19 a late failed trial leaves the cool-down at ${fmt(VIDEO_NUMBERS.breakerOpenMs)} ms: breaker ${cool.state(coolSim)}`);
}

// --- s20: bulkheads
{
  assert.equal(VIDEO_NUMBERS.peakCheckoutsPerSecond, 100);
  assert.equal(VIDEO_NUMBERS.slowRecommendationsMs, 1800);
  const share = (VIDEO_NUMBERS.threads - VIDEO_NUMBERS.recommendationsPool) / 2;
  const s20Source = readFileSync(new URL("./s20-bulkheads.ts", import.meta.url), "utf8");
  const maxWait = /const MAX_WAIT_MS = (\d+);/.exec(s20Source)?.[1];
  assert.equal(VIDEO_NUMBERS.recommendationsPool, 20);
  assert.equal(share, 90);
  assert.equal(maxWait, "50");
  console.log(`s20 bulkhead shares: ${VIDEO_NUMBERS.recommendationsPool} for recommendations, ${share} each for stock and payment, ${maxWait} ms wait`);
  const shared = await page("shared-pool", 20);
  assert.equal(shared.recsSlotsPeak, 181); // about 180 of 200
  assert.ok(shared.recsSlotsPeak <= VIDEO_NUMBERS.threads);
  assert.equal(shared.paymentWaitsP99Ms, 960); // payment queues behind suggestions
  assert.equal(shared.recsRejected, 0);
  assert.equal(shared.breakerState, "closed"); // slow successes are not failures
  assert.equal(shared.waitingAt5s, 74);
  assert.equal(shared.waitingAt10s, 174);
  console.log(`s20 shared pool queue: ${shared.waitingAt5s} callers waiting for a thread at 5 s, ${shared.waitingAt10s} at 10 s`);
  console.log(`s20 shared pool: recommendations held up to ${shared.recsSlotsPeak} of ${VIDEO_NUMBERS.threads} slots; payment p99 ${fmt(shared.paymentWaitsP99Ms)} ms; recommendations rejected ${shared.recsRejected}; breaker ${shared.breakerState}; checkouts completed ${fmt(shared.checkoutsCompleted)}`);

  const divided = await page("bulkheads", 20);
  assert.equal(divided.recsRejected, 880);
  assert.equal(divided.recsSlotsPeak, VIDEO_NUMBERS.recommendationsPool);
  assert.equal(divided.paymentWaitsP99Ms, VIDEO_NUMBERS.normalPaymentMs); // its own latency, no queue
  assert.equal(divided.breakerState, "closed");
  assert.equal(divided.checkoutsCompleted, shared.checkoutsCompleted); // a rejected suggestion does not stop the order
  assert.equal(divided.checkoutsCompleted, 1000);
  console.log(`s20 bulkheads: recommendations held up to ${divided.recsSlotsPeak} of ${VIDEO_NUMBERS.threads} slots; payment p99 ${fmt(divided.paymentWaitsP99Ms)} ms; recommendations rejected ${divided.recsRejected}; breaker ${divided.breakerState}; checkouts completed ${fmt(divided.checkoutsCompleted)}`);
}

// --- s21: fallbacks
{
  const naive = await productPageWithoutFallbacks("recommendations");
  assert.equal(naive.status, 503);
  console.log(`s21 no fallbacks, recommendations down: the whole page fails with ${naive.status}`);

  assert.deepEqual(DEPENDENCY_CLASS, { payment: "essential", recommendations: "optional", stock: "replaceable" });
  const good = await productPage({ seed: 21, down: "none" });
  assert.equal(good.status, "served");
  assert.equal(good.stale, false);
  assert.equal(good.orderStatus, "confirmed");
  assert.equal(good.recommendations.length, 3);
  assert.equal(good.stockPairs, 7);
  assert.equal(good.stockText, "7 pairs left in size 42");
  assert.deepEqual(good.fallbackCounts, { payment: 0, recommendations: 0, stock: 0 });
  console.log(`s21 classes: payment ${DEPENDENCY_CLASS.payment}, recommendations ${DEPENDENCY_CLASS.recommendations}, stock ${DEPENDENCY_CLASS.stock}; healthy: "${good.stockText}", ${good.recommendations.length} picks, order ${good.orderStatus}`);

  const noRecs = await productPage({ seed: 21, down: "recommendations" });
  assert.equal(noRecs.status, "served");
  assert.deepEqual(noRecs.recommendations, []);
  assert.equal(fallbackCounts.recommendations, 1);
  console.log(`s21 recommendations down: page ${noRecs.status} with ${noRecs.recommendations.length} picks, fallback count ${fallbackCounts.recommendations}`);

  const noStock = await productPage({ seed: 21, down: "stock" });
  assert.equal(noStock.status, "served");
  assert.equal(noStock.stale, true);
  assert.equal(noStock.stockPairs, good.stockPairs); // the last good value
  assert.equal(noStock.stockText, "usually ships in 2 days");
  assert.equal(noStock.staleForMs, 60_000);
  assert.equal(fallbackCounts.stock, 1);
  console.log(`s21 stock down: page ${noStock.status} with "${noStock.stockText}" from a copy ${fmt(noStock.staleForMs / 1000)} s old, stale ${noStock.stale}, fallback count ${fallbackCounts.stock}`);

  const noPay = await productPage({ seed: 21, down: "payment" });
  assert.equal(noPay.status, "served");
  assert.equal(noPay.orderStatus, "rejected");
  assert.notEqual(noPay.orderStatus, "confirmed");
  assert.equal(fallbackCounts.payment, 1);
  assert.match(noPay.message ?? "", /cart is saved/);
  console.log(`s21 payment down: order ${noPay.orderStatus}, never confirmed; fallback count ${fallbackCounts.payment}`);
}

// --- s22: observability
{
  const expected = [
    "gateway_429_total", "outbox_oldest_unsent_age_ms", "queue_depth", "queue_oldest_message_age_ms",
    "dlq_depth", "duplicates_rejected_total", "timeouts_total", "first_attempts_total",
    "retries_total", "breaker_state", "bulkhead_rejections_total", "fallbacks_total",
  ];
  assert.deepEqual([...SIGNALS], expected);
  assert.equal(SIGNALS.length, 12);
  assert.deepEqual(ALERTS, [
    { signal: "outbox_oldest_unsent_age_ms", because: "work is lost" },
    { signal: "dlq_depth", because: "work is lost" },
    { signal: "breaker_state", only: { dependency: "payment" }, because: "customers feel it" },
  ]);
  assert.equal(ALERTS.length, 3);
  const paged = ALERTS.map((a) => a.signal);
  assert.ok(paged.every((a) => (SIGNALS as readonly string[]).includes(a)));
  assert.ok(paged.length < SIGNALS.length);
  const telemetry = new Telemetry(new Sim(1));
  assert.equal(typeof telemetry.count, "function");
  assert.equal(typeof telemetry.log, "function");
  assert.equal(typeof telemetry.span, "function");
  const describe = (a: (typeof ALERTS)[number]) => a.only ? `${a.signal} (${Object.values(a.only).join(", ")} only)` : a.signal;
  console.log(`s22 ${SIGNALS.length} signals; ${ALERTS.length} page someone: ${ALERTS.map(describe).join(", ")}`);

  const broken = await traceOrder({ seed: 22, propagate: false });
  const brokenIds = new Set(broken.correlationIds).size;
  assert.equal(broken.logCount, 4);
  assert.equal(brokenIds, 4);
  console.log(`s22 no propagation: ${broken.logCount} log lines carry ${brokenIds} correlation ids`);

  const traced = await traceOrder({ seed: 22, propagate: true });
  const ids = new Set(traced.correlationIds).size;
  assert.equal(traced.logCount, 4);
  assert.equal(ids, 1);
  assert.deepEqual(traced.components, ["gateway", "orders", "relay", "worker"]);
  assert.ok(traced.telemetry.spans.every((span) => span.correlationId === traced.correlationIds[0]));
  console.log(`s22 with propagation: ${traced.logCount} log lines, ${ids} correlation id, spans from ${traced.components.length} components (${traced.components.join(", ")})`);
}

console.log("ok");
