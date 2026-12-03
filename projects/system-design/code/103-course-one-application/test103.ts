import assert from "node:assert/strict";
import { correlationId, customerId, eventId, HttpError, idempotencyKey, orderId, productId } from "./contract.ts";
import type { ShopEvent } from "./contract.ts";
import { CURRENCY, CUSTOMERS, dollars, PRODUCTS, SHOP_NAME, STOCK, VIDEO_NUMBERS } from "./shop.ts";
import { call, Pool, Sim, SimRunaway } from "./sim.ts";
import { Broker, EmailSender, PaymentCompany, RecommendationService, Warehouse } from "./world.ts";

// --- kernel: the same seed gives the same run, and virtual time moves only through events
{
  const a = new Sim(7), b = new Sim(7);
  assert.deepEqual([a.random(), a.random()], [b.random(), b.random()]);

  const order: string[] = [];
  const s = new Sim(1);
  s.at(20, () => order.push("b"));
  s.at(10, () => order.push("a"));
  s.at(20, () => order.push("c"));
  await s.run();
  assert.deepEqual(order, ["a", "b", "c"]);
  assert.equal(s.now(), 20);

  const t = new Sim(1);
  let woke = -1;
  void t.sleep(500).then(() => { woke = t.now(); });
  await t.run();
  assert.equal(woke, 500);

  // a timer that keeps scheduling itself stops the run instead of hanging the test
  const r = new Sim(1, 100);
  const loop = () => r.after(1, loop);
  loop();
  await assert.rejects(r.run(), SimRunaway);

  // a run can stop at a time and carry on later
  const u = new Sim(1);
  const seen: number[] = [];
  for (const ms of [10, 20, 30]) u.at(ms, () => seen.push(ms));
  await u.run(15);
  assert.deepEqual(seen, [10]);
  assert.equal(u.now(), 15);
  await u.run();
  assert.deepEqual(seen, [10, 20, 30]);

  // lost replies: the handler ran, but the caller never hears back
  const n = new Sim(3);
  let settled = 0, ran = 0;
  for (let i = 0; i < 1000; i += 1) void call(n, { latencyMs: 10, lostReply: 0.1 }, () => { ran += 1; }).then(() => { settled += 1; });
  await n.run();
  console.log(`1,000 calls with 10% of replies lost: ${ran} handled, ${settled} answered`);
  assert.equal(ran, 1000);
  assert.ok(settled > 850 && settled < 950);

  // lost requests: the handler never runs and the caller never hears back
  const q = new Sim(4);
  let qRan = 0, qSettled = 0;
  for (let i = 0; i < 1000; i += 1) void call(q, { latencyMs: 10, lostRequest: 0.2 }, () => { qRan += 1; }).then(() => { qSettled += 1; });
  await q.run();
  assert.equal(qRan, qSettled);
  assert.ok(qRan > 750 && qRan < 850);

  // an unavailable service answers 503 after the latency, and the handler never runs
  const d = new Sim(1);
  let dRan = false, failure: unknown, failedAt = -1;
  call(d, { latencyMs: 5, unavailable: 1 }, () => { dRan = true; }).catch((e: unknown) => { failure = e; failedAt = d.now(); });
  await d.run();
  assert.equal(dRan, false);
  assert.ok(failure instanceof HttpError);
  assert.equal(failure.status, 503);
  assert.equal(failedAt, 5);

  // the reply arrives at now + latency, with the handler's value; latency can be drawn per call
  const w = new Sim(1);
  let answer = "", answeredAt = -1;
  void call(w, { latencyMs: 40 }, () => "pong").then((v) => { answer = v; answeredAt = w.now(); });
  let drawnAt = -1;
  void call(w, { latencyMs: (random) => 100 + Math.floor(random() * 10) }, async () => { await w.sleep(0); return 1; }).then(() => { drawnAt = w.now(); });
  await w.run();
  assert.equal(answer, "pong");
  assert.equal(answeredAt, 40);
  assert.ok(drawnAt >= 100 && drawnAt < 110);

  // a handler that throws rejects the caller with that error
  const e = new Sim(1);
  let thrown: unknown;
  call(e, { latencyMs: 1 }, () => { throw new HttpError(409, "out of stock"); }).catch((x: unknown) => { thrown = x; });
  await e.run();
  assert.ok(thrown instanceof HttpError && thrown.status === 409);

  // a pool of 2 "threads": the third caller waits until one is released, first come first served
  const p = new Sim(1);
  const pool = new Pool(p, 2);
  const r1 = await pool.acquire();
  await pool.acquire();
  const got: string[] = [];
  void pool.acquire().then(() => got.push("third"));
  void pool.acquire().then(() => got.push("fourth"));
  assert.equal(pool.size, 2);
  assert.equal(pool.inUse(), 2);
  assert.equal(pool.waiting(), 2);
  r1();
  await p.run();
  assert.deepEqual(got, ["third"]);
  assert.equal(pool.inUse(), 2);
  assert.equal(pool.waiting(), 1);
  r1(); // releasing twice frees one slot, not two
  await p.run();
  assert.deepEqual(got, ["third"]);
  assert.equal(pool.waiting(), 1);
}

