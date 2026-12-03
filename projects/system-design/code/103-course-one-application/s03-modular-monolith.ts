// Step 3, modular monolith. One app, one database, one deploy, but inside it each module owns its
// own tables, and other modules reach them only by calling the module's functions. Each module
// keeps its SQL in one object, so the SQL a module declares is exactly the SQL it runs, and
// checkBorders can read it for tables that belong to someone else.
import type { DatabaseSync } from "node:sqlite";
import { correlationId, customerId, idempotencyKey, orderId, productId } from "./contract.ts";
import type {
  CatalogPort, CustomerId, EmailTemplate, InventoryPort, LineItem, OrderId, OrderLineRow, OrderRepository, OrderRequest,
  OrderRow, OrderStatus, PaymentPort, PaymentResult, PlaceOrderResult, ProductId,
} from "./contract.ts";
import { OrderCore } from "./order-core.ts";
import { PRODUCTS, STOCK } from "./shop.ts";

export type ModuleName = "catalog" | "inventory" | "orders" | "payments" | "shipping" | "notifications";
export interface Module { name: ModuleName; tables: string[]; sql: string[] }

// Every table a module's SQL touches that another module owns, as "orders → inventory_stock".
export function checkBorders(modules: Module[]): string[] {
  const owner = new Map<string, ModuleName>();
  for (const m of modules) for (const t of m.tables) owner.set(t, m.name);
  const found: string[] = [];
  for (const m of modules) {
    for (const sql of m.sql) {
      for (const word of sql.match(/[a-z_][a-z0-9_]*/g) ?? []) {
        const o = owner.get(word);
        const violation = `${m.name} → ${word}`;
        if (o !== undefined && o !== m.name && !found.includes(violation)) found.push(violation);
      }
    }
  }
  return found;
}

// --- each module's SQL

const CATALOG = {
  create: "CREATE TABLE catalog_products (id TEXT PRIMARY KEY, name TEXT NOT NULL, price_cents INTEGER NOT NULL, sizes TEXT NOT NULL)",
  seed: "INSERT INTO catalog_products VALUES (?, ?, ?, ?)",
  product: "SELECT id, name, price_cents, sizes FROM catalog_products WHERE id = ?",
};

const INVENTORY = {
  createStock: "CREATE TABLE inventory_stock (product TEXT NOT NULL, size INTEGER NOT NULL, on_hand INTEGER NOT NULL, reserved INTEGER NOT NULL, PRIMARY KEY (product, size))",
  createHolds: "CREATE TABLE inventory_holds (order_id TEXT NOT NULL, product TEXT NOT NULL, size INTEGER NOT NULL, quantity INTEGER NOT NULL)",
  seed: "INSERT INTO inventory_stock VALUES (?, ?, ?, 0)",
  available: "SELECT on_hand - reserved AS n FROM inventory_stock WHERE product = ? AND size = ?",
  hold: "UPDATE inventory_stock SET reserved = reserved + ? WHERE product = ? AND size = ? AND on_hand - reserved >= ?",
  record: "INSERT INTO inventory_holds VALUES (?, ?, ?, ?)",
  held: "SELECT product, size, quantity FROM inventory_holds WHERE order_id = ?",
  unhold: "UPDATE inventory_stock SET reserved = reserved - ? WHERE product = ? AND size = ?",
  forget: "DELETE FROM inventory_holds WHERE order_id = ?",
};

const ORDERS = {
  createOrders: "CREATE TABLE orders (id TEXT PRIMARY KEY, customer TEXT NOT NULL, status TEXT NOT NULL, total_cents INTEGER NOT NULL, created_at INTEGER NOT NULL)",
  createLines: "CREATE TABLE orders_lines (order_id TEXT NOT NULL, product TEXT NOT NULL, size INTEGER NOT NULL, quantity INTEGER NOT NULL, unit_cents INTEGER NOT NULL)",
  upsert: `INSERT INTO orders VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET customer = excluded.customer,
    status = excluded.status, total_cents = excluded.total_cents, created_at = excluded.created_at`,
  clearLines: "DELETE FROM orders_lines WHERE order_id = ?",
  addLine: "INSERT INTO orders_lines VALUES (?, ?, ?, ?, ?)",
  get: "SELECT id, customer, status, total_cents, created_at FROM orders WHERE id = ?",
  lines: "SELECT product, size, quantity, unit_cents FROM orders_lines WHERE order_id = ? ORDER BY rowid",
  setStatus: "UPDATE orders SET status = ? WHERE id = ?",
};

const PAYMENTS = {
  create: "CREATE TABLE payments_charges (order_id TEXT PRIMARY KEY, payment_id TEXT NOT NULL, amount_cents INTEGER NOT NULL)",
  record: "INSERT INTO payments_charges VALUES (?, ?, ?)",
};

