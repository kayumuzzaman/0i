// Chapter 108: one order through every pattern, and the check that keeps the course's copies equal.
// Every number the chapter quotes is printed here, on a line that starts with "s28 " or "kernel ".
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { COPIED_FROM, READ_MODEL_TABLES, TAP_AT_MS, deliveryCounter, deliveryOf, holdOf, keyNote, placedOrderOf, readOrderHeaders, rebuild, runOneOrder } from "./s28-one-order.ts";
import type { Walkthrough } from "./s28-one-order.ts";

const here = dirname(fileURLToPath(import.meta.url));
const codeDir = join(here, "..");

// --- kernel drift. The five kernel files are copied, not imported, so a copy can drift while one
// chapter is being written. This is a file read, not an import: it names the folder that differs.
const KERNEL = ["random.ts", "sim.ts", "contract.ts", "world.ts", "shop.ts"];
assert.equal(KERNEL.length, 5, "the kernel is five files");
const folders = readdirSync(codeDir).filter((d) => /^10[3-8]-course-/.test(d)).sort();
assert.deepEqual(folders.map((f) => f.slice(0, 3)), ["103", "104", "105", "106", "107", "108"],
  "the course folders 103 to 108 are all present");
for (const file of KERNEL) {
  const reference = readFileSync(join(codeDir, folders[0]!, file), "utf8");
  for (const folder of folders.slice(1)) {
    const copy = readFileSync(join(codeDir, folder, file), "utf8");
    assert.ok(copy === reference, `kernel drift: ${folder}/${file} differs from ${folders[0]}/${file}`);
  }
}
console.log(`kernel ${KERNEL.length} files identical in ${folders.length} folders`);

// order-core.ts is not a kernel file: chapter 106 never needs the order rules and has no copy. Every
// folder that does have one must hold the same bytes, not only 108 against 103.
const CORE = "order-core.ts";
const withCore = folders.filter((f) => existsSync(join(codeDir, f, CORE)));
const withoutCore = folders.filter((f) => !withCore.includes(f));
assert.deepEqual(withCore.map((f) => f.slice(0, 3)), ["103", "104", "105", "107", "108"], "the folders that hold the order rules");
const coreReference = readFileSync(join(codeDir, withCore[0]!, CORE), "utf8");
for (const folder of withCore.slice(1)) {
  const copy = readFileSync(join(codeDir, folder, CORE), "utf8");
  assert.ok(copy === coreReference, `drift: ${folder}/${CORE} differs from ${withCore[0]}/${CORE}`);
}
console.log(`kernel ${CORE} identical in ${withCore.length} folders (${withoutCore.map((f) => f.slice(0, 3)).join(", ")} has none)`);

// --- the files 108 copies are the chapters' own files, unchanged
for (const [file, folder] of Object.entries(COPIED_FROM)) {
  const source = readFileSync(join(codeDir, folder, file), "utf8");
  const copy = readFileSync(join(here, file), "utf8");
  assert.ok(copy === source, `${file} differs from ${folder}/${file}: copy it again`);
}
assert.equal(Object.keys(COPIED_FROM).length, 18, "17 step files and order-core.ts");
const fromChapters = new Set(Object.values(COPIED_FROM).map((f) => f.slice(0, 3)));
assert.deepEqual([...fromChapters].sort(), ["103", "104", "105", "106", "107"], "the copies come from chapters 103 to 107");
console.log(`s28 copies ${Object.keys(COPIED_FROM).length} files unchanged from chapters ${[...fromChapters].sort().join(", ")}`);

// When a component first wrote a step for a pattern: the timeline the chapter's figure draws.
const firstAt = (w: Walkthrough, component: string, pattern: string): number => {
  const step = w.steps.find((s) => s.component === component && s.pattern === pattern);
  assert.ok(step !== undefined, `no ${pattern} step from ${component}`);
  return step.at;
};

