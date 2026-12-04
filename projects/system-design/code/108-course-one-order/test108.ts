// Chapter 108: one order through every pattern, and the check that keeps the course's copies equal.
// Every number the chapter quotes is printed here, on a line that starts with "s28 " or "kernel ".
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COPIED_FROM, TAP_AT_MS, runOneOrder } from "./s28-one-order.ts";
import type { Walkthrough } from "./s28-one-order.ts";

const here = dirname(fileURLToPath(import.meta.url));
const codeDir = join(here, "..");

// --- kernel drift. The five kernel files are copied, not imported, so a copy can drift while one
// chapter is being written. This is a file read, not an import: it names the folder that differs.
const KERNEL = ["random.ts", "sim.ts", "contract.ts", "world.ts", "shop.ts"];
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

// --- the step files 108 copies are the chapters' own files, unchanged
for (const [file, folder] of Object.entries(COPIED_FROM)) {
  const source = readFileSync(join(codeDir, folder, file), "utf8");
  const copy = readFileSync(join(here, file), "utf8");
  assert.ok(copy === source, `${file} differs from ${folder}/${file}: copy it again`);
}
const fromChapters = new Set(Object.values(COPIED_FROM).map((f) => f.slice(0, 3)));
console.log(`s28 copies ${Object.keys(COPIED_FROM).length} step files unchanged from chapters ${[...fromChapters].sort().join(", ")}`);

// When a component first wrote a step for a pattern: the timeline the chapter's figure draws.
const firstAt = (w: Walkthrough, component: string, pattern: string): number => {
  const step = w.steps.find((s) => s.component === component && s.pattern === pattern);
  assert.ok(step !== undefined, `no ${pattern} step from ${component}`);
  return step.at;
};

// --- the order that goes well
const ok = await runOneOrder("ok", 108);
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
assert.ok(ok.logs.length >= 10);
assert.equal(new Set(ok.logs.map((l) => l.correlationId)).size, 1, "one correlation id on every log line");
const patterns = new Set(ok.steps.map((s) => s.pattern));
assert.ok(patterns.size >= 20, `only ${patterns.size} patterns`);
const components = new Set(ok.steps.map((s) => s.component));
assert.ok(ok.steps.every((s, i) => i === 0 || ok.steps[i - 1]!.at <= s.at), "steps are in time order");
assert.ok(ok.signals.gateway_429_total! > 0, "the scraper meets the token bucket");
assert.equal(ok.signals.dlq_depth, 1, "the broken message waits in the dead-letter queue");
assert.equal(ok.signals.retries_total, 1, "the lost payment reply is retried once");
assert.equal(ok.signals.fallbacks_total, 1, "the confirmation page drops recommendations");
assert.equal(ok.signals.breaker_state, 0, "the payment breaker stays closed");
// The total counts the phone's retry as well as the relay's duplicate at email and at inventory.
// Asserting only that it is positive would still pass if the phone's retry were never deduped.
assert.equal(ok.signals.duplicates_rejected_total, 3, "the phone, email and inventory each turn away a duplicate");
assert.equal(ok.facts.productPageReads, 1, "twenty shoppers at once cost one database read");
assert.equal(ok.emails.at(-1)?.template, "order-confirmed");
console.log(`s28 ok: order ${ok.order} ${ok.final.status}, payment ${ok.final.payment}, ${ok.facts.orders} order and ${ok.facts.charges} card hold after ${ok.signals.timeouts_total} timeouts, each retried with the same key`);
console.log(`s28 ok: ${ok.steps.length} steps, ${patterns.size} patterns, ${components.size} components, done at ${ok.doneAtMs} ms`);
console.log(`s28 ok: ${ok.logs.length} log lines from ${new Set(ok.logs.map((l) => l.component)).size} components, ${new Set(ok.logs.map((l) => l.correlationId)).size} correlation id`);
console.log(`s28 ok: product page for ${ok.facts.productPageViews} shoppers, ${ok.facts.productPageReads} database read, cached for ${ok.facts.productTtlSeconds} s`);
assert.equal(ok.facts.dlqAttempts, 1, "the broken message is dead-lettered after one delivery");
assert.equal(ok.facts.brokerHandlerErrors, 0, "no subscriber error is swallowed by the broker");
console.log(`s28 ok: scraper ${ok.signals.gateway_429_total} of ${ok.facts.scraperRequests} requests refused with 429; broken message in the DLQ after ${ok.facts.dlqAttempts} delivery`);
console.log(`s28 ok: stock of the Trail runner in size 42 from ${ok.facts.stockBefore} to ${ok.facts.stockAfter}; emails ${ok.emails.map((e) => e.template).join(", ")}`);
const t = (component: string, pattern: string) => firstAt(ok, component, pattern);
assert.equal(t("orders", "timeout"), t("orders", "synchronous call") + 2000, "the card hold times out 2000 ms after it starts");
console.log(`s28 ok timeline: tap ${TAP_AT_MS} ms, gateway ${t("gateway", "API gateway")}, price and stock ${t("orders", "synchronous call")}, card hold timeout ${t("orders", "timeout")}, retry ${t("orders", "retry with backoff and jitter")}, saved ${t("orders", "transactional outbox")}, published ${t("relay", "transactional outbox")}, reserved ${t("inventory", "saga")}, booked ${t("shipping", "saga")}, captured ${t("payment", "saga")}, confirmed ${ok.doneAtMs}, phone retry ${t("phone", "timeout")}`);
const firstSeen = new Map<string, number>();
for (const s of ok.steps) if (!firstSeen.has(s.pattern)) firstSeen.set(s.pattern, s.at);
console.log(`s28 ok patterns in order: ${[...firstSeen].map(([pattern, at]) => `${pattern} ${at}`).join(", ")}`);
const turnedAway = ok.steps.filter((s) => s.pattern === "idempotent consumer").map((s) => s.component);
assert.deepEqual(turnedAway.sort(), ["email", "inventory"], "the relay's second OrderPlaced is turned away by each consumer that got it");
console.log(`s28 ok: the second OrderPlaced turned away by ${turnedAway.join(" and ")}`);
console.log(`s28 signals: ${Object.entries(ok.signals).map(([k, v]) => `${k} ${v}`).join(", ")}`);

