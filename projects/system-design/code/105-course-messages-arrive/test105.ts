import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { correlationId, customerId, eventId, idempotencyKey, orderId, productId } from "./contract.ts";
import type { OrderId, OrderRequest, PlaceOrder, ShopEvent } from "./contract.ts";
import { Sim } from "./sim.ts";
import { Broker, EmailSender, PaymentCompany } from "./world.ts";
import { VIDEO_NUMBERS } from "./shop.ts";
import { orderRows, orderTables, placeOrderDualWrite, pendingMemoryRetries, simulateProcessDeath } from "./s11-dual-write.ts";
import {
  deletePublishedBefore, oldestUnsentAgeMs, outboxRows, outboxTables, placeOrderWithOutbox, relay, unsentRows,
} from "./s12-outbox.ts";
import { sale } from "./s13-load-leveling.ts";
import { drain, WorkQueue } from "./s14-competing-consumers.ts";
import type { WorkItem } from "./s14-competing-consumers.ts";
import {
  consumeCheckThenInsert, consumeOnce, deleteKeysOlderThan, idempotencyTables, memoryCore, placeOrderIdempotent,
  sampleRequest,
} from "./s15-idempotency.ts";
import {
  consumeWithDlq, DLQ_RETENTION_DAYS, Dlq, FifoQueue, MAIN_QUEUE_RETENTION_DAYS, NonRetryableError,
  PROCESSED_ID_RETENTION_DAYS, replay,
} from "./s16-dlq.ts";

// Start a run, let virtual time play out, then return whatever the promise produced.
async function play<T>(sim: Sim, fn: () => Promise<T>): Promise<T> {
  const result = fn();
  await sim.run();
  return result;
}

const ctx = { correlationId: correlationId("r105") };
const request = (): OrderRequest => ({
  customer: customerId("c01"),
  items: [{ product: productId("p07"), size: 42, quantity: 1 }],
});
const workers = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `w${i + 1}` }));
const inversionCount = (seen: string[]) => {
  let n = 0;
  for (const order of new Set(seen.map((s) => s.split(":")[1]))) {
    const mine = seen.filter((s) => s.endsWith(`:${order}`));
    if (mine.indexOf(`OrderCanceled:${order}`) < mine.indexOf(`OrderPlaced:${order}`)) n += 1;
  }
  return n;
};

// --- s11: the dual write and the three fixes that fail
{
  const fresh = () => {
    const sim = new Sim(11);
    const broker = new Broker(sim);
    const mail = new EmailSender(sim);
    broker.subscribe("orders", (e) => {
      if (e.type === "OrderPlaced") void mail.send(e.customer, "order-received", e.order);
    });
    const db = new DatabaseSync(":memory:");
    orderTables(db);
    return { sim, broker, mail, db };
  };

  const a = fresh();
  assert.throws(() => placeOrderDualWrite(a.db, a.broker, request(), "db-first", "between"), /crash/);
  await a.sim.run();
  assert.equal(orderRows(a.db), 1);
  assert.equal(a.broker.published, 0);
  assert.equal(a.mail.sent.length, 0);
  console.log(`s11 db-first, crash between: order rows ${orderRows(a.db)}, events ${a.broker.published}, emails ${a.mail.sent.length}`);

  const b = fresh();
  assert.throws(() => placeOrderDualWrite(b.db, b.broker, request(), "publish-first", "between"), /crash/);
  await b.sim.run();
  assert.equal(orderRows(b.db), 0);
  assert.equal(b.broker.published, 1);
  assert.equal(b.mail.sent.length, 1);
  console.log(`s11 publish-first, crash between: order rows ${orderRows(b.db)}, events ${b.broker.published}, emails ${b.mail.sent.length}`);

  const c = fresh();
  assert.throws(() => placeOrderDualWrite(c.db, c.broker, request(), "memory-retry", "between"), /crash/);
  await c.sim.run();
  assert.equal(orderRows(c.db), 1);
  assert.equal(c.broker.published, 0);
  assert.equal(pendingMemoryRetries(), 1); // the retry is waiting in memory, so far
  const waiting = pendingMemoryRetries();
  simulateProcessDeath();
  assert.equal(pendingMemoryRetries(), 0);
  console.log(`s11 memory-retry, crash between: order rows ${orderRows(c.db)}, events ${c.broker.published}, retries in memory ${waiting}, after the process dies ${pendingMemoryRetries()}`);

  const d = fresh();
  placeOrderDualWrite(d.db, d.broker, request(), "db-first");
  await d.sim.run();
  assert.equal(orderRows(d.db), 1);
  assert.equal(d.broker.published, 1);
  assert.equal(d.mail.sent.length, 1);
  console.log(`s11 no crash: order rows ${orderRows(d.db)}, events ${d.broker.published}, emails ${d.mail.sent.length}`);
}

