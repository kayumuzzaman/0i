// Step 25, the saga. Four services own four databases, so no transaction spans an order. Each step
// is a local transaction, and each undo is a new recorded step. The card hold was placed at
// checkout; the saga reserves, books delivery, then captures, so the hardest step to reverse is last.
import { DatabaseSync } from "node:sqlite";

export type SagaScenario = "ok" | "capture-fails" | "booking-fails";
export interface SagaOptions { captureEarly?: boolean; startedAtMs?: number }
export interface SagaResult {
  history: string[];
  finalStatus: string;
  stockDelta: number;
  captures: number;
  refunds: number;
}

export interface SagaDbs {
  orders: DatabaseSync;
  inventory: DatabaseSync;
  shipping: DatabaseSync;
  payments: DatabaseSync;
}

// One in-memory database per service, as the video's four services each own their data.
export function makeSagaDbs(): SagaDbs {
  const orders = new DatabaseSync(":memory:");
  orders.exec(`CREATE TABLE orders (id TEXT PRIMARY KEY, status TEXT NOT NULL, current_step TEXT NOT NULL,
    customer TEXT NOT NULL)`);
  const inventory = new DatabaseSync(":memory:");
  inventory.exec(`CREATE TABLE stock (product TEXT NOT NULL, size INTEGER NOT NULL, on_hand INTEGER NOT NULL,
    reserved INTEGER NOT NULL, PRIMARY KEY (product, size));
    CREATE TABLE holds (order_id TEXT PRIMARY KEY, product TEXT NOT NULL, size INTEGER NOT NULL, quantity INTEGER NOT NULL);
    CREATE TABLE releases (order_id TEXT PRIMARY KEY);
    INSERT INTO stock VALUES ('p03', 42, 3, 0)`);
  const shipping = new DatabaseSync(":memory:");
  shipping.exec(`CREATE TABLE deliveries (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, canceled INTEGER NOT NULL DEFAULT 0)`);
  const payments = new DatabaseSync(":memory:");
  payments.exec(`CREATE TABLE payments (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, state TEXT NOT NULL,
    amount_cents INTEGER NOT NULL);
    CREATE TABLE captures (order_id TEXT PRIMARY KEY);
    CREATE TABLE refunds (order_id TEXT PRIMARY KEY)`);
  return { orders, inventory, shipping, payments };
}

// --- the ledger that answers "where is this order stuck?" and powers the stuck-saga alert
interface LedgerRow { step: string; status: string; lastProgressMs: number }
const ledger = new Map<string, LedgerRow>();

export function resetLedger(): void { ledger.clear(); }
export function startSaga(id: string, step: string, atMs: number): void {
  ledger.set(id, { step, status: "running", lastProgressMs: atMs });
}
export function progressSaga(id: string, step: string, atMs: number): void {
  const row = ledger.get(id);
  if (row !== undefined && row.status === "running") ledger.set(id, { step, status: "running", lastProgressMs: atMs });
}
export function finishSaga(id: string, status: string): void {
  const row = ledger.get(id);
  if (row !== undefined) ledger.set(id, { ...row, status });
}
export function sagaStep(id: string): string | undefined { return ledger.get(id)?.step; }
export function sagaStatus(id: string): string | undefined { return ledger.get(id)?.status; }

// A saga with no progress for longer than the threshold is a candidate for an alert.
export function stuckSagas(nowMs: number, olderThanMs: number): string[] {
  return [...ledger]
    .filter(([, row]) => row.status === "running" && nowMs - row.lastProgressMs >= olderThanMs)
    .map(([id]) => id);
}

// All of fn's writes, or none of them. A savepoint starts a transaction, and inside one that is
// already open (step 28 calls releaseStockOnce from its consumer's transaction) it nests.
function atomically<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("SAVEPOINT step");
  try {
    const result = fn();
    db.exec("RELEASE step");
    return result;
  } catch (e) {
    db.exec("ROLLBACK TO step; RELEASE step");
    throw e;
  }
}

// A compensation is a new step. The releases table gives it an idempotency key: applying it twice
// releases the pair once, which is what a retry after a lost reply needs. The key and the stock
// change commit together, so a crash between them cannot make the retry release a second pair.
export function releaseStockOnce(db: DatabaseSync, order: string): boolean {
  return atomically(db, () => {
    if (db.prepare("SELECT 1 FROM releases WHERE order_id = ?").get(order) !== undefined) return false;
    db.prepare("INSERT INTO releases VALUES (?)").run(order);
    const hold = db.prepare("SELECT product, size, quantity FROM holds WHERE order_id = ?").get(order) as
      { product: string; size: number; quantity: number } | undefined;
    if (hold !== undefined) {
      db.prepare("UPDATE stock SET reserved = reserved - ? WHERE product = ? AND size = ?")
        .run(hold.quantity, hold.product, hold.size);
    }
    return true;
  });
}