// --- the capture step reads the card hold that PaymentAuthorized recorded. If ShipmentBooked were
// processed first, the row would not exist yet: the error must say so, not fail on a missing field.
const emptyPayments = new DatabaseSync(":memory:");
emptyPayments.exec("CREATE TABLE holds (order_id TEXT PRIMARY KEY, payment_id TEXT NOT NULL, amount_cents INTEGER NOT NULL)");
assert.throws(() => holdOf(emptyPayments, "o-0001"), /no card hold is recorded for o-0001: ShipmentBooked arrived before PaymentAuthorized/);
emptyPayments.prepare("INSERT INTO holds VALUES ('o-0001', 'pay-1', 9000)").run();
assert.deepEqual({ ...holdOf(emptyPayments, "o-0001") }, { payment_id: "pay-1", amount_cents: 9000 });

// --- two more records a handler reads without checking: name the gap instead of a TypeError or a
// fallback that would email Ana about another customer's order.
const emptyShipping = new DatabaseSync(":memory:");
emptyShipping.exec("CREATE TABLE deliveries (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, canceled INTEGER NOT NULL)");
assert.throws(() => deliveryOf(emptyShipping, "o-9999"), {
  name: "MissingRecord",
  message: /no delivery is recorded for o-9999: PaymentFailed arrived before ShipmentBooked was processed/,
});
assert.throws(() => placedOrderOf(new Map(), "o-9999"), {
  name: "MissingRecord",
  message: /no OrderPlaced was recorded for o-9999/,
});

// --- the relay's two OrderPlaced copies share an event id but are two queued messages. Each one
// needs its own budget of deliveries; otherwise the second copy starts at attempt 2.
const countDelivery = deliveryCounter();
const copy1 = { id: "e-0001", type: "OrderPlaced" };
const copy2 = { id: "e-0001", type: "OrderPlaced" };
assert.deepEqual([countDelivery(copy1), countDelivery(copy2)], [1, 1], "one budget per queued message");

// --- takeOrder reads three headers. A request without one of them gets a 400 that names it; it is
// never bound as undefined.
const orderHeaders: Record<string, string> = { "x-correlation-id": "cid-1", "idempotency-key": "k-1", "x-order": JSON.stringify({ customer: "c01", items: [] }) };
assert.deepEqual(readOrderHeaders(orderHeaders), { id: "cid-1", key: "k-1", body: { customer: "c01", items: [] } });
for (const missing of ["x-correlation-id", "idempotency-key", "x-order"]) {
  const rest = { ...orderHeaders };
  delete rest[missing];
  assert.deepEqual(readOrderHeaders(rest), { error: `the ${missing} header is missing` });
}
assert.deepEqual(readOrderHeaders({ ...orderHeaders, "x-order": "{" }), { error: "the x-order header is not valid JSON" });
// Valid JSON that is not an order would reach OrderCore and throw a TypeError there. It stops at the door.
for (const wrong of ["{}", "null", "5", "[]", '"c01"', '{"customer":"c01"}', '{"items":[]}', '{"customer":1,"items":[]}', '{"customer":"c01","items":"x"}']) {
  assert.deepEqual(readOrderHeaders({ ...orderHeaders, "x-order": wrong }),
    { error: "the x-order header is not an order: it needs a customer and a list of items" }, `x-order ${wrong}`);
}
console.log("s28 headers: a missing idempotency-key, x-correlation-id or x-order header, or an x-order that is not JSON or not an order, gives an error that names it");
assert.equal(keyNote("k-ana-1", "done"), "The retry carries key k-ana-1, already done: the shop returns the saved answer and makes no second order.");
assert.equal(keyNote("k-ana-1", "in-progress"), "The retry carries key k-ana-1, still in progress: the shop answers still-processing and makes no second order.");