// --- s12: outbox, relay, duplicates, staleness and cleanup
{
  const fresh = () => {
    const sim = new Sim(12);
    const broker = new Broker(sim);
    const db = new DatabaseSync(":memory:");
    outboxTables(db);
    return { sim, broker, db };
  };

  const a = fresh();
  assert.throws(() => placeOrderWithOutbox(a.db, request(), ctx, { crashAt: "after-commit", seq: 1 }), /after commit/);
  assert.equal(outboxRows(a.db), 1);
  assert.equal(unsentRows(a.db), 1);
  const sentA = relay(a.db, a.broker, 10);
  await a.sim.run();
  assert.equal(sentA, 1);
  assert.equal(a.broker.published, 1);
  assert.equal(unsentRows(a.db), 0);
  assert.equal(orderRows(a.db), 1);
  console.log(`s12 crash after commit, after relay: order rows ${orderRows(a.db)}, events ${a.broker.published}, outbox unsent ${unsentRows(a.db)}`);

  const b = fresh();
  assert.throws(() => placeOrderWithOutbox(b.db, request(), ctx, { crashAt: "in-transaction", seq: 1 }), /inside the transaction/);
  assert.equal(orderRows(b.db), 0);
  assert.equal(outboxRows(b.db), 0);
  console.log(`s12 crash inside transaction: order rows ${orderRows(b.db)}, outbox rows ${outboxRows(b.db)}`);

  const c = fresh();
  placeOrderWithOutbox(c.db, request(), ctx, { seq: 1 });
  assert.throws(() => relay(c.db, c.broker, 10, { crashAfterPublish: true }), /after publish/);
  assert.equal(unsentRows(c.db), 1);
  const again = relay(c.db, c.broker, 10);
  await c.sim.run();
  assert.equal(again, 1);
  assert.equal(c.broker.published, 2);
  assert.equal(unsentRows(c.db), 0);
  console.log(`s12 crash after publish before mark: event published ${c.broker.published} times, outbox unsent ${unsentRows(c.db)}`);

  const d = fresh();
  placeOrderWithOutbox(d.db, request(), ctx, { nowMs: 0, seq: 1 });
  const age = oldestUnsentAgeMs(d.db, 60_000);
  assert.equal(age, 60_000);
  console.log(`s12 relay stopped 60000 ms: oldest unsent row age ${age} ms`);
  relay(d.db, d.broker, 10, { nowMs: 1000 });
  const removed = deletePublishedBefore(d.db, 2000);
  assert.equal(removed, 1);
  assert.equal(outboxRows(d.db), 0);
  console.log(`s12 clean up published rows older than 2000 ms: removed ${removed}, outbox rows ${outboxRows(d.db)}`);

  const e = fresh();
  for (let n = 1; n <= 3; n += 1) placeOrderWithOutbox(e.db, request(), ctx, { seq: n });
  const publishedIds: string[] = [];
  e.broker.subscribe("orders", (event) => { publishedIds.push(event.id); });
  const firstBatch = relay(e.db, e.broker, 2);
  const afterFirst = unsentRows(e.db);
  console.log(`s12 relay batch of 2 over 3 rows: published ${firstBatch}, still unsent ${afterFirst}`);
  assert.equal(firstBatch, 2);
  assert.equal(afterFirst, 1);
  const secondBatch = relay(e.db, e.broker, 2);
  await e.sim.run();
  assert.equal(secondBatch, 1);
  assert.equal(unsentRows(e.db), 0);
  assert.deepEqual(publishedIds, ["e-0001", "e-0002", "e-0003"]);
  console.log(`s12 relay publishes unsent rows in id order: ${publishedIds.join(", ")}`);
}

