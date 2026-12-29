// CI only (.github/workflows/run-untested.yml): calls the functions of the "From your app" files that
// tools/extract-code.mjs copied out of the MongoDB, Redis and DynamoDB chapters into run/extracted,
// against the four containers the workflow starts, and checks the answers the chapters give.
// Readers do not need this file.
//
//   MONGODB_URI=... DATABASE_URL=... REDIS_URL=... DYNAMO_ENDPOINT=... tsx run/ci/drive.ts
import assert from "node:assert/strict";

const only = process.argv[2];

if (!only || only === "mongodb") {
  const m = await import("../extracted/mongo.ts");
  // The answers the chapter prints for the shell versions of these two queries.
  assert.deepEqual(await m.teaOrders(3), [{ _id: 1011 }, { _id: 1014 }, { _id: 1029 }], "teaOrders(3)");
  assert.deepEqual(await m.revenueByMonth(), [
    { _id: "2026-07", orders: 6, revenue: 14460 },
    { _id: "2026-08", orders: 7, revenue: 38870 },
    { _id: "2026-09", orders: 8, revenue: 26110 },
    { _id: "2026-10", orders: 7, revenue: 38410 },
  ], "revenueByMonth");
  await m.restock(9, 1);
  await m.restock(9, -1);
  await assert.rejects(m.restock(999, 1), /no product 999/);
  await m.client.db("jhuri").collection("customers").createIndex({ email: 1 }, { unique: true });
  assert.ok(await m.addCustomer("CI Reader", "ci-reader@mail.example", "Dhaka"), "first insert");
  assert.equal(await m.addCustomer("CI Reader", "ci-reader@mail.example", "Dhaka"), null, "duplicate email");
  const order = (id: number) => ({
    _id: id, customer: { id: 1, name: "Ayesha Rahman" }, status: "placed", placed_at: new Date(),
    ship_city: "Dhaka", items: [{ product_id: 8, name: "Handloom saree", quantity: 1, unit_price: 4200 }], total: 4200,
  });
  await m.buySaree(order(9001));                                   // the last saree: needs the replica set
  await assert.rejects(m.buySaree(order(9002)), /sold out/);       // and the transaction is aborted
  assert.equal(await m.client.db("jhuri").collection("orders").countDocuments({ _id: 9002 }), 0);
  await m.client.close();
  console.log("mongo.ts: all functions ran and answered as the chapter says");
}

if (!only || only === "redis") {
  const r = await import("../extracted/cache.ts");
  const first = await r.getProduct(9);                             // a miss: read from PostgreSQL
  assert.equal(first.id, 9);
  assert.deepEqual(await r.getProduct(9), first);                  // a hit: the copy
  await r.changePrice(9, first.price);
  assert.equal(await r.redis.exists("product:9"), 0, "changePrice deletes the copy");
  await r.addToCart(1, 9, 1);
  assert.ok((await r.redis.ttl("cart:1")) > 600000, "the cart's seven-day clock");
  for (const p of [1, 2, 3, 4, 5, 6]) await r.viewed(1, p);
  assert.equal(await r.redis.lLen("recent:1"), 5);
  assert.equal(await r.allowRequest(42, "202610290852"), true);
  await r.sold(11, 1);
  const top = await r.topThree();
  assert.equal(top[0].value, "product:11");
  await r.redis.set("stock:8", "1");
  assert.equal(await r.takeOne(8), true);
  assert.equal(await r.takeOne(8), false);
  assert.equal(await r.redis.get("stock:8"), "0", "the counter does not drift below zero");
  await r.redis.close();
  const db = await import("../extracted/db.ts");
  await db.pool.end();
  console.log("cache.ts: all functions ran and answered as the chapter says");
}

if (!only || only === "dynamodb") {
  const d = await import("../extracted/tracking.ts");
  const { orders, next } = await d.customerOrders(7);
  assert.deepEqual(orders.map((o) => o.order_id), [1027, 1018, 1010]);
  assert.equal(next, undefined);
  const history = await d.tracking(1024);
  assert.ok(history.length > 0, "order 1024 has delivery events");
  assert.deepEqual(await d.latestEvent(1024), history.at(-1));
  assert.deepEqual((await d.onTheWay("shipped")).map((i) => i.order_id).sort(), [1026, 1027]);
  const header = { customerId: 7, id: 9001, placedAt: "2026-12-29T10:00", shipCity: "Dhaka", total: 4200 };
  assert.equal(await d.placeOrder(header), true);
  assert.equal(await d.placeOrder(header), false);                 // the key exists
  assert.equal(await d.takeOne(8), null);                          // no stock item was loaded: the condition refuses
  console.log("tracking.ts: all functions ran and answered as the chapter says");
}
