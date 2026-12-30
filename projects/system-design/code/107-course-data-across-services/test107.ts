import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { correlationId, customerId, eventId, orderId, shipmentId } from "./contract.ts";
import type { LineItem, ShopEvent } from "./contract.ts";
import { CURRENCY, SHOP_NAME, VIDEO_NUMBERS, dollars } from "./shop.ts";
import {
  CacheAside, PAGE_VIEWS, checkoutStock, customerPicks, noCachePageViews, seedCatalog, setStock,
} from "./s23-cache-aside.ts";
import {
  PriceCache, adminRace, checkoutPrice, dbPrice, expiryHistogram, nightlyImport, readPrice,
  stampede, updatePrice, writePrice,
} from "./s24-invalidation.ts";
import {
  finishSaga, makeSagaDbs, progressSaga, releaseStockOnce, resetLedger, runSaga, sagaStep,
  startSaga, stuckSagas,
} from "./s25-saga.ts";
import {
  choreographySubscriptions, findCycles, flowLocations, runChoreography, runOrchestration,
} from "./s26-choreo-orch.ts";
import {
  captured, confirmed, fixtureServices, foldOrder, mergeOwnWrite, myOrdersFanOut, myOrdersReadModel,
  placed, productRef, project, rebuild, seedWriteModel, tablesOf,
} from "./s27-cqrs.ts";
import type { FanOutServices } from "./s27-cqrs.ts";

// --- the shop's kernel is the same ground as chapter 103
{
  assert.equal(SHOP_NAME, "A'xoShop");
  assert.equal(CURRENCY, "USD");
  assert.equal(dollars(9000), "$90.00");
}

// --- s23: cache-aside
{
  const db = new DatabaseSync(":memory:");
  seedCatalog(db);

  // break: ten thousand page views cost ten thousand reads
  const reads = noCachePageViews(db, PAGE_VIEWS);
  assert.equal(reads, PAGE_VIEWS);
  console.log(`s23 no cache: ${PAGE_VIEWS} page views -> ${reads} database reads`);

  // fix: one read per distinct product, and the hit rate says how often the copy saved a read
  const cache = new CacheAside(db, 3_600_000);
  const ids = ["p01", "p02", "p03", "p04", "p05", "p06", "p07", "p08", "p09", "p10", "p11", "p12"];
  for (let i = 0; i < PAGE_VIEWS; i += 1) {
    const view = cache.getProduct(ids[i % ids.length]!);
    assert.ok(view !== null && view.name.length > 0);
  }
  assert.ok(cache.databaseReads() <= 12);
  assert.equal(cache.databaseReads(), 12);
  console.log(`s23 cache-aside: ${PAGE_VIEWS} page views -> ${cache.databaseReads()} database reads; hit rate ${cache.hitRate().toFixed(4)}`);

  // the copy lives for the TTL: a view just before it hits, a view at the TTL misses and reloads
  let clockMs = 0;
  const ttlCache = new CacheAside(db, 3_600_000, () => clockMs);
  assert.equal(ttlCache.getProduct("p07")?.name, "Trail runner");
  assert.equal(ttlCache.databaseReads(), 1);
  clockMs = 3_600_000 - 1000;
  ttlCache.getProduct("p07");
  const readsBeforeTtl = ttlCache.databaseReads();
  assert.equal(readsBeforeTtl, 1);
  clockMs = 3_600_000;
  assert.equal(ttlCache.getProduct("p07")?.name, "Trail runner");
  const readsAtTtl = ttlCache.databaseReads();
  assert.equal(readsAtTtl, 2);
  console.log(`s23 expiry: a view at 59 min 59 s hits (${readsBeforeTtl} database read); a view at 60 min misses and reloads (${readsAtTtl} database reads)`);

  // break: a personalized answer under one shared key leaks the first customer's data
  const shared = `picks for c01`;
  assert.equal(customerPicks(cache, customerId("c01"), false), shared);
  assert.equal(customerPicks(cache, customerId("c02"), false), shared);
  // fix: the customer is in the key
  assert.equal(customerPicks(cache, customerId("c02"), true), "picks for c02");
  console.log(`s23 shared key: c02 sees '${shared}'; customer in key: 'picks for c02'`);

  // break: the cached stock number stays at three after the shelf is emptied
  const stockCache = new CacheAside(db, 3_600_000);
  assert.equal(stockCache.getProduct("p03", 42)?.available, 3);
  setStock(db, "p03", 42, 0);
  const cachedStock = stockCache.getProduct("p03", 42)?.available;
  const tableStock = (db.prepare("SELECT on_hand - reserved AS n FROM stock WHERE product = 'p03' AND size = 42").get() as { n: number }).n;
  assert.equal(cachedStock, 3);
  assert.equal(tableStock, 0);
  // fix: checkout reads the stock table, not the cache
  const atCheckout = checkoutStock(db, "p03", 42);
  assert.equal(atCheckout, 0);
  console.log(`s23 stale stock: cache says ${cachedStock}, database says ${tableStock}; checkout reads ${atCheckout} from the database`);
}