// --- s13: leveling the sale spike
{
  const direct = await sale("direct", 13);
  console.log(`s13 direct: rejected ${direct.rejected}, processed ${direct.processed}, peak depth ${direct.peakDepth}, drained at ${direct.drainedAtMs} ms`);
  assert.equal(direct.rejected, 5000);
  assert.equal(direct.processed, 5000);
  assert.equal(direct.peakDepth, 0);
  assert.equal(direct.drainedAtMs, 299_940);

  const queued = await sale("queue", 13);
  console.log(`s13 queue: rejected ${queued.rejected}, processed ${queued.processed}, peak depth ${queued.peakDepth}, drained at ${queued.drainedAtMs} ms`);
  assert.equal(queued.rejected, 0);
  assert.equal(queued.processed, VIDEO_NUMBERS.saleOrders);
  assert.equal(queued.drainedAtMs, 600_000);
  assert.equal(queued.peakDepth, 5001);

  const down = await sale("queue", 13, { consumerDownMs: 120_000 });
  const accepted = VIDEO_NUMBERS.saleOrders - down.rejected;
  console.log(`s13 consumer down 120000 ms: accepted ${accepted}, drained at ${down.drainedAtMs} ms`);
  assert.equal(accepted, queued.processed);
  assert.equal(down.processed, VIDEO_NUMBERS.saleOrders);
  assert.equal(down.drainedAtMs, 720_000);
}

// --- s14: competing consumers, visibility, order, duplicates and a cap
{
  const items = (n: number): WorkItem[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, type: "Pack" }));
  const timing = async (n: number) => {
    const sim = new Sim(140 + n);
    const q = new WorkQueue(sim);
    for (const m of items(100)) q.send(m);
    return play(sim, () => drain(workers(n), { queue: q, sim, visibilityMs: 1000, processMs: 10 }));
  };
  const one = await timing(1);
  const five = await timing(5);
  console.log(`s14 one worker: ${one.processed} messages drained in ${one.drainedAtMs} ms`);
  console.log(`s14 five workers: ${five.processed} messages drained in ${five.drainedAtMs} ms, under a quarter of one worker`);
  assert.equal(one.processed, 100);
  assert.equal(one.drainedAtMs, 1000);
  assert.equal(five.processed, 100);
  assert.equal(five.drainedAtMs, 200);
  assert.ok(five.drainedAtMs < one.drainedAtMs / 4);

  const crashSim = new Sim(142);
  const crashQ = new WorkQueue(crashSim);
  for (const m of items(10)) crashQ.send(m);
  const crashed = await play(crashSim, () => drain(workers(2), {
    queue: crashQ, sim: crashSim, visibilityMs: 20, processMs: 5, crashOn: "m3",
  }));
  console.log(`s14 worker crash mid-message: ${crashed.lost} messages lost, ${crashed.duplicates} redelivered, ${crashed.processed} processed`);
  assert.equal(crashed.lost, 0);
  assert.equal(crashed.duplicates, 1);
  assert.equal(crashed.processed, 10);

  const race = async (grouped: boolean) => {
    const sim = new Sim(grouped ? 144 : 143);
    const q = new WorkQueue(sim);
    for (let n = 1; n <= 5; n += 1) {
      const placed: WorkItem = { id: `p${n}`, type: "OrderPlaced", order: `o${n}` };
      const canceled: WorkItem = { id: `c${n}`, type: "OrderCanceled", order: `o${n}` };
      q.send(placed, grouped ? placed.order : undefined);
      q.send(canceled, grouped ? canceled.order : undefined);
    }
    const seen: string[] = [];
    const result = await play(sim, () => drain(workers(5), {
      queue: q, sim, visibilityMs: 1000,
      handler: async (m) => { await sim.sleep(m.type === "OrderPlaced" ? 30 : 5); },
      onProcess: (m) => { seen.push(`${m.type}:${m.order}`); },
    }));
    return { result, inversions: inversionCount(seen) };
  };
  const loose = await race(false);
  const grouped = await race(true);
  console.log(`s14 five workers without a group key: ${loose.inversions} orders released stock before reserving it`);
  console.log(`s14 five workers grouped by order: ${grouped.inversions} orders released stock before reserving it`);
  assert.equal(loose.inversions, 5);
  assert.ok(loose.inversions > 0);
  assert.equal(grouped.inversions, 0);
  assert.equal(grouped.result.processed, 10);

  const slowSim = new Sim(145);
  const slowQ = new WorkQueue(slowSim);
  slowQ.send({ id: "slow-1", type: "Pack" });
  const slow = await play(slowSim, () => drain(workers(2), {
    queue: slowQ, sim: slowSim, visibilityMs: 5, slowWorker: "w1", slowMs: 20,
  }));
  console.log(`s14 slow worker past its visibility timeout: ${slow.duplicates} duplicate processed, ${slow.processed} deliveries total`);
  assert.equal(slow.duplicates, 1);
  assert.equal(slow.processed, 2);

  const scaleSim = new Sim(146);
  const scaleQ = new WorkQueue(scaleSim);
  for (const m of items(30)) scaleQ.send(m);
  const scaled = await play(scaleSim, () => drain(workers(5), {
    queue: scaleQ, sim: scaleSim, visibilityMs: 100, processMs: 10,
    scaleByDepth: true, scaleThreshold: 2, maxWorkers: 3,
  }));
  console.log(`s14 autoscale by depth: peak ${scaled.peakWorkers} workers, cap 3, ${scaled.lost} messages lost`);
  assert.equal(scaled.peakWorkers, 3);
  assert.ok(scaled.peakWorkers <= 3);
  assert.equal(scaled.lost, 0);
  assert.equal(scaled.processed, 30);
}