// --- the order whose capture fails: the saga compensates, newest step first
const failed = await runOneOrder("capture-fails", 108);
assert.equal(failed.final.status, "canceled");
assert.notEqual(failed.final.payment, "captured");
// The step 27 projection has no case for PaymentFailed, so My orders still says "authorized" for a
// hold that was voided. The chapter shows this as the finding the walkthrough makes; keep it pinned.
assert.equal(failed.final.payment, "authorized");
assert.equal(failed.emails.at(-1)?.template, "order-canceled", "the customer's last email says canceled");
assert.equal(failed.facts.brokerHandlerErrors, 0, "no compensation subscriber fails silently");
assert.equal(failed.facts.captures, 0);
// Zero deliveries and unchanged stock would also hold if the forward steps never ran. Pin the
// reserve and book steps, so the compensations are known to undo work that happened.
assert.equal(failed.facts.deliveries, 0, "the delivery was booked, then canceled");
assert.ok(failed.steps.some((s) => s.component === "shipping" && s.pattern === "saga"), "a delivery was booked before the capture failed");
assert.equal(failed.facts.stockAfter, failed.facts.stockBefore, "the reserved pair is back");
assert.ok(failed.steps.some((s) => s.component === "inventory" && s.pattern === "saga"), "the pair was reserved before it was released");
assert.equal(new Set(failed.logs.map((l) => l.correlationId)).size, 1);
const compensations = failed.steps.filter((s) => s.pattern === "compensating step").map((s) => s.component);
assert.deepEqual(compensations, ["payment", "shipping", "inventory", "orders"]);
console.log(`s28 capture-fails: order ${failed.order} ${failed.final.status}, payment ${failed.final.payment}, captures ${failed.facts.captures}, deliveries ${failed.facts.deliveries}`);
const c = (component: string) => firstAt(failed, component, "compensating step");
console.log(`s28 capture-fails timeline: capture refused ${c("payment")} ms, delivery canceled ${c("shipping")}, pair released ${c("inventory")}, order canceled ${c("orders")}`);
console.log(`s28 capture-fails: compensations by ${compensations.join(", ")}; stock back to ${failed.facts.stockAfter}; last email ${failed.emails.at(-1)?.template}`);
console.log("ok");