// --- the order that goes well
const seed = 108;
console.log(`s28 seed: ${seed}`);
const ok = await runOneOrder("ok", seed);
assert.equal(ok.final.status, "confirmed");
assert.equal(ok.final.payment, "captured");
assert.equal(ok.final.order, ok.order, "My orders reads the order from the read model");
// A single order or a single charge does not on its own prove a retry happened: both would also be
// one if the retry never reached the shop. Pin the two retry steps as well as their results.
assert.equal(ok.facts.orders, 1, "the phone's retry with the same key makes no second order");
assert.ok(ok.steps.some((s) => s.component === "orders" && s.pattern === "idempotency key" && s.detail.startsWith("The retry carries key")),
  "the phone's retry reaches the key check");
assert.equal(ok.facts.charges, 1, "the payment retry with the same key holds the card once");
assert.ok(ok.steps.some((s) => s.component === "orders" && s.pattern === "retry with backoff and jitter" && s.detail.includes("k-ana-1:authorize")),
  "the card-hold retry sends the same key");
assert.equal(ok.facts.captures, 1);
assert.equal(ok.facts.deliveries, 1);
assert.equal(ok.logs.length, 23);
assert.equal(new Set(ok.logs.map((l) => l.component)).size, 8, "the log lines come from eight components");
assert.equal(new Set(ok.logs.map((l) => l.correlationId)).size, 1, "one correlation id on every log line");
const patterns = new Set(ok.steps.map((s) => s.pattern));
assert.equal(ok.steps.length, 35);
assert.equal(patterns.size, 27);
const components = new Set(ok.steps.map((s) => s.component));
assert.equal(components.size, 13);
assert.equal(ok.doneAtMs, 5050);
assert.ok(ok.steps.every((s, i) => i === 0 || ok.steps[i - 1]!.at <= s.at), "steps are in time order");
assert.equal(ok.signals.gateway_429_total, 5, "the scraper meets the token bucket");
assert.equal(ok.facts.scraperRequests, 25);
assert.equal(ok.signals.dlq_depth, 1, "the broken message waits in the dead-letter queue");
assert.equal(ok.signals.retries_total, 1, "the lost payment reply is retried once");
assert.equal(ok.signals.timeouts_total, 2, "the card hold times out once and the phone once");
assert.equal(ok.signals.fallbacks_total, 1, "the confirmation page drops recommendations");
assert.equal(ok.signals.breaker_state, 0, "the payment breaker stays closed");
assert.equal(ok.facts.breakerOutcomes, 3, "the breaker sees each hold attempt and the capture, not one outcome per checkout");
// The total counts the phone's retry as well as the relay's duplicate at email and at inventory.
// Asserting only that it is positive would still pass if the phone's retry were never deduped.
assert.equal(ok.signals.duplicates_rejected_total, 3, "the phone, email and inventory each turn away a duplicate");
assert.equal(ok.facts.productPageReads, 1, "twenty shoppers at once cost one database read");
assert.equal(ok.facts.productPageViews, 20);
assert.equal(ok.facts.productTtlSeconds, 3651, "an hour plus a random 51 s");
assert.equal(ok.emails.at(-1)?.template, "order-confirmed");
console.log(`s28 ok: order ${ok.order} ${ok.final.status}, payment ${ok.final.payment}, ${ok.facts.orders} order and ${ok.facts.charges} card hold after ${ok.signals.timeouts_total} timeouts, each retried with the same key`);
console.log(`s28 ok: ${ok.steps.length} steps, ${patterns.size} patterns, ${components.size} components, done at ${ok.doneAtMs} ms`);
console.log(`s28 ok: ${ok.logs.length} log lines from ${new Set(ok.logs.map((l) => l.component)).size} components, ${new Set(ok.logs.map((l) => l.correlationId)).size} correlation id`);
console.log(`s28 ok: product page for ${ok.facts.productPageViews} shoppers, ${ok.facts.productPageReads} database read, cached for ${ok.facts.productTtlSeconds} s`);
assert.equal(ok.facts.dlqAttempts, 1, "the broken message is dead-lettered after one delivery");
assert.equal(ok.facts.brokerHandlerErrors, 0, "no subscriber error is swallowed by the broker");
assert.equal(ok.facts.workerErrors, 0, "no queue worker leaves a message to come back");
const dead = ok.steps.find((s) => s.pattern === "dead-letter queue");
assert.ok(dead?.detail.includes("an error no retry can fix"), "the dead-lettered message is the one with a permanent error");
assert.ok(dead?.detail.includes("NonRetryableError (no product p99)"), "the worker looked p99 up in the catalog and found no such product");
console.log(`s28 ok: scraper ${ok.signals.gateway_429_total} of ${ok.facts.scraperRequests} requests refused with 429; broken message in the DLQ after ${ok.facts.dlqAttempts} delivery`);
// One pair is held although OrderPlaced reached inventory twice: the second copy is turned away.
assert.equal(ok.facts.stockBefore, 7);
assert.equal(ok.facts.stockAfter, 6, "the duplicate OrderPlaced reserves one pair");
console.log(`s28 ok: stock of the Trail runner in size 42 from ${ok.facts.stockBefore} to ${ok.facts.stockAfter}; emails ${ok.emails.map((e) => e.template).join(", ")}`);