// --- s24: invalidation, TTL and stampedes
{
  const ttl = VIDEO_NUMBERS.productTtlMs; // one hour
  let t = 0; // virtual time for every cache in this section
  const clock = () => t;
  const priceDb = (cents: number): DatabaseSync => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE products (id TEXT PRIMARY KEY, price_cents INTEGER NOT NULL)");
    db.prepare("INSERT INTO products VALUES ('p07', ?)").run(cents);
    return db;
  };

  // break: the sale price reaches the database, but nothing touches the copy, which serves 9000
  // until its TTL runs out
  const db = priceDb(VIDEO_NUMBERS.oldPriceCents);
  const cache = new PriceCache(clock);
  assert.equal(readPrice(db, cache, "p07", ttl), 9000);
  writePrice(db, "p07", VIDEO_NUMBERS.newPriceCents);
  t = ttl - 1;
  const stale = readPrice(db, cache, "p07", ttl);
  assert.equal(stale, 9000);
  // fix: checkout pays the database's price, never the copy's
  const atCheckout = checkoutPrice(db, "p07");
  assert.equal(atCheckout, 7000);
  t = ttl;
  const afterTtl = readPrice(db, cache, "p07", ttl);
  assert.equal(afterTtl, 7000);
  console.log(`s24 no invalidation: database ${dbPrice(db, "p07")}, cache ${stale} until the TTL expires, then ${afterTtl}`);
  console.log(`s24 checkout: reads ${atCheckout} from the database while the cache says ${stale}`);

  // fix: database first, then delete the key; the next read fills the copy at the new price
  t = 0;
  const one = priceDb(VIDEO_NUMBERS.oldPriceCents);
  const oneCache = new PriceCache(clock);
  assert.equal(readPrice(one, oneCache, "p07", ttl), 9000);
  updatePrice(one, oneCache, "p07", VIDEO_NUMBERS.newPriceCents, "delete-key");
  const next = readPrice(one, oneCache, "p07", ttl);
  assert.equal(next, 7000);
  console.log(`s24 delete-key: the next read after the price change is ${next}`);

  // break: two admins set 7000 then 6500; writing the value into the cache lets A's late write win
  const racing = priceDb(VIDEO_NUMBERS.oldPriceCents);
  const racingCache = new PriceCache(clock);
  readPrice(racing, racingCache, "p07", ttl);
  const bad = adminRace(racing, racingCache, "p07", "update-cache", ttl);
  assert.equal(bad.cacheCents, 7000);
  assert.equal(bad.dbCents, 6500);
  console.log(`s24 update-cache race: cache ${bad.cacheCents}, database ${bad.dbCents}`);

  // fix: the same race with deletes; a late delete is harmless and the next read refills at 6500
  const safe = priceDb(VIDEO_NUMBERS.oldPriceCents);
  const safeCache = new PriceCache(clock);
  readPrice(safe, safeCache, "p07", ttl);
  const good = adminRace(safe, safeCache, "p07", "delete-key", ttl);
  assert.equal(good.dbCents, 6500);
  assert.equal(good.cacheCents, 6500);
  console.log(`s24 delete-key race: cache refilled at ${good.cacheCents}, database ${good.dbCents}`);

  // break: a nightly import writes the table directly, so the copy is stale for the full TTL
  t = 0;
  const imp = priceDb(VIDEO_NUMBERS.newPriceCents);
  const impCache = new PriceCache(clock);
  assert.equal(readPrice(imp, impCache, "p07", ttl), 7000);
  nightlyImport(imp, "p07", VIDEO_NUMBERS.secondAdminPriceCents);
  t = ttl - 1;
  const importStale = readPrice(imp, impCache, "p07", ttl);
  assert.equal(importStale, 7000);
  t = ttl;
  const importFresh = readPrice(imp, impCache, "p07", ttl);
  assert.equal(importFresh, 6500);
  console.log(`s24 nightly import: cache ${importStale}, database ${dbPrice(imp, "p07")} for the whole ${ttl / 60_000} min TTL, then ${importFresh}`);

  const none = await stampede("none", 500);
  const coalesced = await stampede("coalesce", 500);
  assert.equal(none.dbReads, 500);
  assert.equal(coalesced.dbReads, 1);
  assert.equal(none.responses, 500);
  assert.equal(coalesced.responses, 500);
  console.log(`s24 stampede: none ${none.dbReads} database reads, coalesce ${coalesced.dbReads} database read`);

  const plain = expiryHistogram(ttl, false);
  const jitter = expiryHistogram(ttl, true);
  assert.equal(plain.products, 10_000);
  assert.equal(plain.ttlMinutes, 60);
  assert.equal(plain.maxInOneSecond, 10_000);
  assert.equal(plain.buckets, 1);
  assert.equal(jitter.maxInOneSecond, 103);
  assert.equal(jitter.buckets, 120);
  console.log(`s24 expiry histogram: ${plain.products} products, ${plain.ttlMinutes} min TTL, ${plain.maxInOneSecond} expiries in one second without jitter; with jitter at most ${jitter.maxInOneSecond} in any one second, spread across ${jitter.buckets} seconds`);
}

