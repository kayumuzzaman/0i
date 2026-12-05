import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { correlationId, customerId, eventId, HttpError, idempotencyKey, orderId, productId } from "./contract.ts";
import type { OrderRepository, ShopEvent } from "./contract.ts";
import { OrderCore } from "./order-core.ts";
import { importsOf, tangledPlaceOrder, tangledSchema } from "./s01-hexagonal.ts";
import { codeLines, graphqlAdapter, InMemoryOrders, restAdapter, SeedCatalog, SeedInventory, SqliteOrders } from "./s02-ports-adapters.ts";
import { checkBorders, createBallOfMud, createModularMonolith } from "./s03-modular-monolith.ts";
import { runMonolith, runSplit } from "./s04-split-a-module.ts";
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
  assert.equal(SHOP_NAME, "A'xoShop");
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

// a core wired to in-memory adapters, with order ids o-0001, o-0002, ...
function memoryCore(orders: OrderRepository = new InMemoryOrders()) {
  let n = 0;
  const inventory = new SeedInventory();
  const core = new OrderCore({
    orders,
    catalog: new SeedCatalog(),
    inventory,
    clock: () => 0,
    newOrderId: () => orderId(`o-${String(++n).padStart(4, "0")}`),
  });
  return { core, orders, inventory };
}
const ctx = { correlationId: correlationId("req-1") };
const shoe = (product: string, size: number, quantity: number) => ({ product: productId(product), size, quantity });

// --- s01: hexagonal architecture
{
  // break: the rule lives inside SQL and HTTP code, so it cannot run without a database
  assert.throws(() => tangledPlaceOrder(new DatabaseSync(":memory:"), '{"customer":"c01","items":[]}'), /no such table/);
  console.log("s01 tangled: rule unreachable without database");
  const db = new DatabaseSync(":memory:");
  tangledSchema(db);
  assert.equal(tangledPlaceOrder(db, '{"customer":"c01","items":[]}').status, 422);
  const made = tangledPlaceOrder(db, JSON.stringify({ customer: "c01", items: [shoe("p07", 42, 1)] }));
  assert.equal(made.status, 201);
  assert.equal(JSON.parse(made.body).totalCents, 9000);
  // two lines for the same shoe and size count together, as in the core (p03 in size 42: 3 on hand)
  const twoLines = tangledPlaceOrder(db, JSON.stringify({ customer: "c01", items: [shoe("p03", 42, 2), shoe("p03", 42, 2)] }));
  assert.equal(twoLines.status, 422);
  assert.match(twoLines.body, /only 3 left/);

  // fix: the same rule in a core that knows no database and no HTTP
  const { core, orders } = memoryCore();
  assert.deepEqual(await core.placeOrder({ customer: customerId("c01"), items: [] }, ctx), { status: "rejected", reason: "an order needs at least one item" });
  assert.deepEqual(importsOf("order-core.ts"), ["./contract.ts"]);
  assert.ok(importsOf("s01-hexagonal.ts").includes("node:sqlite"));

  // the rest of the core's rules, all checked without a database
  const reject = async (items: ReturnType<typeof shoe>[]) => {
    const r = await core.placeOrder({ customer: customerId("c01"), items }, ctx);
    return r.status === "rejected" ? r.reason : "received";
  };
  assert.match(await reject([shoe("p07", 42, 0)]), /quantity/);
  assert.match(await reject([shoe("p07", 42, 11)]), /quantity/);
  assert.match(await reject([shoe("p07", 38, 1)]), /size 38/); // p07 starts at 39
  assert.match(await reject([shoe("p99", 42, 1)]), /no product p99/);
  const outOfStock = await reject([shoe("p03", 42, 4)]);
  assert.match(outOfStock, /only 3 left/); // the video's out-of-stock rule
  console.log(`s01 core, no database: 4 pairs of p03 in size 42 rejected: ${outOfStock}`);
  assert.match(await reject([shoe("p03", 42, 2), shoe("p03", 42, 2)]), /only 3 left/); // two lines for the same pair add up
  const ok = await core.placeOrder({ customer: customerId("c01"), items: [shoe("p07", 42, 2), shoe("p03", 42, 3)] }, ctx);
  assert.deepEqual(ok, { status: "received", order: "o-0001", totalCents: 2 * 9000 + 3 * 7500 });
  const saved = await orders.get(orderId("o-0001"));
  assert.equal(saved?.order.status, "pending");
  assert.deepEqual(saved?.lines.map((l) => [l.product, l.size, l.quantity, l.unitCents]), [["p07", 42, 2, 9000], ["p03", 42, 3, 7500]]);
}