// runs fn on a fresh run of the sim, lets the sim play out, and returns fn's result
async function play<T>(sim: Sim, fn: () => Promise<T>): Promise<T> {
  const result = fn();
  await sim.run();
  return result;
}

// --- kernel: the seed data
{
  assert.equal(SHOP_NAME, "SHOP_NAME_TBD");
  assert.equal(CURRENCY, "USD");
  assert.equal(PRODUCTS.length, 12);
  assert.deepEqual(PRODUCTS.map((p) => p.id), ["p01", "p02", "p03", "p04", "p05", "p06", "p07", "p08", "p09", "p10", "p11", "p12"]);
  const trail = PRODUCTS.find((p) => p.id === "p07");
  assert.equal(trail?.name, "Trail runner");
  assert.equal(trail?.priceCents, VIDEO_NUMBERS.oldPriceCents);
  assert.ok(PRODUCTS.every((p) => p.sizes.length > 0 && p.sizes.every((s) => s >= 38 && s <= 46)));
  assert.equal(STOCK.length, PRODUCTS.reduce((n, p) => n + p.sizes.length, 0)); // every product × size
  assert.ok(STOCK.every((r) => r.reserved === 0 && r.onHand >= 0 && r.onHand <= 25));
  assert.equal(STOCK.find((r) => r.product === "p03" && r.size === 42)?.onHand, 3);
  assert.deepEqual(CUSTOMERS.map((c) => c.id), ["c01", "c02", "c03", "c04", "c05"]);
  assert.ok(CUSTOMERS.every((c) => c.email.endsWith("@example.com")));
  assert.equal(CUSTOMERS.find((c) => c.id === "c05")?.card, "card_declines");
  assert.equal(VIDEO_NUMBERS.hotClientPerMinute, 3000);
  assert.equal(VIDEO_NUMBERS.callsPerClickAllLayersRetry, VIDEO_NUMBERS.retryAttempts ** 3);
  assert.equal(dollars(9000), "$90.00");
  assert.equal(dollars(123456), "$1,234.56");
}

// --- kernel: the payment company keeps one result per idempotency key
{
  const sim = new Sim(1);
  const pay = new PaymentCompany(sim);
  const req = { order: orderId("o1"), customer: customerId("c01"), amountCents: 9000, idempotencyKey: idempotencyKey("k1") };
  const [x, y] = await play(sim, async () => [await pay.authorize(req), await pay.authorize(req)]);
  assert.deepEqual(x, y);
  assert.equal(x.status, "authorized");
  assert.equal(pay.charges(orderId("o1")), 1);

  // the same key with a different request is refused, as a real payment API does
  const reused = await play(sim, () => pay.authorize({ ...req, amountCents: 100 }).then(() => null, (e: unknown) => e));
  assert.ok(reused instanceof HttpError && reused.status === 422);

  const declined = await play(sim, () => pay.authorize({ ...req, customer: customerId("c05"), order: orderId("o2"), idempotencyKey: idempotencyKey("k2") }));
  assert.equal(declined.status, "declined");
  assert.equal(pay.charges(orderId("o2")), 0);

  // capture, then refund; repeats with the same key do nothing new
  if (x.status !== "authorized") throw new Error("unreachable");
  await play(sim, async () => {
    await pay.capture(x.payment, idempotencyKey("cap-1"));
    await pay.capture(x.payment, idempotencyKey("cap-1"));
    await pay.refund(x.payment, 9000, idempotencyKey("ref-1"));
    await pay.refund(x.payment, 9000, idempotencyKey("ref-1"));
  });
  assert.equal(pay.captures(orderId("o1")), 1);
  assert.equal(pay.refunds(orderId("o1")), 1);
  // more than was captured cannot be refunded
  const tooMuch = await play(sim, () => pay.refund(x.payment, 1, idempotencyKey("ref-2")).then(() => null, (e: unknown) => e));
  assert.ok(tooMuch instanceof HttpError && tooMuch.status === 409);

  // a hold can be voided, and a voided hold cannot be captured
  const held = await play(sim, () => pay.authorize({ ...req, order: orderId("o3"), idempotencyKey: idempotencyKey("k3") }));
  if (held.status !== "authorized") throw new Error("unreachable");
  const late = await play(sim, async () => {
    await pay.voidAuthorization(held.payment, idempotencyKey("void-3"));
    return pay.capture(held.payment, idempotencyKey("cap-3")).then(() => null, (e: unknown) => e);
  });
  assert.ok(late instanceof HttpError && late.status === 409);
  assert.equal(pay.captures(orderId("o3")), 0);

  // the switch the saga uses: captures fail while it is on
  const held4 = await play(sim, () => pay.authorize({ ...req, order: orderId("o4"), idempotencyKey: idempotencyKey("k4") }));
  if (held4.status !== "authorized") throw new Error("unreachable");
  pay.captureFails = true;
  const failed = await play(sim, () => pay.capture(held4.payment, idempotencyKey("cap-4")).then(() => null, (e: unknown) => e));
  assert.ok(failed instanceof HttpError && failed.status === 402);
  assert.equal(pay.captures(orderId("o4")), 0);
  pay.captureFails = false;

  // an outage: change the link, and calls fail with 503 without reaching the company
  pay.link = { latencyMs: 20, unavailable: 1 };
  const down = await play(sim, () => pay.authorize({ ...req, order: orderId("o5"), idempotencyKey: idempotencyKey("k5") }).then(() => null, (e: unknown) => e));
  assert.ok(down instanceof HttpError && down.status === 503);
  assert.equal(pay.charges(orderId("o5")), 0);
}