// --- s25: the saga
{
  resetLedger();

  // break: capture before booking means a failed booking must refund money already taken
  const early = runSaga("booking-fails", { captureEarly: true });
  assert.equal(early.captures, 1);
  assert.equal(early.refunds, 1);
  assert.ok(early.history.includes("capture"));
  assert.ok(early.history.includes("refund"));
  console.log(`s25 capture early, booking fails: captures ${early.captures}, refunds ${early.refunds}; ${early.history.join(" -> ")}`);

  // fix: capture last, so a failed capture has nothing to refund
  const failedCapture = runSaga("capture-fails");
  assert.deepEqual(failedCapture.history, ["pending", "reserve", "book-delivery", "capture-failed", "cancel-delivery", "release", "cancel"]);
  assert.equal(failedCapture.stockDelta, 0);
  assert.equal(failedCapture.captures, 0);
  assert.equal(failedCapture.finalStatus, "canceled");
  console.log(`s25 capture fails: ${failedCapture.history.join(" -> ")}; stockDelta ${failedCapture.stockDelta}, captures ${failedCapture.captures}`);

  const failedBooking = runSaga("booking-fails");
  assert.equal(failedBooking.captures, 0);
  assert.equal(failedBooking.refunds, 0);
  assert.equal(failedBooking.stockDelta, 0);
  assert.equal(failedBooking.finalStatus, "canceled");
  assert.deepEqual(failedBooking.history, ["pending", "reserve", "booking-failed", "release", "cancel"]);
  console.log(`s25 booking fails: captures ${failedBooking.captures}, refunds ${failedBooking.refunds}; status ${failedBooking.finalStatus}`);

  const ok = runSaga("ok");
  assert.equal(ok.finalStatus, "confirmed");
  assert.equal(ok.captures, 1);
  assert.equal(ok.stockDelta, 1);
  console.log(`s25 ok: status ${ok.finalStatus}, stockDelta ${ok.stockDelta}, captures ${ok.captures}`);

  // a compensation is idempotent: running the release twice frees one pair, not two
  const dbs = makeSagaDbs();
  const reserved = () => (dbs.inventory.prepare("SELECT reserved FROM stock WHERE product = 'p03' AND size = 42").get() as { reserved: number }).reserved;
  assert.equal(reserved(), 0);
  dbs.inventory.prepare("UPDATE stock SET reserved = 1 WHERE product = 'p03' AND size = 42").run();
  dbs.inventory.prepare("INSERT INTO holds VALUES ('o-x', 'p03', 42, 1)").run();
  const before = reserved();
  assert.equal(releaseStockOnce(dbs.inventory, "o-x"), true);
  const after = reserved();
  assert.equal(releaseStockOnce(dbs.inventory, "o-x"), false);
  assert.equal(reserved(), after);
  const releases = (dbs.inventory.prepare("SELECT COUNT(*) AS n FROM releases").get() as { n: number }).n;
  assert.equal(before - after, 1);
  assert.equal(releases, 1);
  console.log(`s25 compensation twice: reserved pairs ${before} before, ${reserved()} after; releases recorded ${releases}`);

  // a crash between the two writes must leave neither, or the retry would free another order's pair
  dbs.inventory.exec("UPDATE stock SET reserved = 2 WHERE product = 'p03'");
  dbs.inventory.prepare("INSERT INTO holds VALUES ('o-y', 'p03', 42, 1)").run();
  dbs.inventory.exec("CREATE TRIGGER crash BEFORE INSERT ON releases BEGIN SELECT RAISE(ABORT, 'crash'); END");
  assert.throws(() => releaseStockOnce(dbs.inventory, "o-y"), /crash/);
  assert.equal(reserved(), 2, "the crash undoes the stock change too");
  dbs.inventory.exec("DROP TRIGGER crash");
  assert.equal(releaseStockOnce(dbs.inventory, "o-y"), true);
  assert.equal(reserved(), 1, "the retry frees one pair, not two");
  console.log(`s25 crash inside the compensation: reserved pairs 2 before, ${reserved()} after the retry`);

  // the status names the current step, and a saga with no progress is alertable
  const minute = 60 * 1000;
  startSaga("s-stuck", "book-delivery", 0);
  startSaga("s-fresh", "reserve", 29 * minute);
  progressSaga("s-fresh", "book-delivery", 29 * minute + 1000);
  const stuck = stuckSagas(30 * minute, 30 * minute);
  assert.deepEqual(stuck, ["s-stuck"]); // the finished sagas above and the fresh one are not listed
  assert.equal(sagaStep("s-stuck"), "book-delivery");
  console.log(`s25 stuck: ${stuck[0]} after 30 min at step ${sagaStep(stuck[0]!)}; a fresh saga is not listed`);
  finishSaga("s-stuck", "canceled");
  assert.deepEqual(stuckSagas(30 * minute, 30 * minute), []);
}