// --- s02: ports and adapters
{
  // one contract, run against every OrderRepository adapter
  async function repositoryContract(repo: OrderRepository) {
    const order = { id: orderId("o-1"), customer: customerId("c02"), status: "pending" as const, totalCents: 16500, createdAt: 7 };
    const lines = [
      { order: order.id, product: productId("p07"), size: 42, quantity: 1, unitCents: 9000 },
      { order: order.id, product: productId("p03"), size: 41, quantity: 1, unitCents: 7500 },
    ];
    await repo.save(order, lines);
    assert.deepEqual(await repo.get(order.id), { order, lines });
    assert.equal(await repo.get(orderId("o-unknown")), null);
    await repo.save({ ...order, status: "confirmed" }, lines); // saving again updates the order
    assert.equal((await repo.get(order.id))?.order.status, "confirmed");
    assert.equal((await repo.get(order.id))?.lines.length, 2);
  }
  await repositoryContract(new InMemoryOrders());
  await repositoryContract(new SqliteOrders(new DatabaseSync(":memory:")));

  // the same request through two input adapters reaches the same core
  const { core } = memoryCore(new SqliteOrders(new DatabaseSync(":memory:")));
  const rest = restAdapter(core);
  const graphql = graphqlAdapter(core);
  const input = { customer: "c01", items: [shoe("p07", 42, 1), shoe("p11", 40, 2)] };
  const viaRest = await rest({ method: "POST", path: "/orders", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  const viaGraphql = await graphql("mutation PlaceOrder($input: OrderInput!) { placeOrder(input: $input) { status order totalCents } }", { input });
  assert.equal(viaRest.status, 201);
  const placed = viaGraphql.data as { placeOrder: { status: string; totalCents: number } };
  assert.equal(placed.placeOrder.status, "received");
  assert.equal(JSON.parse(viaRest.body).totalCents, placed.placeOrder.totalCents);
  assert.equal(JSON.parse(viaRest.body).totalCents, 23000);
  console.log(`s02 one order, two doors: REST ${viaRest.status} with total ${dollars(JSON.parse(viaRest.body).totalCents)}, GraphQL ${placed.placeOrder.status} with total ${dollars(placed.placeOrder.totalCents)}`);

  // each adapter speaks its own protocol's errors; the rule's reason is the same
  const restRejected = await rest({ method: "POST", path: "/orders", headers: {}, body: JSON.stringify({ customer: "c01", items: [] }) });
  assert.equal(restRejected.status, 422);
  assert.equal(JSON.parse(restRejected.body).error, "an order needs at least one item");
  assert.equal((await rest({ method: "POST", path: "/orders", headers: {}, body: "{not json" })).status, 400);
  assert.equal((await rest({ method: "POST", path: "/orders", headers: {}, body: '{"customer":"c01","items":[{"product":"p07"}]}' })).status, 400);
  assert.equal((await rest({ method: "GET", path: "/orders", headers: {}, body: "" })).status, 405);
  assert.equal((await rest({ method: "POST", path: "/carts", headers: {}, body: "{}" })).status, 404);
  assert.deepEqual(await graphql("query { orders { id } }", {}), { errors: ["only the PlaceOrder mutation is supported"] });

  // cost: the extra code that ports and adapters bring
  assert.equal(codeLines("order-core.ts"), 51);
  assert.equal(codeLines("s02-ports-adapters.ts"), 146);
  console.log(`s02 lines: core ${codeLines("order-core.ts")}, adapters ${codeLines("s02-ports-adapters.ts")}`);
}

// --- s03: modular monolith
{
  // break: in a ball of mud, the order code writes the inventory module's table itself
  const mud = createBallOfMud(new DatabaseSync(":memory:"));
  assert.deepEqual(checkBorders(mud.modules), ["orders → catalog_products", "orders → inventory_stock"]);
  console.log(`s03 ball of mud: ${checkBorders(mud.modules).join(", ")}`);
  assert.equal((await mud.placeOrder({ customer: customerId("c01"), items: [shoe("p07", 42, 1)] })).status, "received");

  // fix: modules own their tables and call each other's functions
  const sim = new Sim(3);
  const pay = new PaymentCompany(sim);
  const db = new DatabaseSync(":memory:");
  const shop = createModularMonolith(db, pay);
  assert.deepEqual(checkBorders(shop.modules), []);
  assert.deepEqual(shop.modules.map((m) => m.name), ["catalog", "inventory", "orders", "payments", "shipping", "notifications"]);
  assert.ok(shop.modules.every((m) => m.tables.every((t) => t.startsWith(m.name))));

  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const reserved = () => count("SELECT COALESCE(SUM(reserved), 0) AS n FROM inventory_stock");
  const orderRows = () => count("SELECT COUNT(*) AS n FROM orders");

  // a good order goes through every module, in the same transaction
  assert.equal(reserved(), 0);
  const placed = await play(sim, () => shop.placeOrder({ customer: customerId("c01"), items: [shoe("p07", 42, 2)] }));
  assert.equal(placed.status, "received");
  assert.equal(reserved(), 2);
  assert.equal(count("SELECT COUNT(*) AS n FROM orders WHERE status = 'confirmed'"), 1);
  assert.equal(count("SELECT COUNT(*) AS n FROM payments_charges"), 1);
  assert.equal(count("SELECT COUNT(*) AS n FROM shipping_requests"), 1);
  assert.equal(count("SELECT COUNT(*) AS n FROM notifications_emails"), 1);
  if (placed.status === "received") assert.equal(pay.charges(placed.order), 1);

  // one transaction: the declined card undoes the reservation and the order row
  const [reservedBefore, ordersBefore] = [reserved(), orderRows()];
  const declined = await play(sim, () => shop.placeOrder({ customer: customerId("c05"), items: [shoe("p07", 42, 1)] }));
  assert.deepEqual(declined, { status: "rejected", reason: "card declined" });
  assert.equal(reserved(), reservedBefore);
  assert.equal(orderRows(), ordersBefore);
  console.log(`s03 declined card (c05): ${declined.status === "rejected" ? declined.reason : ""}; reserved pairs ${reservedBefore} before, ${reserved()} after; order rows added ${orderRows() - ordersBefore}`);

  // two orders at the same moment: one connection runs one transaction at a time, so both go through
  const both = await play(sim, () => Promise.all([
    shop.placeOrder({ customer: customerId("c02"), items: [shoe("p01", 40, 1)] }),
    shop.placeOrder({ customer: customerId("c03"), items: [shoe("p02", 40, 1)] }),
  ]));
  assert.deepEqual(both.map((r) => r.status), ["received", "received"]);

  // the out-of-stock rule still holds inside the monolith
  const tooMany = await play(sim, () => shop.placeOrder({ customer: customerId("c01"), items: [shoe("p03", 42, 4)] }));
  assert.deepEqual(tooMany, { status: "rejected", reason: "only 3 left of Court classic in size 42" });
}

// --- s04: splitting a module out
{
  const local = await runMonolith({ seed: 4, orders: 1000 });
  console.log(`s04 monolith: saved ${local.saved}, rejected ${local.rejected}, stuck ${local.stuck}, reserved without an order ${local.reservedWithoutOrder}`);
  assert.equal(local.saved, 1000);
  assert.equal(local.rejected, 0);
  assert.equal(local.stuck, 0);
  assert.equal(local.reservedWithoutOrder, 0);

  const split = await runSplit({ seed: 4, orders: 1000, link: { latencyMs: 20, lostReply: 0.02, unavailable: 0.01 } });
  console.log(`s04 split, 2% of replies lost and 1% of calls refused: stuck ${split.stuck}, reserved without an order ${split.reservedWithoutOrder}, rejected ${split.rejected}`);
  assert.equal(split.stuck, 18);
  assert.equal(split.reservedWithoutOrder, 18);
  assert.equal(split.rejected, 10);
  assert.equal(split.saved + split.rejected + split.stuck, 1000);
  assert.equal(split.reservedWithoutOrder, split.stuck); // each lost reply left a reservation and a waiting customer
}

console.log("ok");
