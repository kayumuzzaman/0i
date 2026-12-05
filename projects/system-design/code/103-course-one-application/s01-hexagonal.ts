// Step 1, hexagonal architecture. The simple version: one function that reads the HTTP body, runs
// SQL and applies the order rules, all mixed together. It works, but no rule can run, or be
// tested, without a database that has the right tables.
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { CUSTOMERS, PRODUCTS, STOCK } from "./shop.ts";

export function tangledSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE customers (id TEXT PRIMARY KEY, email TEXT NOT NULL);
    CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL, price_cents INTEGER NOT NULL, sizes TEXT NOT NULL);
    CREATE TABLE stock (product TEXT NOT NULL, size INTEGER NOT NULL, on_hand INTEGER NOT NULL, reserved INTEGER NOT NULL, PRIMARY KEY (product, size));
    CREATE TABLE orders (id TEXT PRIMARY KEY, customer TEXT NOT NULL, status TEXT NOT NULL, total_cents INTEGER NOT NULL);
    CREATE TABLE order_lines (order_id TEXT NOT NULL, product TEXT NOT NULL, size INTEGER NOT NULL, quantity INTEGER NOT NULL, unit_cents INTEGER NOT NULL);
  `);
  for (const c of CUSTOMERS) db.prepare("INSERT INTO customers VALUES (?, ?)").run(c.id, c.email);
  for (const p of PRODUCTS) db.prepare("INSERT INTO products VALUES (?, ?, ?, ?)").run(p.id, p.name, p.priceCents, JSON.stringify(p.sizes));
  for (const s of STOCK) db.prepare("INSERT INTO stock VALUES (?, ?, ?, ?)").run(s.product, s.size, s.onHand, s.reserved);
}

const reply = (status: number, body: object) => ({ status, body: JSON.stringify(body) });

export function tangledPlaceOrder(db: DatabaseSync, httpBody: string): { status: number; body: string } {
  let body: { customer?: unknown; items?: { product: string; size: number; quantity: number }[] };
  try {
    body = JSON.parse(httpBody);
  } catch {
    return reply(400, { error: "the body is not JSON" });
  }
  const customer = db.prepare("SELECT id FROM customers WHERE id = ?").get(String(body.customer));
  if (!customer) return reply(404, { error: "no such customer" });
  if (!Array.isArray(body.items) || body.items.length === 0) return reply(422, { error: "an order needs at least one item" });
  let total = 0;
  const wanted = new Map<string, number>(); // pairs asked for so far, per product and size
  for (const item of body.items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) return reply(422, { error: "the quantity must be 1 to 10" });
    const product = db.prepare("SELECT name, price_cents, sizes FROM products WHERE id = ?").get(item.product) as
      { name: string; price_cents: number; sizes: string } | undefined;
    if (!product) return reply(422, { error: `no product ${item.product}` });
    if (!JSON.parse(product.sizes).includes(item.size)) return reply(422, { error: `${product.name} does not come in size ${item.size}` });
    const stock = db.prepare("SELECT on_hand - reserved AS available FROM stock WHERE product = ? AND size = ?").get(item.product, item.size) as
      { available: number };
    const asked = (wanted.get(`${item.product}/${item.size}`) ?? 0) + item.quantity;
    wanted.set(`${item.product}/${item.size}`, asked);
    if (stock.available < asked) return reply(422, { error: `only ${stock.available} left of ${product.name} in size ${item.size}` });
    total += item.quantity * product.price_cents;
  }
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number };
  const id = `o-${String(n + 1).padStart(4, "0")}`;
  db.exec("BEGIN");
  db.prepare("INSERT INTO orders VALUES (?, ?, 'pending', ?)").run(id, String(body.customer), total);
  for (const item of body.items) {
    const { price_cents } = db.prepare("SELECT price_cents FROM products WHERE id = ?").get(item.product) as { price_cents: number };
    db.prepare("INSERT INTO order_lines VALUES (?, ?, ?, ?, ?)").run(id, item.product, item.size, item.quantity, price_cents);
  }
  db.exec("COMMIT");
  return reply(201, { order: id, totalCents: total });
}

// The module specifiers a file imports, in order, each once: what the file depends on.
export function importsOf(file: string): string[] {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const found: string[] = [];
  for (const m of source.matchAll(/^\s*(?:import|export)\s[^;]*?\sfrom\s+["']([^"']+)["']/gm)) {
    if (!found.includes(m[1]!)) found.push(m[1]!);
  }
  return found;
}
