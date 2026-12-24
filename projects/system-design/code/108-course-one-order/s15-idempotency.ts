// Step 15, idempotency and keys. A phone that loses the reply retries; without a key the shop makes
// a second order and charges the card twice. A client key stores the final response, answers
// "still-processing" while the first attempt runs, and forgets keys after a day. Consumers keep a
// processed-event-ID row with a unique constraint, written with the work they do.
import type { DatabaseSync } from "node:sqlite";
import { correlationId, customerId, idempotencyKey, orderId, productId } from "./contract.ts";
import type {
  CatalogPort, IdempotencyKey, InventoryPort, LineItem, OrderId, OrderLineRow, OrderRepository, OrderRequest,
  OrderRow, PlaceOrder, PlaceOrderResult, ProductId, ProductRow, ShopEvent,
} from "./contract.ts";
import { OrderCore } from "./order-core.ts";
import { PRODUCTS, STOCK } from "./shop.ts";

export const KEY_RETENTION_MS = 24 * 60 * 60 * 1000;

export function idempotencyTables(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS idem_keys (
      key TEXT PRIMARY KEY, status TEXT NOT NULL, response TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS processed_events (
      consumer TEXT NOT NULL, event TEXT NOT NULL, processed_at INTEGER NOT NULL,
      PRIMARY KEY (consumer, event));
    CREATE TABLE IF NOT EXISTS handled (event TEXT PRIMARY KEY, consumer TEXT NOT NULL);`);
}

export type IdempotentResult = PlaceOrderResult | { status: "still-processing" };

export interface IdempotencyOptions {
  nowMs?: number;
  interleave?: () => Promise<void>;
}

// One key, one intended order. The key row is claimed before the work starts, so a retry that
// arrives while the first attempt is running gets "still-processing" instead of a second order.
export async function placeOrderIdempotent(
  db: DatabaseSync,
  core: PlaceOrder,
  req: OrderRequest,
  key: IdempotencyKey,
  opts: IdempotencyOptions = {},
): Promise<IdempotentResult> {
  const row = db.prepare("SELECT status, response FROM idem_keys WHERE key = ?").get(key) as
    { status: "in-progress" | "done"; response: string | null } | undefined;
  if (row?.status === "done") return JSON.parse(row.response!) as PlaceOrderResult;
  if (row?.status === "in-progress") return { status: "still-processing" };

  db.prepare("INSERT INTO idem_keys VALUES (?, 'in-progress', NULL, ?)").run(key, opts.nowMs ?? 0);
  await opts.interleave?.();
  let result: PlaceOrderResult;
  try {
    result = await core.placeOrder(req, { correlationId: correlationId(`idem-${key}`), idempotencyKey: key });
  } catch (e) {
    db.prepare("DELETE FROM idem_keys WHERE key = ?").run(key); // a thrown error is not cached either
    throw e;
  }
  if (result.status === "rejected") {
    db.prepare("DELETE FROM idem_keys WHERE key = ?").run(key); // errors are not cached
  } else {
    db.prepare("UPDATE idem_keys SET status = 'done', response = ? WHERE key = ?")
      .run(JSON.stringify(result), key);
  }
  return result;
}

export function deleteKeysOlderThan(db: DatabaseSync, nowMs: number, retentionMs = KEY_RETENTION_MS): number {
  return Number(db.prepare("DELETE FROM idem_keys WHERE created_at < ?").run(nowMs - retentionMs).changes);
}

export interface ConsumeOptions {
  nowMs?: number;
  interleave?: () => Promise<void>;
}

type Handler = (event: ShopEvent) => void | Promise<void>;

// The broken version: check, wait for another delivery to check too, then insert. The gap lets the
// same event be handled twice when two workers race.
export async function consumeCheckThenInsert(
  db: DatabaseSync, consumer: string, event: ShopEvent, handler: Handler, opts: ConsumeOptions = {},
): Promise<boolean> {
  const seen = db.prepare("SELECT 1 FROM processed_events WHERE consumer = ? AND event = ?").get(consumer, event.id);
  if (seen) return false;
  await opts.interleave?.();
  await handler(event);
  try {
    db.prepare("INSERT INTO processed_events VALUES (?, ?, ?)").run(consumer, event.id, opts.nowMs ?? 0);
  } catch {
    // the second delivery lost the race, but its work already ran
  }
  return true;
}

// The fix: claim the event ID with a unique row inside the same transaction as the work. A second
// delivery cannot claim the same row, so its handler never runs.
export async function consumeOnce(
  db: DatabaseSync, consumer: string, event: ShopEvent, handler: Handler, opts: ConsumeOptions = {},
): Promise<boolean> {
  let claimed = false;
  db.exec("BEGIN");
  try {
    db.prepare("INSERT INTO processed_events VALUES (?, ?, ?)").run(consumer, event.id, opts.nowMs ?? 0);
    claimed = true;
    await opts.interleave?.();
    await handler(event);
    db.exec("COMMIT");
    return true;
  } catch (e) {
    db.exec("ROLLBACK");
    if (!claimed && e instanceof Error && /UNIQUE|constraint/i.test(e.message)) return false;
    throw e;
  }
}

// A small order core wired to memory adapters, so the test can fail an order on purpose and retry
// it with the same key without involving a database in the rules.
export function memoryCore() {
  const orders = new Map<OrderId, { order: OrderRow; lines: OrderLineRow[] }>();
  let n = 0, rejectOnce = false;
  const repository: OrderRepository = {
    async save(order, lines) { orders.set(order.id, { order, lines }); },
    async get(id) { return orders.get(id) ?? null; },
  };
  const catalog: CatalogPort = {
    async product(id: ProductId): Promise<ProductRow | null> {
      const p = PRODUCTS.find((x) => x.id === id);
      return p ? { ...p, sizes: [...p.sizes] } : null;
    },
  };
  const inventory: InventoryPort = {
    async available(p: ProductId, size: number) {
      return STOCK.find((s) => s.product === p && s.size === size)?.onHand ?? 0;
    },
    async reserve(_order: OrderId, _items: LineItem[]) { return true; },
    async release(_order: OrderId) { /* nothing held in memory */ },
  };
  const core = new OrderCore({
    orders: repository, catalog, inventory, clock: () => 0,
    newOrderId: () => orderId(`o-${String(++n).padStart(4, "0")}`),
  });
  const wrapped: PlaceOrder = {
    async placeOrder(req, ctx) {
      if (rejectOnce) { rejectOnce = false; return { status: "rejected", reason: "temporary refusal" }; }
      return core.placeOrder(req, ctx);
    },
  };
  return {
    core: wrapped,
    orderCount: () => orders.size,
    failNext: () => { rejectOnce = true; },
    orderRow: () => [...orders.values()][0]?.order,
  };
}

export const sampleRequest: OrderRequest = {
  customer: customerId("c01"),
  items: [{ product: productId("p07"), size: 42, quantity: 1 }],
};