const SHIPPING = {
  create: "CREATE TABLE shipping_requests (order_id TEXT PRIMARY KEY)",
  request: "INSERT INTO shipping_requests VALUES (?)",
};

const NOTIFICATIONS = {
  create: "CREATE TABLE notifications_emails (id INTEGER PRIMARY KEY AUTOINCREMENT, customer TEXT NOT NULL, template TEXT NOT NULL, order_id TEXT NOT NULL)",
  queue: "INSERT INTO notifications_emails (customer, template, order_id) VALUES (?, ?, ?)",
};

const defineModule = (name: ModuleName, tables: string[], sql: Record<string, string>): Module => ({ name, tables, sql: Object.values(sql) });

function createTablesAndSeed(db: DatabaseSync): void {
  for (const sql of [CATALOG.create, INVENTORY.createStock, INVENTORY.createHolds, ORDERS.createOrders, ORDERS.createLines]) db.exec(sql);
  for (const p of PRODUCTS) db.prepare(CATALOG.seed).run(p.id, p.name, p.priceCents, JSON.stringify(p.sizes));
  for (const s of STOCK) db.prepare(INVENTORY.seed).run(s.product, s.size, s.onHand);
}

// --- the simple version: one big lump where the order code reaches into every table it needs

const MUD_ORDERS = {
  product: "SELECT name, price_cents, sizes FROM catalog_products WHERE id = ?",
  stock: "SELECT on_hand - reserved AS n FROM inventory_stock WHERE product = ? AND size = ?",
  reserve: "UPDATE inventory_stock SET reserved = reserved + ? WHERE product = ? AND size = ?",
  insert: "INSERT INTO orders VALUES (?, ?, 'pending', ?, 0)",
  addLine: ORDERS.addLine,
};

export function createBallOfMud(db: DatabaseSync): { placeOrder(req: OrderRequest): Promise<PlaceOrderResult>; modules: Module[] } {
  createTablesAndSeed(db);
  let n = 0;
  return {
    modules: [
      defineModule("catalog", ["catalog_products"], { create: CATALOG.create, seed: CATALOG.seed }),
      defineModule("inventory", ["inventory_stock"], { create: INVENTORY.createStock, seed: INVENTORY.seed }),
      defineModule("orders", ["orders", "orders_lines"], MUD_ORDERS),
    ],
    async placeOrder(req) {
      if (req.items.length === 0) return { status: "rejected", reason: "an order needs at least one item" };
      let total = 0;
      for (const item of req.items) {
        const p = db.prepare(MUD_ORDERS.product).get(item.product) as { name: string; price_cents: number; sizes: string } | undefined;
        if (!p || !JSON.parse(p.sizes).includes(item.size)) return { status: "rejected", reason: `no ${item.product} in size ${item.size}` };
        const { n: available } = db.prepare(MUD_ORDERS.stock).get(item.product, item.size) as { n: number };
        if (available < item.quantity) return { status: "rejected", reason: `only ${available} left of ${p.name} in size ${item.size}` };
        total += item.quantity * p.price_cents;
      }
      const id = `o-${String(++n).padStart(4, "0")}`;
      db.prepare(MUD_ORDERS.insert).run(id, req.customer, total);
      for (const item of req.items) {
        const { price_cents } = db.prepare(MUD_ORDERS.product).get(item.product) as { price_cents: number };
        db.prepare(MUD_ORDERS.addLine).run(id, item.product, item.size, item.quantity, price_cents);
        db.prepare(MUD_ORDERS.reserve).run(item.quantity, item.product, item.size);
      }
      return { status: "received", order: orderId(id), totalCents: total };
    },
  };
}

// --- the fix: modules with borders, calling each other's functions, in one transaction

