// Step 2, ports and adapters. The order core names what it needs (output ports such as
// OrderRepository) and what it offers (the input port PlaceOrder). Adapters plug technologies in:
// an in-memory store and SQLite on one side, REST and GraphQL on the other.
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { correlationId, customerId, idempotencyKey, orderId, productId } from "./contract.ts";
import type {
  CatalogPort, CustomerId, InventoryPort, LineItem, OrderId, OrderLineRow, OrderRepository, OrderRequest, OrderRow,
  OrderStatus, PlaceOrder, ProductId, ProductRow, RequestContext,
} from "./contract.ts";
import { PRODUCTS, STOCK } from "./shop.ts";

// --- output adapters

export class InMemoryOrders implements OrderRepository {
  #rows = new Map<OrderId, { order: OrderRow; lines: OrderLineRow[] }>();

  async save(order: OrderRow, lines: OrderLineRow[]): Promise<void> {
    this.#rows.set(order.id, structuredClone({ order, lines }));
  }

  async get(id: OrderId): Promise<{ order: OrderRow; lines: OrderLineRow[] } | null> {
    const row = this.#rows.get(id);
    return row ? structuredClone(row) : null;
  }
}

export class SqliteOrders implements OrderRepository {
  #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY, customer TEXT NOT NULL, status TEXT NOT NULL,
        total_cents INTEGER NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS order_lines (
        order_id TEXT NOT NULL REFERENCES orders(id), product TEXT NOT NULL, size INTEGER NOT NULL,
        quantity INTEGER NOT NULL, unit_cents INTEGER NOT NULL);
    `);
  }

  // a savepoint, not BEGIN, so a save also works inside a caller's transaction
  async save(order: OrderRow, lines: OrderLineRow[]): Promise<void> {
    const db = this.#db;
    db.exec("SAVEPOINT save_order");
    try {
      db.prepare(`INSERT INTO orders (id, customer, status, total_cents, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET customer = excluded.customer, status = excluded.status,
        total_cents = excluded.total_cents, created_at = excluded.created_at`)
        .run(order.id, order.customer, order.status, order.totalCents, order.createdAt);
      db.prepare("DELETE FROM order_lines WHERE order_id = ?").run(order.id);
      const insert = db.prepare("INSERT INTO order_lines (order_id, product, size, quantity, unit_cents) VALUES (?, ?, ?, ?, ?)");
      for (const l of lines) insert.run(l.order, l.product, l.size, l.quantity, l.unitCents);
      db.exec("RELEASE save_order");
    } catch (e) {
      db.exec("ROLLBACK TO save_order");
      db.exec("RELEASE save_order");
      throw e;
    }
  }

  async get(id: OrderId): Promise<{ order: OrderRow; lines: OrderLineRow[] } | null> {
    const o = this.#db.prepare("SELECT id, customer, status, total_cents, created_at FROM orders WHERE id = ?").get(id) as
      { id: string; customer: string; status: OrderStatus; total_cents: number; created_at: number } | undefined;
    if (!o) return null;
    const lines = this.#db.prepare("SELECT product, size, quantity, unit_cents FROM order_lines WHERE order_id = ? ORDER BY rowid").all(id) as
      { product: string; size: number; quantity: number; unit_cents: number }[];
    return {
      order: { id: orderId(o.id), customer: o.customer as CustomerId, status: o.status, totalCents: o.total_cents, createdAt: o.created_at },
      lines: lines.map((l) => ({ order: orderId(o.id), product: productId(l.product), size: l.size, quantity: l.quantity, unitCents: l.unit_cents })),
    };
  }
}

export class SeedCatalog implements CatalogPort {
  async product(id: ProductId): Promise<ProductRow | null> {
    const p = PRODUCTS.find((x) => x.id === id);
    return p ? { ...p, sizes: [...p.sizes] } : null;
  }
}

// Stock from shop.ts, kept in memory. Reserving holds pairs for an order; releasing gives them back.
export class SeedInventory implements InventoryPort {
  #stock = new Map(STOCK.map((r) => [`${r.product}/${r.size}`, { onHand: r.onHand, reserved: r.reserved }]));
  #held = new Map<OrderId, LineItem[]>();

  async available(product: ProductId, size: number): Promise<number> {
    const row = this.#stock.get(`${product}/${size}`);
    return row ? row.onHand - row.reserved : 0;
  }

  // all or nothing; reserving the same order again changes nothing
  async reserve(order: OrderId, items: LineItem[]): Promise<boolean> {
    if (this.#held.has(order)) return true;
    const wanted = new Map<string, number>();
    for (const i of items) wanted.set(`${i.product}/${i.size}`, (wanted.get(`${i.product}/${i.size}`) ?? 0) + i.quantity);
    for (const [key, n] of wanted) {
      const row = this.#stock.get(key);
      if (!row || row.onHand - row.reserved < n) return false;
    }
    for (const [key, n] of wanted) this.#stock.get(key)!.reserved += n;
    this.#held.set(order, items);
    return true;
  }

  async release(order: OrderId): Promise<void> {
    for (const i of this.#held.get(order) ?? []) this.#stock.get(`${i.product}/${i.size}`)!.reserved -= i.quantity;
    this.#held.delete(order);
  }
}

// --- input adapters

// Turns a parsed JSON value into an OrderRequest, or says what is wrong with it.
export function toOrderRequest(x: unknown): OrderRequest | string {
  if (typeof x !== "object" || x === null) return "the order must be an object";
  const { customer, items } = x as Record<string, unknown>;
  if (typeof customer !== "string") return "customer must be a string";
  if (!Array.isArray(items)) return "items must be a list";
  const out: OrderRequest["items"] = [];
  for (const item of items) {
    const { product, size, quantity } = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    if (typeof product !== "string" || typeof size !== "number" || typeof quantity !== "number") {
      return "each item needs a product, a size and a quantity";
    }
    out.push({ product: productId(product), size, quantity });
  }
  return { customer: customerId(customer), items: out };
}

type RestRequest = { method: string; path: string; headers: Record<string, string>; body: string };

// POST /orders with a JSON body. 201 on success, 422 when a rule says no, 400 for a bad body.
export function restAdapter(app: PlaceOrder): (req: RestRequest) => Promise<{ status: number; body: string }> {
  let requests = 0;
  const reply = (status: number, body: object) => ({ status, body: JSON.stringify(body) });
  return async (req) => {
    if (req.path !== "/orders") return reply(404, { error: "not found" });
    if (req.method !== "POST") return reply(405, { error: "use POST" });
    let parsed: unknown;
    try {
      parsed = JSON.parse(req.body);
    } catch {
      return reply(400, { error: "the body is not JSON" });
    }
    const request = toOrderRequest(parsed);
    if (typeof request === "string") return reply(400, { error: request });
    const header = (name: string) => Object.entries(req.headers).find(([k]) => k.toLowerCase() === name)?.[1];
    const ctx: RequestContext = { correlationId: correlationId(header("x-correlation-id") ?? `rest-${++requests}`) };
    const key = header("idempotency-key");
    if (key !== undefined) ctx.idempotencyKey = idempotencyKey(key);
    const result = await app.placeOrder(request, ctx);
    return result.status === "received" ? reply(201, result) : reply(422, { error: result.reason });
  };
}

// The mobile team's GraphQL endpoint: only the PlaceOrder mutation, enough to show a second adapter.
export function graphqlAdapter(app: PlaceOrder): (query: string, variables: Record<string, unknown>) => Promise<{ data?: unknown; errors?: string[] }> {
  let requests = 0;
  return async (query, variables) => {
    if (!query.replace(/\s+/g, " ").trim().startsWith("mutation PlaceOrder($input: OrderInput!)")) {
      return { errors: ["only the PlaceOrder mutation is supported"] };
    }
    const request = toOrderRequest(variables.input);
    if (typeof request === "string") return { errors: [request] };
    const result = await app.placeOrder(request, { correlationId: correlationId(`graphql-${++requests}`) });
    return { data: { placeOrder: result } };
  };
}

// Lines of code in a file of this folder, not counting blank lines and comment lines.
export function codeLines(file: string): number {
  return readFileSync(new URL(file, import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trim().startsWith("//")).length;
}