export function runSaga(scenario: SagaScenario, opts: SagaOptions = {}): SagaResult {
  const db = makeSagaDbs();
  const history: string[] = [];
  const order = "o-saga-1";
  const started = opts.startedAtMs ?? 0;
  const at = (ms: number) => started + ms;

  // 1. the order is saved as pending. Its current step is recorded, so the status names that step.
  db.orders.prepare("INSERT INTO orders VALUES (?, ?, ?, ?)").run(order, "pending", "reserve", "c01");
  startSaga(order, "reserve", at(0));
  history.push("pending");
  // The card hold was placed at checkout, before the saga began; no money has been captured yet.
  db.payments.prepare("INSERT INTO payments VALUES (?, ?, ?, ?)").run("pay-saga-1", order, "authorized", 7500);

  // 2. inventory reserves the pair in its own database.
  atomically(db.inventory, () => {
    db.inventory.prepare("UPDATE stock SET reserved = reserved + 1 WHERE product = 'p03' AND size = 42").run();
    db.inventory.prepare("INSERT INTO holds VALUES (?, ?, ?, ?)").run(order, "p03", 42, 1);
  });
  db.orders.prepare("UPDATE orders SET current_step = ? WHERE id = ?").run("book-delivery", order);
  progressSaga(order, "book-delivery", at(5));
  history.push("reserve");

  const capture = (): void => {
    db.payments.prepare("INSERT OR IGNORE INTO captures VALUES (?)").run(order);
    db.payments.prepare("UPDATE payments SET state = 'captured' WHERE order_id = ?").run(order);
    history.push("capture");
  };
  const refund = (): void => {
    db.payments.prepare("INSERT OR IGNORE INTO refunds VALUES (?)").run(order);
    db.payments.prepare("UPDATE payments SET state = 'refunded' WHERE order_id = ?").run(order);
    history.push("refund");
  };
  const undo = (captured: boolean, booked: boolean): SagaResult => {
    if (captured) refund();
    if (booked) {
      db.shipping.prepare("UPDATE deliveries SET canceled = 1 WHERE order_id = ?").run(order);
      history.push("cancel-delivery");
    }
    releaseStockOnce(db.inventory, order);
    history.push("release");
    db.orders.prepare("UPDATE orders SET status = 'canceled', current_step = 'cancel' WHERE id = ?").run(order);
    history.push("cancel");
    progressSaga(order, "cancel", at(30));
    finishSaga(order, "canceled");
    return result();
  };
  const result = (): SagaResult => {
    const stock = db.inventory.prepare("SELECT COALESCE(SUM(reserved), 0) AS n FROM stock").get() as { n: number };
    const cap = db.payments.prepare("SELECT COUNT(*) AS n FROM captures").get() as { n: number };
    const ref = db.payments.prepare("SELECT COUNT(*) AS n FROM refunds").get() as { n: number };
    const status = (db.orders.prepare("SELECT status FROM orders WHERE id = ?").get(order) as { status: string }).status;
    return { history, finalStatus: status, stockDelta: stock.n, captures: cap.n, refunds: ref.n };
  };

  let capturedEarly = false;
  if (opts.captureEarly === true) {
    capture(); // the mistake: money is taken before the delivery is booked
    capturedEarly = true;
    db.orders.prepare("UPDATE orders SET current_step = ? WHERE id = ?").run("book-delivery", order);
  }

  // 3. shipping books a delivery. This fails before any capture in the safe order.
  let booked = false;
  if (scenario === "booking-fails") {
    history.push("booking-failed");
    return undo(capturedEarly, booked);
  }
  db.shipping.prepare("INSERT INTO deliveries VALUES (?, ?, 0)").run("shp-saga-1", order);
  booked = true;
  history.push("book-delivery");
  db.orders.prepare("UPDATE orders SET current_step = ? WHERE id = ?").run("capture", order);
  progressSaga(order, "capture", at(10));

  // 4. capture last, so the step that is slow, costly and visible to reverse comes after the rest.
  if (!capturedEarly) {
    if (scenario === "capture-fails") {
      history.push("capture-failed");
      return undo(false, booked);
    }
    capture();
  }
  db.orders.prepare("UPDATE orders SET status = 'confirmed', current_step = 'confirmed' WHERE id = ?").run(order);
  history.push("confirmed");
  progressSaga(order, "confirmed", at(15));
  finishSaga(order, "confirmed");
  return result();
}
