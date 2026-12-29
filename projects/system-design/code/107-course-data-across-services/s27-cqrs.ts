// Step 27, CQRS without a second database. "My orders" needs each order from the order service, the
// product name from catalog and the parcel status from shipping. Asking each service for each order
// fans out; a projection keeps one row per order for this one screen, in a table beside the write
// tables in the same SQLite database. Event sourcing is optional: a rebuild replays the same events.
import type { DatabaseSync } from "node:sqlite";
import { PRODUCTS } from "./shop.ts";
import {
  correlationId, customerId, eventId, orderId, paymentId, productId,
} from "./contract.ts";
import type { CustomerId, LineItem, OrderStatus, OrderSummaryRow, ShopEvent } from "./contract.ts";

// --- the expensive screen: three calls for each of the five orders
export const MY_ORDERS: Record<string, string[]> = {
  c01: ["o-1", "o-2", "o-3", "o-4", "o-5"],
  c02: ["o-6"],
};

export interface FanOutRow {
  order: string;
  customer: string;
  product: string;
  name: string;
  totalCents: number;
  shipment: string;
}
export interface FanOutServices {
  orders: { get(order: string): { customer: string; product: string; totalCents: number } };
  products: { name(product: string): string };
  shipping: { status(order: string): string };
}

export function myOrdersFanOut(services: FanOutServices, customer: CustomerId):
  { rows: FanOutRow[]; calls: number } {
  let calls = 0;
  const ask = <T>(call: () => T): T => { calls += 1; return call(); };
  const rows: FanOutRow[] = [];
  for (const id of MY_ORDERS[customer] ?? []) {
    const order = ask(() => services.orders.get(id)); // the order service
    const name = ask(() => services.products.name(order.product)); // the catalog service
    const shipment = ask(() => services.shipping.status(id)); // the shipping service
    rows.push({ order: id, customer: order.customer, product: order.product, name, totalCents: order.totalCents, shipment });
  }
  return { rows, calls };
}

// The same tables a write model needs, plus the projection, all in one in-memory database.
export function seedWriteModel(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE orders (id TEXT PRIMARY KEY, customer TEXT NOT NULL, status TEXT NOT NULL,
      total_cents INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE order_summary (order_id TEXT PRIMARY KEY, customer TEXT NOT NULL, status TEXT NOT NULL,
      total_cents INTEGER NOT NULL, item_count INTEGER NOT NULL, names TEXT NOT NULL, payment TEXT NOT NULL,
      shipment TEXT NOT NULL, updated_at INTEGER NOT NULL);
  `);
}

// The screen's row: the contract's OrderSummaryRow plus the product names the screen shows.
export interface MyOrdersRow extends OrderSummaryRow { names: string }

const SUMMARY_COLUMNS = "order_id, customer, status, total_cents, item_count, names, payment, shipment, updated_at";
type SummaryRecord = {
  order_id: string; customer: string; status: OrderStatus; total_cents: number; item_count: number; names: string;
  payment: OrderSummaryRow["payment"]; shipment: OrderSummaryRow["shipment"]; updated_at: number;
};
const toRow = (r: SummaryRecord): MyOrdersRow => ({
  order: orderId(r.order_id), customer: customerId(r.customer), status: r.status,
  totalCents: r.total_cents, itemCount: r.item_count, names: r.names, payment: r.payment,
  shipment: r.shipment, updatedAt: r.updated_at,
});

const readRow = (db: DatabaseSync, order: string): MyOrdersRow | undefined => {
  const r = db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM order_summary WHERE order_id = ?`).get(order) as
    SummaryRecord | undefined;
  return r === undefined ? undefined : toRow(r);
};

// The video's OrderPlaced carries the product names. Ours names each item by product id, so the
// projection looks the names up once, when it folds the event, and the screen never calls catalog.
const namesOf = (items: LineItem[]): string =>
  items.map((i) => PRODUCTS.find((p) => p.id === i.product)?.name ?? i.product).join(", ");

// Each column only moves forward, so an event that is redelivered or arrives late cannot move a row back.
const STATUS_RANK: Record<OrderStatus, number> = { pending: 0, confirmed: 1, shipped: 2, canceled: 3 };
const PAYMENT_RANK: Record<OrderSummaryRow["payment"], number> = { none: 0, authorized: 1, captured: 2, refunded: 3 };
const forward = <T extends string>(rank: Record<T, number>, now: T, next: T): T => (rank[next] > rank[now] ? next : now);

