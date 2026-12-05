// Step 12, the transactional outbox. The order row and the event row go into one database
// transaction, so a crash before commit leaves neither and a crash after commit leaves both. A relay
// publishes unsent rows and marks them sent afterwards. That is at-least-once: a crash between the
// publish and the mark makes the next relay publish the same event again.
import type { DatabaseSync } from "node:sqlite";
import type { OrderRequest, RequestContext, ShopEvent } from "./contract.ts";
import { placedEvent } from "./s11-dual-write.ts";
import type { Broker } from "./world.ts";

export function outboxTables(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, customer TEXT NOT NULL, status TEXT NOT NULL,
      total_cents INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, payload TEXT NOT NULL,
      created_at INTEGER NOT NULL, published_at INTEGER);`);
}

export function outboxRows(db: DatabaseSync): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM outbox").get() as { n: number }).n;
}

export function unsentRows(db: DatabaseSync): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE published_at IS NULL").get() as { n: number }).n;
}

export interface OutboxOptions {
  nowMs?: number;
  seq?: number;
  crashAt?: "after-commit" | "in-transaction";
}

// One transaction, two rows in the order's own database. No broker call happens inside it.
export function placeOrderWithOutbox(db: DatabaseSync, req: OrderRequest, ctx: RequestContext, opts: OutboxOptions = {}): void {
  const seq = opts.seq ?? 1;
  const event: ShopEvent = { ...placedEvent(req, seq), correlationId: ctx.correlationId };
  const now = opts.nowMs ?? 0;
  db.exec("BEGIN");
  try {
    db.prepare("INSERT INTO orders VALUES (?, ?, 'pending', ?, ?)")
      .run(event.order, event.customer, event.totalCents, now);
    db.prepare("INSERT INTO outbox VALUES (?, ?, ?, ?, NULL)")
      .run(event.id, event.type, JSON.stringify(event), now);
    if (opts.crashAt === "in-transaction") throw new Error("crash inside the transaction");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  if (opts.crashAt === "after-commit") throw new Error("crash after commit");
}

export interface RelayOptions {
  nowMs?: number;
  crashAfterPublish?: boolean;
}

// Publish a batch of unsent rows, then mark them sent. The mark is a separate write on purpose: a
// crash between the two is the duplicate the at-least-once guarantee allows.
export function relay(db: DatabaseSync, broker: Broker, batchSize: number, opts: RelayOptions = {}): number {
  const rows = db.prepare("SELECT id, payload FROM outbox WHERE published_at IS NULL ORDER BY created_at, id LIMIT ?")
    .all(batchSize) as { id: string; payload: string }[];
  let sent = 0;
  for (const row of rows) {
    broker.publish("orders", JSON.parse(row.payload) as ShopEvent);
    sent += 1;
    if (opts.crashAfterPublish && sent === 1) throw new Error("crash after publish, before marking sent");
    db.prepare("UPDATE outbox SET published_at = ? WHERE id = ?").run(opts.nowMs ?? 0, row.id);
  }
  return sent;
}

// The age of the oldest row that has not been published, or 0 when the relay is caught up. This is
// the number to alert on: a relay process that is up but stuck is invisible to a liveness check.
export function oldestUnsentAgeMs(db: DatabaseSync, nowMs: number): number {
  const row = db.prepare("SELECT MIN(created_at) AS oldest FROM outbox WHERE published_at IS NULL").get() as
    { oldest: number | null };
  return row.oldest === null ? 0 : nowMs - row.oldest;
}

// Old published rows have done their job. Keeping them forever grows the table without benefit.
export function deletePublishedBefore(db: DatabaseSync, ms: number): number {
  return Number(db.prepare("DELETE FROM outbox WHERE published_at IS NOT NULL AND published_at < ?").run(ms).changes);
}