// The relay's second publish of OrderPlaced reaches email a few milliseconds after the first one. At
// the default 100 ms the first send is long finished by then. Polling ten times as fast puts the
// second copy at email while the first send is still on its way, and only a claim made before the send
// can turn it away. Asserting this at both speeds shows that the unique row decides, not the timing.
const fast = await runOneOrder("ok", seed, { relayEveryMs: 10 });
assert.deepEqual(fast.emails.map((e) => e.template), ["order-received", "order-confirmed"], "one order-received email at any relay speed");
assert.equal(fast.facts.stockAfter, 6, "one pair is held at any relay speed");
assert.deepEqual(fast.steps.filter((s) => s.pattern === "idempotent consumer").map((s) => s.component).sort(), ["email", "inventory"]);
assert.equal(fast.signals.duplicates_rejected_total, 3, "the phone, email and inventory each turn away a duplicate at any relay speed");
console.log(`s28 ok at a 10 ms relay: emails ${fast.emails.map((e) => e.template).join(", ")}; second OrderPlaced turned away by email and inventory; ${fast.signals.duplicates_rejected_total} duplicates rejected in all`);

const t = (component: string, pattern: string) => firstAt(ok, component, pattern);
// The timeout step is written when withRetry begins its wait after attempt 1 (see holdCard), so
// its time comes from the retry machinery and is not the constant 2000 added to a start time.
const timeoutStep = ok.steps.find((s) => s.pattern === "timeout" && s.component === "orders");
assert.ok(timeoutStep?.detail.startsWith("No answer to the card hold after 2000 ms"), "the hold waited the policy's 2000 ms");
assert.equal(t("orders", "timeout"), t("orders", "synchronous call") + 2000, "the card hold times out 2000 ms after it starts");
const timeline = [
  TAP_AT_MS, t("gateway", "API gateway"), t("orders", "synchronous call"), t("orders", "timeout"), t("orders", "retry with backoff and jitter"),
  t("orders", "transactional outbox"), t("relay", "transactional outbox"), t("inventory", "saga"), t("shipping", "saga"), t("payment", "saga"),
  ok.doneAtMs, t("phone", "timeout"),
];
assert.deepEqual(timeline, [1000, 1150, 1180, 3180, 4010, 4310, 4400, 4450, 4570, 4951, 5050, 6000]);
console.log(`s28 ok timeline: tap ${timeline[0]} ms, gateway ${timeline[1]}, price and stock ${timeline[2]}, card hold timeout ${timeline[3]}, retry ${timeline[4]}, saved ${timeline[5]}, published ${timeline[6]}, reserved ${timeline[7]}, booked ${timeline[8]}, captured ${timeline[9]}, confirmed ${timeline[10]}, phone retry ${timeline[11]}`);
// Where Ana's wait went, from the same times: the lost reply, and everything else.
const [tap, gateway, priceAndStock, timeout, retry, saved, , , , , confirmed] = timeline as [number, number, number, number, number, number, number, number, number, number, number, number];
const randomWaitMs = retry - timeout;
const secondHoldMs = saved - retry;
const lostReplyMs = (timeout - priceAndStock) + randomWaitMs;
const restMs = (gateway - tap) + (priceAndStock - gateway) + secondHoldMs + (confirmed - saved);
assert.ok(ok.steps.some((s) => s.pattern === "retry with backoff and jitter" && s.detail.includes(`random wait of ${randomWaitMs} ms`)), "the retry's own note names the wait");
assert.deepEqual([gateway - tap, priceAndStock - gateway, timeout - priceAndStock, randomWaitMs, secondHoldMs, confirmed - saved], [150, 30, 2000, 830, 300, 740]);
assert.deepEqual([confirmed - tap, lostReplyMs, restMs], [4050, 2830, 1220]);
console.log(`s28 ok durations: tap to gateway ${gateway - tap} ms, price and stock ${priceAndStock - gateway}, hold timeout ${timeout - priceAndStock}, random wait ${randomWaitMs}, second hold ${secondHoldMs}, saved to confirmed ${confirmed - saved}; tap to confirmed ${confirmed - tap}, of which ${lostReplyMs} the lost reply and ${restMs} everything else`);
const firstSeen = new Map<string, number>();
for (const s of ok.steps) if (!firstSeen.has(s.pattern)) firstSeen.set(s.pattern, s.at);
const patternsInOrder = [...firstSeen].map(([pattern, at]) => `${pattern} ${at}`).join(", ");
assert.equal(patternsInOrder, "hexagonal architecture 0, ports and adapters 0, modular monolith 0, microservices 0, cache-aside 5, request coalescing 5, TTL jitter 5, rate limiting (token bucket) 500, API gateway 1150, correlation ID 1150, idempotency key 1150, synchronous call 1180, bulkhead 1180, dead-letter queue 1500, timeout 3180, retry with backoff and jitter 4010, circuit breaker 4310, transactional outbox 4310, graceful degradation 4330, queue-based load leveling 4405, publish/subscribe 4405, competing consumers 4450, choreography 4450, saga 4450, idempotent consumer 4505, CQRS read model 15000, observability 15000");
console.log(`s28 ok patterns in order: ${patternsInOrder}`);
const turnedAway = ok.steps.filter((s) => s.pattern === "idempotent consumer").map((s) => s.component);
assert.deepEqual(turnedAway.sort(), ["email", "inventory"], "the relay's second OrderPlaced is turned away by each consumer that got it");
console.log(`s28 ok: the second OrderPlaced turned away by ${turnedAway.join(" and ")}`);
console.log(`s28 signals: ${Object.entries(ok.signals).map(([k, v]) => `${k} ${v}`).join(", ")}`);