// One projection step: fold an event into the one row kept for this order.
export function project(db: DatabaseSync, e: ShopEvent): void {
  if (!("order" in e)) return; // PriceChanged has no order
  const before = readRow(db, e.order);
  const status = forward(STATUS_RANK, before?.status ?? "pending",
    e.type === "OrderCanceled" || e.type === "RefundIssued" ? "canceled"
      : e.type === "OrderShipped" ? "shipped"
        : e.type === "OrderConfirmed" ? "confirmed"
          : "pending");
  const payment = forward(PAYMENT_RANK, before?.payment ?? "none",
    e.type === "PaymentAuthorized" ? "authorized"
      : e.type === "PaymentCaptured" ? "captured"
        : e.type === "RefundIssued" ? "refunded"
          : "none");
  const shipment: OrderSummaryRow["shipment"] = e.type === "OrderShipped" ? "shipped" : (before?.shipment ?? "none");

  if (e.type === "OrderPlaced") {
    // fills in a row that earlier events started; a redelivered OrderPlaced leaves a filled row alone
    db.prepare(`INSERT INTO order_summary VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (order_id) DO UPDATE SET customer = excluded.customer, total_cents = excluded.total_cents,
        item_count = excluded.item_count, names = excluded.names WHERE order_summary.customer = ''`)
      .run(e.order, e.customer, "pending", e.totalCents, e.items.length, namesOf(e.items), "none", "none", e.at);
    return;
  }
  // Payment publishes apart from orders, so its event can arrive before OrderPlaced. It starts the row
  // instead of being dropped, and OrderPlaced fills in the customer, the total and the names.
  db.prepare(`INSERT INTO order_summary VALUES (?, '', ?, 0, 0, '', ?, ?, ?)
    ON CONFLICT (order_id) DO UPDATE SET status = excluded.status, payment = excluded.payment,
      shipment = excluded.shipment, updated_at = MAX(updated_at, excluded.updated_at)`)
    .run(e.order, status, payment, shipment, e.at);
}

// One query for the whole screen, whatever the number of orders.
export function myOrdersReadModel(db: DatabaseSync, customer: CustomerId): MyOrdersRow[] {
  const rows = db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM order_summary WHERE customer = ?
    ORDER BY updated_at, order_id`).all(customer) as SummaryRecord[];
  return rows.map(toRow);
}

// Read your own writes: the app already holds its new order's response, so merge it while the
// projection catches up instead of showing a screen that omits the order the customer just placed.
export interface OwnOrder { order: string; status: OrderStatus; totalCents: number; customer: string; items: LineItem[] }
export function mergeOwnWrite(rows: MyOrdersRow[], own: OwnOrder): MyOrdersRow[] {
  if (rows.some((r) => r.order === own.order)) return rows;
  return [...rows, {
    order: orderId(own.order), customer: customerId(own.customer), status: own.status, totalCents: own.totalCents,
    itemCount: own.items.length, names: namesOf(own.items), payment: "none", shipment: "none",
    updatedAt: Number.MAX_SAFE_INTEGER,
  }];
}

// Rebuild by replaying events over an empty projection: the rows come back the same.
export function rebuild(db: DatabaseSync, events: ShopEvent[]): number {
  db.exec("DELETE FROM order_summary");
  for (const e of events) project(db, e);
  return (db.prepare("SELECT COUNT(*) AS n FROM order_summary").get() as { n: number }).n;
}

// The same folding rule, without a database: useful for checking the projection against its source.
export function foldOrder(events: ShopEvent[]): OrderStatus {
  let status: OrderStatus = "pending";
  for (const e of events) {
    if (!("order" in e)) continue;
    if (e.type === "OrderConfirmed") status = forward(STATUS_RANK, status, "confirmed");
    else if (e.type === "OrderShipped") status = forward(STATUS_RANK, status, "shipped");
    else if (e.type === "OrderCanceled" || e.type === "RefundIssued") status = "canceled";
  }
  return status;
}

// --- event constructors for the test
export function placed(order: string, customer: string, items: LineItem[], totalCents: number, at: number): ShopEvent {
  return {
    id: eventId(`e-${order}-placed`), at, correlationId: correlationId(`r-${order}`), type: "OrderPlaced",
    order: orderId(order), customer: customerId(customer), items, totalCents,
  };
}
export function captured(order: string, amountCents: number, at: number): ShopEvent {
  return {
    id: eventId(`e-${order}-captured`), at, correlationId: correlationId(`r-${order}`), type: "PaymentCaptured",
    order: orderId(order), payment: paymentId(`pay-${order}`), amountCents,
  };
}
export function confirmed(order: string, at: number): ShopEvent {
  return {
    id: eventId(`e-${order}-confirmed`), at, correlationId: correlationId(`r-${order}`), type: "OrderConfirmed",
    order: orderId(order),
  };
}

// Fixture services for the fan-out: catalog names and shipping status come from separate services.
export function fixtureServices(): FanOutServices {
  return {
    orders: { get: (id) => ({ customer: "c01", product: id === "o-3" ? "p03" : "p01", totalCents: 7500 }) },
    products: { name: (id) => PRODUCTS.find((p) => p.id === id)?.name ?? id },
    shipping: { status: (id) => (id === "o-2" ? "shipped" : "none") },
  };
}

export function tablesOf(db: DatabaseSync): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
    .map((r) => r.name);
}

export const productRef = (id: string) => productId(id);
