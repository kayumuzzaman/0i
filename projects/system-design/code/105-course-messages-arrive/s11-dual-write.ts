// Step 11, the dual-write problem. Saving an order and publishing its event are two writes to two
// systems. Whichever order we choose, a crash between the two leaves them disagreeing. A retry
// buffer in memory dies with the process, and swapping the steps publishes an email for an order
// that was never saved. The fix comes in step 12.
import type { DatabaseSync } from "node:sqlite";
import { correlationId, eventId, orderId } from "./contract.ts";
import type { EventOf, OrderRequest, ShopEvent } from "./contract.ts";
import { PRODUCTS } from "./shop.ts";
import type { Broker } from "./world.ts";

export function orderTables(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, customer TEXT NOT NULL, status TEXT NOT NULL,
    total_cents INTEGER NOT NULL, created_at INTEGER NOT NULL)`);
}

export function orderRows(db: DatabaseSync): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number }).n;
}

// The event is made from the request and the seed catalog, the same facts the order row records.
export function placedEvent(req: OrderRequest, seq = 1): EventOf<"OrderPlaced"> {
  const items = req.items.map((i) => {
    const p = PRODUCTS.find((x) => x.id === i.product);
    if (!p) throw new Error(`no product ${i.product}`);
    return { product: p.id, size: i.size, quantity: i.quantity, unitCents: p.priceCents };
  });
  const totalCents = items.reduce((n, i) => n + i.quantity * i.unitCents, 0);
  return {
    id: eventId(`e-${String(seq).padStart(4, "0")}`), at: 0,
    correlationId: correlationId(`dual-${seq}`), type: "OrderPlaced",
    // the id is derived from the request number so both writes name the same order
    order: orderId(`o-${String(seq).padStart(4, "0")}`), customer: req.customer, items, totalCents,
  };
}

function saveRow(db: DatabaseSync, event: ShopEvent): void {
  if (event.type !== "OrderPlaced") throw new Error("only OrderPlaced is written here");
  db.prepare("INSERT OR REPLACE INTO orders VALUES (?, ?, 'pending', ?, 0)")
    .run(event.order, event.customer, event.totalCents);
}

// A retry buffer that lives in this process. It is the "retry in memory" fix: it works until the
// process dies, and then the pending event is gone with it.
const memory: ShopEvent[] = [];

export function pendingMemoryRetries(): number {
  return memory.length;
}

// What a crash does to anything held only in memory: it disappears with the process.
export function simulateProcessDeath(): void {
  memory.length = 0;
}

export function flushMemoryRetries(broker: Broker): number {
  let sent = 0;
  while (memory.length > 0) {
    broker.publish("orders", memory.shift()!);
    sent += 1;
  }
  return sent;
}

// The two writes, in one of three orders. `crashAt: "between"` throws at the named point, as a
// process dying between the database commit and the broker call would. In the memory-retry order
// the event is already waiting in the retry buffer when that happens.
export function placeOrderDualWrite(
  db: DatabaseSync,
  broker: Broker,
  req: OrderRequest,
  order: "db-first" | "publish-first" | "memory-retry",
  crashAt?: "between",
): void {
  const event = placedEvent(req);
  if (order === "publish-first") {
    broker.publish("orders", event);
    if (crashAt === "between") throw new Error("crash between the two writes");
    saveRow(db, event);
    return;
  }
  saveRow(db, event);
  if (order === "memory-retry") memory.push(event);
  if (crashAt === "between") throw new Error("crash between the two writes");
  if (order === "memory-retry") flushMemoryRetries(broker);
  else broker.publish("orders", event);
}
