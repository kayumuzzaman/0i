// Step 23, cache-aside. The product page asks the same question thousands of times, so we keep the
// answer in a cache: look there first, read the database on a miss, fill the cache, watch the hit
// rate. The two traps are a private answer stored under a shared key and a cached stock number used
// by checkout, where the number has to be exact.
import type { DatabaseSync } from "node:sqlite";
import { PRODUCTS, STOCK, VIDEO_NUMBERS } from "./shop.ts";
import type { Cents, CustomerId } from "./contract.ts";

export const PAGE_VIEWS = 10_000;
export const PRODUCT_KEY_PREFIX = "product:";

// A catalog and a stock table in memory, seeded from the shop's own data.
export function seedCatalog(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL, price_cents INTEGER NOT NULL);
    CREATE TABLE stock (product TEXT NOT NULL, size INTEGER NOT NULL, on_hand INTEGER NOT NULL,
      reserved INTEGER NOT NULL, PRIMARY KEY (product, size));
  `);
  const product = db.prepare("INSERT INTO products VALUES (?, ?, ?)");
  for (const p of PRODUCTS) product.run(p.id, p.name, p.priceCents);
  const stock = db.prepare("INSERT INTO stock VALUES (?, ?, ?, ?)");
  for (const s of STOCK) stock.run(s.product, s.size, s.onHand, s.reserved);
}

export interface ProductView {
  id: string;
  name: string;
  priceCents: Cents;
  available: number;
}

const TOTAL_SQL = `SELECT p.id AS id, p.name AS name, p.price_cents AS cents,
  (SELECT COALESCE(SUM(on_hand - reserved), 0) FROM stock WHERE product = p.id) AS available
  FROM products p WHERE p.id = ?`;
const SIZE_SQL = `SELECT p.id AS id, p.name AS name, p.price_cents AS cents,
  (SELECT COALESCE(on_hand - reserved, 0) FROM stock WHERE product = p.id AND size = ?) AS available
  FROM products p WHERE p.id = ?`;

interface Entry { value: ProductView; expiresAt: number }

// Cache-aside: the caller owns the cache. A hit returns the copy; a miss reads the database and
// leaves a copy behind with an expiry. `now` is a virtual clock, so expiry is repeatable in a test.
export class CacheAside {
  #db: DatabaseSync;
  #ttlMs: number;
  #now: () => number;
  #entries = new Map<string, Entry>();
  #raw = new Map<string, { value: string; expiresAt: number }>();
  #hits = 0;
  #misses = 0;
  #reads = 0;

  constructor(db: DatabaseSync, ttlMs: number, now: () => number = () => 0) {
    this.#db = db;
    this.#ttlMs = ttlMs;
    this.#now = now;
  }

  // The key carries everything the answer depends on: the product, and the size when one is asked.
  getProduct(id: string, size?: number): ProductView | null {
    const key = size === undefined ? `${PRODUCT_KEY_PREFIX}${id}` : `${PRODUCT_KEY_PREFIX}${id}:${size}`;
    const now = this.#now();
    const hit = this.#entries.get(key);
    if (hit !== undefined && hit.expiresAt > now) {
      this.#hits += 1;
      return structuredClone(hit.value);
    }
    this.#misses += 1;
    this.#reads += 1; // a miss costs one database read
    const row = size === undefined
      ? this.#db.prepare(TOTAL_SQL).get(id)
      : this.#db.prepare(SIZE_SQL).get(size, id);
    if (row === undefined) return null; // an unknown product is not worth caching
    const r = row as { id: string; name: string; cents: number; available: number };
    const value: ProductView = { id: r.id, name: r.name, priceCents: r.cents, available: r.available };
    this.#entries.set(key, { value, expiresAt: now + this.#ttlMs });
    return structuredClone(value);
  }

  // The raw map is used below to show the shared-key mistake with a personalized response.
  peek(key: string): string | undefined {
    const entry = this.#raw.get(key);
    if (entry !== undefined && entry.expiresAt > this.#now()) return entry.value;
    return undefined;
  }

  put(key: string, value: string, ttlMs = this.#ttlMs): void {
    this.#raw.set(key, { value, expiresAt: this.#now() + ttlMs });
  }

  databaseReads(): number { return this.#reads; }
  hitRate(): number {
    const total = this.#hits + this.#misses;
    return total === 0 ? 0 : this.#hits / total;
  }
  cachedPrice(id: string): number | undefined {
    return this.#entries.get(`${PRODUCT_KEY_PREFIX}${id}`)?.value.priceCents;
  }
}

// The simple version: every page view goes to the database, so N views cost N reads.
export function noCachePageViews(db: DatabaseSync, views: number): number {
  let reads = 0;
  for (let i = 0; i < views; i += 1) {
    db.prepare("SELECT name, price_cents FROM products WHERE id = ?").get(PRODUCTS[i % PRODUCTS.length]!.id);
    reads += 1;
  }
  return reads;
}

// A personalized answer stored under one key shared by every customer. `safe` puts the customer
// in the key; without it, the second customer gets the first customer's answer.
export function customerPicks(cache: CacheAside, customer: CustomerId, safe: boolean): string {
  const key = safe ? `picks:${customer}` : "picks";
  const hit = cache.peek(key);
  if (hit !== undefined) return hit;
  const value = `picks for ${customer}`;
  cache.put(key, value);
  return value;
}

// Checkout must not use the cached stock number; it reads the stock table at the moment of sale.
export function checkoutStock(db: DatabaseSync, product: string, size: number): number {
  const row = db.prepare("SELECT on_hand - reserved AS available FROM stock WHERE product = ? AND size = ?")
    .get(product, size) as { available: number } | undefined;
  return row?.available ?? 0;
}

export function setStock(db: DatabaseSync, product: string, size: number, onHand: number): void {
  db.prepare("UPDATE stock SET on_hand = ? WHERE product = ? AND size = ?").run(onHand, product, size);
}

export const DEFAULT_TTL_MS = VIDEO_NUMBERS.productTtlMs;
