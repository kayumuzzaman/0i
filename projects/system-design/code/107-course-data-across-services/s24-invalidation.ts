// Step 24, invalidation, TTL and stampedes. Write the new price to the database first, then remove
// the cache key. Updating the cache instead lets late writes land in the wrong order; a TTL covers a
// missed delete; jitter spreads expiries so ten thousand products do not all reload at once.
import type { DatabaseSync } from "node:sqlite";
import { seeded } from "./random.ts";
import { Sim } from "./sim.ts";
import { VIDEO_NUMBERS } from "./shop.ts";

export type InvalidationMode = "update-cache" | "delete-key";
export type StampedeMode = "none" | "coalesce";

// A tiny price cache with a virtual clock. Its expiry is the backstop for a delete that never runs.
export class PriceCache {
  #values = new Map<string, { cents: number; expiresAt: number }>();
  #now: () => number;

  constructor(now: () => number = () => 0) {
    this.#now = now;
  }

  price(id: string): number | undefined {
    const entry = this.#values.get(id);
    if (entry === undefined) return undefined;
    return entry.expiresAt > this.#now() ? entry.cents : undefined;
  }

  setPrice(id: string, cents: number, ttlMs: number): void {
    this.#values.set(id, { cents, expiresAt: this.#now() + ttlMs });
  }

  delete(id: string): void {
    this.#values.delete(id);
  }
}

export function dbPrice(db: DatabaseSync, id: string): number {
  return (db.prepare("SELECT price_cents FROM products WHERE id = ?").get(id) as { price_cents: number }).price_cents;
}

// A price change has two steps, the database and then the cache. "delete-key" is the pattern;
// "update-cache" is the mistake shown in the test.
export function writePrice(db: DatabaseSync, id: string, cents: number): void {
  db.prepare("UPDATE products SET price_cents = ? WHERE id = ?").run(cents, id);
}
export function cacheStep(cache: PriceCache, id: string, cents: number, mode: InvalidationMode, ttlMs: number): void {
  if (mode === "update-cache") cache.setPrice(id, cents, ttlMs);
  else cache.delete(id);
}
export function updatePrice(db: DatabaseSync, cache: PriceCache, id: string, cents: number, mode: InvalidationMode,
  ttlMs: number = VIDEO_NUMBERS.productTtlMs): void {
  writePrice(db, id, cents);
  cacheStep(cache, id, cents, mode, ttlMs);
}

export function readPrice(db: DatabaseSync, cache: PriceCache, id: string, ttlMs: number): number {
  const hit = cache.price(id);
  if (hit !== undefined) return hit;
  const cents = dbPrice(db, id);
  cache.setPrice(id, cents, ttlMs);
  return cents;
}

// Two admins set 7000 and then 6500. Their database writes land in that order, but admin A stalls
// between its two steps, so A's cache step lands after B's.
export function adminRace(db: DatabaseSync, cache: PriceCache, id: string, mode: InvalidationMode,
  ttlMs: number = VIDEO_NUMBERS.productTtlMs): { dbCents: number; cacheCents: number } {
  const a = VIDEO_NUMBERS.newPriceCents;
  const b = VIDEO_NUMBERS.secondAdminPriceCents;
  writePrice(db, id, a); // admin A writes the database, then stalls
  updatePrice(db, cache, id, b, mode, ttlMs); // admin B does both steps
  cacheStep(cache, id, a, mode, ttlMs); // A's cache step lands last: a stale write, or a harmless delete
  readPrice(db, cache, id, ttlMs); // the next page view
  return { dbCents: dbPrice(db, id), cacheCents: cache.price(id)! };
}

// A nightly import writes straight to the database and never touches the cache.
export function nightlyImport(db: DatabaseSync, id: string, cents: number): void {
  db.prepare("UPDATE products SET price_cents = ? WHERE id = ?").run(cents, id);
}

// Checkout pays the database's price, never the cache's copy.
export function checkoutPrice(db: DatabaseSync, id: string): number {
  return dbPrice(db, id);
}

export interface StampedeResult { dbReads: number; responses: number }

// Five hundred readers miss the same hot key on the same virtual tick. Without coalescing each reads
// the database; with it, the first reader's load is shared and the rest wait for its answer. Across
// several servers the same idea needs a short self-expiring lock in the cache, not a promise.
export async function stampede(mode: StampedeMode, readers = 500): Promise<StampedeResult> {
  const sim = new Sim(24);
  let dbReads = 0;
  const load = async (): Promise<number> => {
    dbReads += 1;
    await sim.sleep(5);
    return VIDEO_NUMBERS.newPriceCents;
  };
  let inFlight: Promise<number> | undefined;
  const get = (): Promise<number> => {
    if (mode === "none") return load();
    if (inFlight === undefined) {
      inFlight = load();
      const done = () => { if (inFlight !== undefined) inFlight = undefined; };
      void inFlight.then(done, done);
    }
    return inFlight;
  };
  const all = Promise.all(Array.from({ length: readers }, () => get()));
  await sim.run();
  return { dbReads, responses: (await all).length };
}

export interface ExpiryHistogram {
  products: number;
  ttlMinutes: number;
  buckets: number;
  maxInOneSecond: number;
}

// Ten thousand products loaded together with an hour TTL expire in the same second. Adding a random
// amount of lifetime, here up to two minutes, spreads them over many seconds.
export function expiryHistogram(ttlMs: number, jitter: boolean): ExpiryHistogram {
  const random = seeded(41);
  const products = 10_000;
  const spreadMs = 120_000;
  const counts = new Map<number, number>();
  for (let i = 0; i < products; i += 1) {
    const extra = jitter ? Math.floor(random() * spreadMs) : 0;
    const second = Math.floor(extra / 1000);
    counts.set(second, (counts.get(second) ?? 0) + 1);
  }
  return {
    products,
    ttlMinutes: Math.round(ttlMs / 60_000),
    buckets: counts.size,
    maxInOneSecond: Math.max(...[...counts.values()]),
  };
}