// --- s15: client keys and processed-event IDs
{
  const paySim = new Sim(151);
  const pay = new PaymentCompany(paySim);
  const { core, orderCount } = memoryCore();
  const charge = async (o: OrderId, k: string) => play(paySim, () => pay.authorize({
    order: o, customer: customerId("c01"), amountCents: 9000, idempotencyKey: idempotencyKey(k),
  }));
  const first = await core.placeOrder(sampleRequest, ctx);
  const second = await core.placeOrder(sampleRequest, ctx);
  assert.equal(first.status, "received");
  assert.equal(second.status, "received");
  if (first.status !== "received" || second.status !== "received") throw new Error("unreachable");
  await charge(first.order, "charge-1");
  await charge(second.order, "charge-2");
  const charges = pay.charges(first.order) + pay.charges(second.order);
  console.log(`s15 no key, lost reply then retry: ${orderCount()} orders, ${charges} charges`);
  assert.equal(orderCount(), 2);
  assert.equal(charges, 2);

  const keyedDb = new DatabaseSync(":memory:");
  idempotencyTables(keyedDb);
  const keyed = memoryCore();
  const sim2 = new Sim(152);
  const pay2 = new PaymentCompany(sim2);
  const key = idempotencyKey("checkout-1");
  const a = await placeOrderIdempotent(keyedDb, keyed.core, sampleRequest, key);
  if (a.status !== "received") throw new Error("unreachable");
  const holdRequest = { order: a.order, customer: customerId("c01"), amountCents: 9000, idempotencyKey: key };
  await play(sim2, () => pay2.authorize(holdRequest));
  // the lost reply: the phone retries both calls with the same keys
  const b = await placeOrderIdempotent(keyedDb, keyed.core, sampleRequest, key);
  await play(sim2, () => pay2.authorize(holdRequest));
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(keyed.orderCount(), 1);
  assert.equal(pay2.charges(a.order), 1);
  console.log(`s15 with key, both calls retried: ${keyed.orderCount()} order, ${pay2.charges(a.order)} charge, same body ${JSON.stringify(b)}`);
  await play(sim2, () => pay2.authorize({ ...holdRequest, idempotencyKey: idempotencyKey("checkout-1-retry") }));
  assert.equal(pay2.charges(a.order), 2);
  console.log(`s15 same retry under a fresh payment key: ${pay2.charges(a.order)} charges`);

  const busyDb = new DatabaseSync(":memory:");
  idempotencyTables(busyDb);
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const busy = memoryCore();
  const inFlight = placeOrderIdempotent(busyDb, busy.core, sampleRequest, idempotencyKey("busy-1"), { interleave: () => gate });
  const during = await placeOrderIdempotent(busyDb, busy.core, sampleRequest, idempotencyKey("busy-1"));
  assert.deepEqual(during, { status: "still-processing" });
  release();
  const completed = await inFlight;
  assert.equal(completed.status, "received");
  console.log(`s15 retry while in progress: ${during.status}, first attempt then ${completed.status}`);

  const retryDb = new DatabaseSync(":memory:");
  idempotencyTables(retryDb);
  const flaky = memoryCore();
  flaky.failNext();
  const failed = await placeOrderIdempotent(retryDb, flaky.core, sampleRequest, idempotencyKey("retry-1"));
  assert.equal(failed.status, "rejected");
  const retried = await placeOrderIdempotent(retryDb, flaky.core, sampleRequest, idempotencyKey("retry-1"));
  assert.equal(retried.status, "received");
  assert.equal(flaky.orderCount(), 1);
  console.log(`s15 failed result not stored: first ${failed.status}, retry ${retried.status}, ${flaky.orderCount()} order`);

  const crashDb = new DatabaseSync(":memory:");
  idempotencyTables(crashDb);
  const crashy = memoryCore();
  let crashOnce = true;
  const crashing: PlaceOrder = {
    async placeOrder(req, c) {
      if (crashOnce) { crashOnce = false; throw new Error("checkout crashed"); }
      return crashy.core.placeOrder(req, c);
    },
  };
  await assert.rejects(placeOrderIdempotent(crashDb, crashing, sampleRequest, idempotencyKey("crash-1")), /checkout crashed/);
  const afterCrash = await placeOrderIdempotent(crashDb, crashing, sampleRequest, idempotencyKey("crash-1"));
  assert.equal(afterCrash.status, "received");
  assert.equal(crashy.orderCount(), 1);
  console.log(`s15 thrown error not stored: first call threw, retry ${afterCrash.status}, ${crashy.orderCount()} order`);

  const event: ShopEvent = {
    id: eventId("e15"), at: 0, correlationId: correlationId("r15"), type: "OrderPlaced",
    order: orderId("o15"), customer: customerId("c01"),
    items: [{ product: productId("p07"), size: 42, quantity: 1, unitCents: 9000 }], totalCents: 9000,
  };
  const raceDb = new DatabaseSync(":memory:");
  idempotencyTables(raceDb);
  let checked = 0;
  let open = () => {};
  const gap = new Promise<void>((resolve) => { open = resolve; });
  let handled = 0;
  const handler = async () => { handled += 1; };
  const interleaved = () => { checked += 1; if (checked === 2) open(); return gap; };
  await Promise.all([
    consumeCheckThenInsert(raceDb, "inventory", event, handler, { interleave: interleaved }),
    consumeCheckThenInsert(raceDb, "inventory", event, handler, { interleave: interleaved }),
  ]);
  assert.equal(handled, 2);
  console.log(`s15 check then insert, two interleaved deliveries: handled ${handled} times`);

  const uniqueDb = new DatabaseSync(":memory:");
  idempotencyTables(uniqueDb);
  let uniqueHandled = 0;
  const firstClaim = await consumeOnce(uniqueDb, "inventory", event, () => { uniqueHandled += 1; });
  const secondClaim = await consumeOnce(uniqueDb, "inventory", event, () => { uniqueHandled += 1; });
  assert.deepEqual([firstClaim, secondClaim], [true, false]);
  assert.equal(uniqueHandled, 1);
  console.log(`s15 unique (consumer, event) row: handled ${uniqueHandled} time, second delivery skipped`);

  const keyDb = new DatabaseSync(":memory:");
  idempotencyTables(keyDb);
  keyDb.prepare("INSERT INTO idem_keys VALUES ('old', 'done', '{}', 0)").run();
  keyDb.prepare("INSERT INTO idem_keys VALUES ('new', 'done', '{}', 10000)").run();
  const beforeKeys = (keyDb.prepare("SELECT COUNT(*) AS n FROM idem_keys").get() as { n: number }).n;
  const removedKeys = deleteKeysOlderThan(keyDb, 86_400_001);
  assert.equal(removedKeys, 1);
  console.log(`s15 keys older than 24 h removed: ${removedKeys} of ${beforeKeys}`);
}