// --- both checkouts read the last unit before either inventory reservation commits
const race = await runOneOrder("ok", seed, { raceForLastUnit: true });
assert.equal(race.facts.stockBefore, 1);
assert.equal(race.facts.stockAfter, 0, "only one checkout reserves the last unit");
assert.ok(race.competingCheckout !== undefined, "the second checkout reaches the order read model");
assert.deepEqual([race.final.status, race.competingCheckout.final.status].sort(), ["canceled", "confirmed"],
  "the reservation loser is canceled instead of remaining pending");
const canceledRaceOrder = race.final.status === "canceled" ? race.final : race.competingCheckout.final;
const confirmedRaceOrder = race.final.status === "confirmed" ? race.final : race.competingCheckout.final;
assert.equal(canceledRaceOrder.payment, "none", "the voided authorization is no longer shown as active");
assert.equal(confirmedRaceOrder.payment, "captured", "the confirmed checkout's payment is captured");
assert.ok(race.projectionEvents.some((e) => e.type === "PaymentVoided" && e.order === canceledRaceOrder.order));
assert.ok(race.projectionEvents.some((e) => e.type === "PaymentCaptured" && e.order === confirmedRaceOrder.order));
const rebuiltRaceProjection = replayProjection();
assert.equal(rebuild(rebuiltRaceProjection, race.projectionEvents), 2, "rebuild restores both race orders");
const rebuiltRacePayments = rebuiltRaceProjection.prepare("SELECT order_id, payment FROM order_summary").all() as
  { order_id: string; payment: string }[];