// --- kernel: the warehouse books one delivery per key
{
  const sim = new Sim(1);
  const wh = new Warehouse(sim);
  const items = [{ product: productId("p07"), size: 42, quantity: 1, unitCents: 9000 }];
  const [a, b] = await play(sim, async () => [
    await wh.bookDelivery(orderId("o1"), items, idempotencyKey("book-1")),
    await wh.bookDelivery(orderId("o1"), items, idempotencyKey("book-1")),
  ]);
  assert.equal(a, b);
  assert.equal(wh.deliveries(orderId("o1")), 1);
  await play(sim, async () => {
    await wh.cancelDelivery(a, idempotencyKey("cancel-1"));
    await wh.cancelDelivery(a, idempotencyKey("cancel-2"));
  });
  assert.equal(wh.deliveries(orderId("o1")), 0);
  wh.bookingFails = true;
  const refused = await play(sim, () => wh.bookDelivery(orderId("o2"), items, idempotencyKey("book-2")).then(() => null, (e: unknown) => e));
  assert.ok(refused instanceof HttpError && refused.status === 409);
  assert.equal(wh.deliveries(orderId("o2")), 0);
}

// --- kernel: email and recommendations
{
  const sim = new Sim(1);
  const mail = new EmailSender(sim);
  await play(sim, () => mail.send(customerId("c01"), "order-received", orderId("o1")));
  assert.deepEqual(mail.sent, [{ to: "c01", template: "order-received", order: "o1", at: 20 }]);

  const recs = new RecommendationService(sim, { latencyMs: VIDEO_NUMBERS.slowRecommendationsMs });
  let answeredAt = -1;
  const list = await play(sim, () => recs.forCustomer(customerId("c02")).then((r) => { answeredAt = sim.now(); return r; }));
  assert.equal(answeredAt, 20 + VIDEO_NUMBERS.slowRecommendationsMs);
  assert.ok(list.length > 0 && list.every((p) => PRODUCTS.some((x) => x.id === p)));
}

// --- kernel: the broker hands each message to every subscriber once, with nothing more
{
  const sim = new Sim(1);
  const br = new Broker(sim);
  const seen: string[] = [];
  br.subscribe("orders", () => { seen.push("email"); });
  br.subscribe("orders", () => { throw new Error("handler bug"); });
  br.subscribe("orders", async () => { await sim.sleep(1); throw new Error("async handler bug"); });
  br.subscribe("orders", () => { seen.push("warehouse"); });
  const placed: ShopEvent = {
    id: eventId("e1"), at: 0, correlationId: correlationId("r1"), type: "OrderPlaced",
    order: orderId("o1"), customer: customerId("c01"), items: [{ product: productId("p07"), size: 42, quantity: 1, unitCents: 9000 }], totalCents: 9000,
  };
  br.publish("orders", placed);
  br.subscribe("orders", () => { seen.push("late subscriber"); }); // too late for the message already sent
  assert.deepEqual(seen, []); // nothing is delivered before the latency passes
  await sim.run();
  assert.deepEqual(seen, ["email", "warehouse"]);
  assert.equal(br.published, 1);
  assert.equal(br.handlerErrors, 2);
}

console.log("ok");