// --- s16: poison messages, the dead-letter queue and replay
{
  const broken: WorkItem = { id: "poison", type: "ReserveStock", order: "o1", product: "p99" };
  const healthy: WorkItem = { id: "next", type: "ReserveStock", order: "o2", product: "p07" };
  const failOnBroken = (m: WorkItem) => {
    if (m.product === "p99") throw new Error("no such product p99");
  };

  const noCapSim = new Sim(161);
  const noCapQ = new FifoQueue();
  const noCapDlq = new Dlq();
  noCapQ.send(broken);
  noCapQ.send(healthy);
  const at: number[] = [];
  const noCap = await play(noCapSim, () => consumeWithDlq(noCapQ, failOnBroken, {
    maxDeliveries: Infinity, dlq: noCapDlq, sim: noCapSim, backoffMs: 1000, maxLoops: 13,
    onProcess: (_m, ms) => at.push(ms),
  }));
  assert.equal(noCap.processed, 1);
  assert.equal(noCap.retries, 12);
  assert.equal(at[0], 12_000);
  assert.equal(noCapDlq.depth(), 0);
  console.log(`s16 no cap: ${noCap.retries} retries of p99 delayed the next order by ${at[0]} ms`);

  const capSim = new Sim(162);
  const capQ = new FifoQueue();
  const capDlq = new Dlq();
  capQ.send(broken);
  capQ.send(healthy);
  const alerts: number[] = [];
  const capAt: number[] = [];
  const capped = await play(capSim, () => consumeWithDlq(capQ, failOnBroken, {
    maxDeliveries: VIDEO_NUMBERS.maxDeliveries, dlq: capDlq, sim: capSim, backoffMs: 1000,
    onAlert: (depth) => alerts.push(depth), onProcess: (_m, ms) => capAt.push(ms),
  }));
  assert.equal(capped.processed, 1);
  assert.equal(capDlq.depth(), 1);
  assert.equal(capDlq.entries[0]!.attempts, 5);
  assert.equal(capDlq.entries[0]!.error, "no such product p99");
  assert.equal(capAt[0], 4000);
  console.log(`s16 cap 5: p99 moved to the DLQ after ${capDlq.entries[0]!.attempts} deliveries with its error, next order processed at ${capAt[0]} ms`);
  console.log(`s16 alert: dlq depth 0 to 1 raised ${alerts.length} alert`);
  assert.equal(alerts.length, 1);
  assert.equal(capDlq.isAlerting(), true);

  const kindSim = new Sim(163);
  const kindQ = new FifoQueue();
  const kindDlq = new Dlq();
  kindQ.send({ id: "broken-id", type: "ReserveStock", order: "o3", product: "p99" });
  kindQ.send({ id: "timeout", type: "Pack", order: "o4", product: "p07" });
  let timeouts = 0;
  const byKind = await play(kindSim, () => consumeWithDlq(kindQ, (m) => {
    if (m.id === "broken-id") throw new NonRetryableError("no such product p99");
    if (m.id === "timeout" && timeouts++ === 0) throw new Error("timeout");
  }, { maxDeliveries: 5, dlq: kindDlq, sim: kindSim }));
  assert.equal(kindDlq.depth(), 1);
  assert.equal(kindDlq.entries[0]!.attempts, 1);
  assert.equal(byKind.retries, 1);
  assert.equal(byKind.processed, 1);
  console.log(`s16 non-retryable broken ID: ${kindDlq.entries[0]!.attempts} delivery then DLQ; timeout: ${byKind.retries} retry then processed`);

  const replayQ = new FifoQueue();
  const replayed: string[] = [];
  const result = await replay(capDlq, replayQ, {
    handler: (m) => { replayed.push(m.product!); },
    nowMs: 5000,
    fix: (m) => ({ ...m, product: "p07" }),
  });
  assert.equal(result.applied, 1);
  assert.equal(capDlq.depth(), 0);
  assert.deepEqual(replayed, ["p07"]);
  console.log(`s16 replay after fixing the data: applied ${result.applied}, dlq depth ${capDlq.depth()}, product p07`);

  assert.ok(PROCESSED_ID_RETENTION_DAYS > DLQ_RETENTION_DAYS);
  assert.ok(DLQ_RETENTION_DAYS > MAIN_QUEUE_RETENTION_DAYS);
  console.log(`s16 retention: processed IDs ${PROCESSED_ID_RETENTION_DAYS} d > DLQ ${DLQ_RETENTION_DAYS} d > main queue ${MAIN_QUEUE_RETENTION_DAYS} d`);

  const staleDlq = new Dlq();
  staleDlq.entries.push({ message: broken, error: "no such product p99", attempts: 5, at: 0 });
  const staleQ = new FifoQueue();
  const flags: string[] = [];
  const stale = await replay(staleDlq, staleQ, {
    handler: () => { throw new Error("should not run"); },
    nowMs: 10_000,
    processedIds: new Set(["o1:ReserveStock"]),
    onFlag: (_m, reason) => flags.push(reason),
  });
  assert.equal(stale.applied, 0);
  assert.equal(stale.flagged, 1);
  assert.equal(staleDlq.depth(), 1);
  console.log(`s16 replay when a newer event of the same type for the order was processed: flagged ${stale.flagged}, applied ${stale.applied}`);
}

console.log("ok");