const rebuiltCanceledRaceOrder = rebuiltRacePayments.find((row) => row.order_id === canceledRaceOrder.order);
const rebuiltConfirmedRaceOrder = rebuiltRacePayments.find((row) => row.order_id === confirmedRaceOrder.order);
assert.equal(rebuiltCanceledRaceOrder?.payment, "none", "rebuild clears the canceled race order's authorization");
assert.equal(rebuiltConfirmedRaceOrder?.payment, "captured", "rebuild keeps the winning order's payment captured");
assert.ok(race.emails.some((e) => e.order === canceledRaceOrder.order && e.template === "order-canceled"),
  "the canceled checkout sends its terminal notification");
assert.ok(race.steps.some((s) => s.component === "payment" && s.pattern === "compensating step" && s.detail.includes("authorization is voided")),
  "the losing checkout's card authorization is compensated");
assert.ok(race.steps.some((s) => s.component === "orders" && s.pattern === "compensating step" && s.detail.includes("order is canceled")),
  "StockReservationFailed drives the losing order to canceled");
console.log(`s28 last-stock race: order ${canceledRaceOrder.order} canceled; the other checkout confirmed; stock ${race.facts.stockAfter}`);

function replayProjection(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(READ_MODEL_TABLES);
  return db;
}
console.log("s28 read-model replay: rebuild preserves the canceled race order's cleared payment state");

// --- the order whose capture fails: the saga compensates, newest step first
const failed = await runOneOrder("capture-fails", seed);
assert.equal(failed.final.status, "canceled");
assert.notEqual(failed.final.payment, "captured");
assert.equal(failed.final.payment, "none", "a failed capture voids the active authorization in My orders");
const rebuiltFailedProjection = replayProjection();
assert.equal(rebuild(rebuiltFailedProjection, failed.projectionEvents), 1, "rebuild restores the failed-capture order");
assert.equal(
  (rebuiltFailedProjection.prepare("SELECT payment FROM order_summary WHERE order_id = ?").get(failed.order) as { payment: string }).payment,
  "none",
  "rebuild replays PaymentFailed as no active authorization",
);
assert.equal(failed.emails.at(-1)?.template, "order-canceled", "the customer's last email says canceled");
assert.equal(failed.facts.brokerHandlerErrors, 0, "no compensation subscriber fails silently");
assert.equal(failed.facts.workerErrors, 0, "no queue worker leaves a message to come back");
assert.equal(failed.facts.breakerOutcomes, 3, "the breaker sees each hold attempt and the refused capture");
assert.equal(failed.facts.captures, 0);
// Zero deliveries and unchanged stock would also hold if the forward steps never ran. Pin the
// reserve and book steps, so the compensations are known to undo work that happened.
assert.equal(failed.facts.deliveries, 0, "the delivery was booked, then canceled");
assert.ok(failed.steps.some((s) => s.component === "shipping" && s.pattern === "saga"), "a delivery was booked before the capture failed");
assert.equal(failed.facts.stockBefore, 7);
assert.equal(failed.facts.stockAfter, 7, "the reserved pair is back");
assert.ok(failed.steps.some((s) => s.component === "inventory" && s.pattern === "saga"), "the pair was reserved before it was released");
assert.equal(new Set(failed.logs.map((l) => l.correlationId)).size, 1);
const compensations = failed.steps.filter((s) => s.pattern === "compensating step").map((s) => s.component);
assert.deepEqual(compensations, ["payment", "shipping", "inventory", "orders"]);
// The relay delivers at least once, so the authorization can arrive again after the hold was voided.
const authorizedAgain = failed.projectionEvents.find((e) => e.type === "PaymentAuthorized")!;
const redelivered = replayProjection();
rebuild(redelivered, [...failed.projectionEvents, authorizedAgain]);
assert.equal((redelivered.prepare("SELECT payment FROM order_summary").get() as { payment: string }).payment, "none",
  "a second copy of PaymentAuthorized does not bring a voided hold back");