// --- s26: choreography and orchestration
{
  const choreOk = runChoreography("ok");
  const choreFail = runChoreography("capture-fails");
  assert.deepEqual(choreOk.events, ["OrderPlaced", "StockReserved", "ShipmentBooked", "PaymentCaptured", "OrderConfirmed"]);
  assert.deepEqual(choreFail.events, ["OrderPlaced", "StockReserved", "ShipmentBooked", "PaymentFailed", "ShipmentCanceled", "StockReleased", "OrderCanceled"]);
  console.log(`s26 choreography ok: ${choreOk.events.join(" -> ")}; status ${choreOk.finalStatus}`);
  console.log(`s26 choreography capture-fails: ${choreFail.events.join(" -> ")}; status ${choreFail.finalStatus}`);

  const orchOk = runOrchestration("ok");
  const orchFail = runOrchestration("capture-fails");
  const state = (r: { finalStatus: string; stockDelta: number; deliveries: number; captures: number }) =>
    [r.finalStatus, r.stockDelta, r.deliveries, r.captures];
  assert.deepEqual(state(choreOk), ["confirmed", 1, 1, 1]);
  assert.deepEqual(state(choreFail), ["canceled", 0, 0, 0]);
  assert.deepEqual(state(orchOk), state(choreOk));
  assert.deepEqual(state(orchFail), state(choreFail));
  assert.deepEqual(orchOk.events, choreOk.events);
  assert.deepEqual(orchFail.events, choreFail.events);
  console.log(`s26 same final state: ok ${choreOk.finalStatus}/${orchOk.finalStatus}, capture-fails ${choreFail.finalStatus}/${orchFail.finalStatus}`);

  const where = flowLocations();
  assert.equal(where.choreography, 4);
  assert.equal(where.orchestration, 1);
  console.log(`s26 flow locations: choreography ${where.choreography}, orchestration ${where.orchestration}`);

  assert.deepEqual(findCycles(choreographySubscriptions()), []);
  const miswired = [...choreographySubscriptions(),
    { on: "PaymentCaptured", emit: "ShipmentBooked", service: "shipping" }];
  const cycles = findCycles(miswired);
  assert.equal(cycles.length, 1);
  assert.deepEqual(cycles[0], ["ShipmentBooked", "PaymentCaptured", "ShipmentBooked"]);
  console.log(`s26 miswired subscriptions: ${cycles.length} cycle`);
}