export function createModularMonolith(db: DatabaseSync, payments: PaymentPort): { placeOrder(req: OrderRequest): Promise<PlaceOrderResult>; modules: Module[] } {
  createTablesAndSeed(db);
  for (const sql of [PAYMENTS.create, SHIPPING.create, NOTIFICATIONS.create]) db.exec(sql);

  const catalog: CatalogPort = {
    async product(id: ProductId) {
      const p = db.prepare(CATALOG.product).get(id) as { id: string; name: string; price_cents: number; sizes: string } | undefined;
      return p ? { id: productId(p.id), name: p.name, priceCents: p.price_cents, sizes: JSON.parse(p.sizes) } : null;
    },
  };

  const inventory: InventoryPort = {
    async available(product, size) {
      const row = db.prepare(INVENTORY.available).get(product, size) as { n: number } | undefined;
      return row?.n ?? 0;
    },
    // all or nothing; the caller's transaction undoes a partial hold
    async reserve(order: OrderId, items: LineItem[]) {
      for (const i of items) {
        if (db.prepare(INVENTORY.hold).run(i.quantity, i.product, i.size, i.quantity).changes === 0) return false;
        db.prepare(INVENTORY.record).run(order, i.product, i.size, i.quantity);
      }
      return true;
    },
    async release(order: OrderId) {
      for (const h of db.prepare(INVENTORY.held).all(order) as { product: string; size: number; quantity: number }[]) {
        db.prepare(INVENTORY.unhold).run(h.quantity, h.product, h.size);
      }
      db.prepare(INVENTORY.forget).run(order);
    },
  };

  const orders: OrderRepository & { setStatus(id: OrderId, s: OrderStatus): void } = {
    async save(o: OrderRow, lines: OrderLineRow[]) {
      db.prepare(ORDERS.upsert).run(o.id, o.customer, o.status, o.totalCents, o.createdAt);
      db.prepare(ORDERS.clearLines).run(o.id);
      for (const l of lines) db.prepare(ORDERS.addLine).run(l.order, l.product, l.size, l.quantity, l.unitCents);
    },
    async get(id: OrderId) {
      const o = db.prepare(ORDERS.get).get(id) as { id: string; customer: string; status: OrderStatus; total_cents: number; created_at: number } | undefined;
      if (!o) return null;
      const lines = db.prepare(ORDERS.lines).all(id) as { product: string; size: number; quantity: number; unit_cents: number }[];
      return {
        order: { id: orderId(o.id), customer: customerId(o.customer), status: o.status, totalCents: o.total_cents, createdAt: o.created_at },
        lines: lines.map((l) => ({ order: orderId(o.id), product: productId(l.product), size: l.size, quantity: l.quantity, unitCents: l.unit_cents })),
      };
    },
    setStatus(id, s) {
      db.prepare(ORDERS.setStatus).run(s, id);
    },
  };

  // the card hold still leaves the process: it is a call to the payment company
  const paymentsModule = {
    async hold(order: OrderId, customer: CustomerId, amountCents: number): Promise<PaymentResult> {
      const result = await payments.authorize({ order, customer, amountCents, idempotencyKey: idempotencyKey(`${order}:authorize`) });
      if (result.status === "authorized") db.prepare(PAYMENTS.record).run(order, result.payment, amountCents);
      return result;
    },
  };
  const shipping = { requestPacking: (order: OrderId) => void db.prepare(SHIPPING.request).run(order) };
  // the email is queued here and sent by a mailer later, outside the transaction
  const notifications = {
    queueEmail: (to: CustomerId, template: EmailTemplate, order: OrderId) => void db.prepare(NOTIFICATIONS.queue).run(to, template, order),
  };

  let ids = 0;
  const core = new OrderCore({ orders, catalog, inventory, clock: () => 0, newOrderId: () => orderId(`o-${String(++ids).padStart(4, "0")}`) });

  async function placeOrderNow(req: OrderRequest): Promise<PlaceOrderResult> {
    db.exec("BEGIN");
    try {
      const placed = await core.placeOrder(req, { correlationId: correlationId(`mono-${ids + 1}`) });
      const fail = (reason: string): PlaceOrderResult => {
        db.exec("ROLLBACK");
        return { status: "rejected", reason };
      };
      if (placed.status === "rejected") return fail(placed.reason);
      const { lines } = (await orders.get(placed.order))!;
      if (!(await inventory.reserve(placed.order, lines))) return fail("out of stock");
      const held = await paymentsModule.hold(placed.order, req.customer, placed.totalCents);
      if (held.status === "declined") return fail(held.reason);
      orders.setStatus(placed.order, "confirmed");
      shipping.requestPacking(placed.order);
      notifications.queueEmail(req.customer, "order-confirmed", placed.order);
      db.exec("COMMIT");
      return placed;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }

  // one database connection runs one transaction at a time, so orders wait their turn
  let turn: Promise<unknown> = Promise.resolve();
  return {
    modules: [
      defineModule("catalog", ["catalog_products"], CATALOG),
      defineModule("inventory", ["inventory_stock", "inventory_holds"], INVENTORY),
      defineModule("orders", ["orders", "orders_lines"], ORDERS),
      defineModule("payments", ["payments_charges"], PAYMENTS),
      defineModule("shipping", ["shipping_requests"], SHIPPING),
      defineModule("notifications", ["notifications_emails"], NOTIFICATIONS),
    ],
    placeOrder(req) {
      const result = turn.then(() => placeOrderNow(req));
      turn = result.catch(() => {});
      return result;
    },
  };
}