console.log(`s28 capture-fails: order ${failed.order} ${failed.final.status}, payment ${failed.final.payment}, captures ${failed.facts.captures}, deliveries ${failed.facts.deliveries}`);
const c = (component: string) => firstAt(failed, component, "compensating step");
assert.deepEqual([c("payment"), c("shipping"), c("inventory"), c("orders")], [5251, 5341, 5451, 5550]);
console.log(`s28 capture-fails timeline: hold voided ${c("payment")} ms, delivery canceled ${c("shipping")}, pair released ${c("inventory")}, order canceled ${c("orders")}`);
console.log(`s28 capture-fails: compensations by ${compensations.join(", ")}; stock back to ${failed.facts.stockAfter}; last email ${failed.emails.at(-1)?.template}`);

// --- whose order is it? The signed token says, not the body: Ana may not charge Bruno's card.
const order = (customer: string) => JSON.stringify({ customer, items: [{ product: "p07", size: 42, quantity: 1 }] });
const forged = await runOneOrder("ok", seed, { also: [{ atMs: 7_000, headers: {
  authorization: "Bearer tok.c01.sig-c01", "x-customer": "c02", "idempotency-key": "k-forged", "x-order": order("c02"),
} }] });
assert.deepEqual(forged.alsoAnswers.map((a) => a.status), [403], "the token is c01's and the order says c02");
assert.equal(forged.facts.orders, 1, "only Ana's own order exists");
assert.ok(!forged.projectionEvents.some((e) => e.type === "OrderPlaced" && e.customer === "c02"));
console.log(`s28 forged customer: Ana's token with an order for c02 gets ${forged.alsoAnswers[0]!.status}; orders ${forged.facts.orders}`);

// --- a silent payment company at the capture: the breaker must see the attempt that got no answer
const silent = await runOneOrder("ok", seed, { captureSilentUntilMs: 5_500 });
assert.equal(silent.final.status, "confirmed");
assert.equal(silent.facts.captures, 1, "the retry carries the same key, so the card is captured once");
assert.equal(silent.facts.breakerOutcomes, 4, "two hold attempts, the capture without an answer and the one that worked");
console.log(`s28 silent capture: order ${silent.final.status}, captures ${silent.facts.captures}, breaker outcomes ${silent.facts.breakerOutcomes}`);

// --- every reply to the card hold is lost, and the customer tries again later with the same key. The
// second try must be the same order, or the payment company refuses the key: it was used for another one.
const again = { "idempotency-key": "k-again", "x-order": order("c01"), authorization: "Bearer tok.c01.sig-c01" };
const lost = await runOneOrder("ok", seed, { holdRepliesLost: { key: "k-again", attempts: 3 },
  also: [{ atMs: 7_000, headers: again }, { atMs: 20_000, headers: again }] });
assert.deepEqual(lost.alsoAnswers.map((a) => a.status), [503, 200]);
const second = JSON.parse(lost.alsoAnswers[1]!.body) as { status: string; order: string };
assert.equal(second.status, "received");
assert.deepEqual(lost.alsoCharges, [1], "one hold on the card, although it was asked for four times");
console.log(`s28 lost holds: the first try gets ${lost.alsoAnswers[0]!.status}, the second makes ${second.order} with ${lost.alsoCharges[0]} hold`);
console.log("ok");