// --- s27: CQRS read model
{
  // break: the screen asks three services for each of the customer's five orders
  let served = 0;
  const base = fixtureServices();
  const counted: FanOutServices = {
    orders: { get: (id) => { served += 1; return base.orders.get(id); } },
    products: { name: (id) => { served += 1; return base.products.name(id); } },
    shipping: { status: (id) => { served += 1; return base.shipping.status(id); } },
  };
  const fan = myOrdersFanOut(counted, customerId("c01"));
  assert.equal(fan.rows.length, 5);
  assert.equal(fan.calls, 15);
  assert.equal(served, 15);
  console.log(`s27 fan-out: ${fan.rows.length} orders, ${fan.calls} calls`);

  // the write tables and the read model share one database
  const db = new DatabaseSync(":memory:");
  seedWriteModel(db);
  let queries = 0; // every statement the screen prepares goes through this counter
  const countingDb = new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare") return (sql: string) => { queries += 1; return target.prepare(sql); };
      const value = Reflect.get(target, prop) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const item: LineItem = { product: productRef("p07"), size: 42, quantity: 1, unitCents: 9000 };
  const events = [
    placed("o-1", "c01", [item], 9000, 1), placed("o-2", "c01", [item], 9000, 2),
    placed("o-3", "c01", [item], 9000, 3), placed("o-4", "c01", [item], 9000, 4),
    placed("o-5", "c01", [item], 9000, 5),
  ];
  for (const e of events) project(db, e);

  // break: right after placing, the write side has the new order but the projection has not caught up
  db.prepare("INSERT INTO orders VALUES ('o-6', 'c01', 'pending', 9000, 6)").run();
  const newEvents = [placed("o-6", "c01", [item], 9000, 6), captured("o-6", 9000, 7), confirmed("o-6", 8)];
  const lagging = myOrdersReadModel(db, customerId("c01"));
  assert.equal(lagging.length, 5);
  assert.ok(!lagging.some((r) => r.order === "o-6"));
  // fix: read your own writes by merging the app's own response from placing the order
  const merged = mergeOwnWrite(lagging, { order: "o-6", status: "pending", totalCents: 9000, customer: "c01", items: [item] });
  assert.equal(merged.length, 6);
  assert.equal(merged.at(-1)?.names, "Trail runner");
  console.log(`s27 read model: ${lagging.length} rows before the new order, ${merged.length} rows after merging the app's own response`);

  // fix: once the events are folded, the whole screen is one query, product names included
  for (const e of newEvents) project(db, e);
  queries = 0;
  const after = myOrdersReadModel(countingDb, customerId("c01"));
  assert.equal(queries, 1);
  assert.equal(after.length, 6);
  assert.ok(after.every((r) => r.names === "Trail runner"));
  console.log(`s27 read model query: ${queries} query per screen; ${after.length} rows after projection`);

  // a redelivered OrderPlaced leaves the row alone
  project(db, newEvents[0]!);
  assert.deepEqual(myOrdersReadModel(db, customerId("c01")), after);

  // fix: throw the projection away and replay the events; the rows come back the same
  events.push(...newEvents);
  const rebuiltCount = rebuild(db, events);
  const rebuilt = myOrdersReadModel(db, customerId("c01"));
  assert.equal(rebuiltCount, 6);
  assert.deepEqual(rebuilt, after);
  console.log(`s27 rebuild: ${after.length} rows before, ${rebuilt.length} rows after replay`);

  const tables = tablesOf(db);
  assert.deepEqual(tables, ["order_summary", "orders"]);
  console.log(`s27 same database: ${tables.join(", ")}`);

  // the status folded from the order's events, with no database, equals the status the projection holds
  const folded = foldOrder(events.filter((e) => "order" in e && e.order === "o-6"));
  const held = myOrdersReadModel(db, customerId("c01")).find((r) => r.order === "o-6")?.status;
  assert.equal(folded, "confirmed");
  assert.equal(held, "confirmed");
  console.log(`s27 foldOrder: ${folded}, the same status the projection holds`);

  // the payment column comes from PaymentCaptured and the parcel column from OrderShipped; nothing in
  // this track publishes OrderShipped yet, so the test hands the projection one
  const rowOf = () => myOrdersReadModel(db, customerId("c01")).find((r) => r.order === "o-6")!;
  const beforeShip = rowOf();
  assert.equal(beforeShip.payment, "captured");
  assert.equal(beforeShip.shipment, "none");
  const shippedEvent: ShopEvent = {
    id: eventId("e-o-6-shipped"), at: 9, correlationId: correlationId("r-o-6"), type: "OrderShipped",
    order: orderId("o-6"), shipment: shipmentId("sh-o-6"),
  };
  project(db, shippedEvent);
  const afterShip = rowOf();
  assert.equal(afterShip.payment, "captured");
  assert.equal(afterShip.shipment, "shipped");
  assert.equal(afterShip.status, "shipped");
  console.log(`s27 payment and parcel columns: before OrderShipped ${beforeShip.payment}/${beforeShip.shipment}, after ${afterShip.payment}/${afterShip.shipment}`);

  // out of order: a late OrderConfirmed does not undo shipped, and a PaymentCaptured that arrives
  // before its OrderPlaced is kept, not dropped
  project(db, confirmed("o-6", 10));
  assert.equal(rowOf().status, "shipped");
  assert.equal(foldOrder([...events, shippedEvent, confirmed("o-6", 10)].filter((e) => "order" in e && e.order === "o-6")), "shipped");
  project(db, captured("o-7", 9000, 11));
  assert.deepEqual(myOrdersReadModel(db, customerId("c02")), []); // no customer until OrderPlaced arrives
  project(db, placed("o-7", "c02", [item], 9000, 12));
  project(db, placed("o-7", "c02", [item], 9000, 12)); // redelivered
  const early = myOrdersReadModel(db, customerId("c02"));
  assert.equal(early.length, 1);
  assert.equal(early[0]!.payment, "captured");
  assert.equal(early[0]!.totalCents, 9000);
  assert.equal(early[0]!.names, "Trail runner");
  console.log(`s27 out of order: a late OrderConfirmed leaves o-6 ${rowOf().status}; PaymentCaptured before OrderPlaced leaves o-7 ${early[0]!.status}/${early[0]!.payment}`);
}

console.log("ok");
