// Step 21, graceful degradation. Classify each dependency, then give it a fallback: no
// recommendations, a minute-old copy of the stock count, or an honest refusal when payment is down.
// A fallback never claims that an essential call worked.
import { HttpError, customerId, idempotencyKey, orderId, productId } from "./contract.ts";
import type { CustomerId, ProductId } from "./contract.ts";
import { PRODUCTS, STOCK } from "./shop.ts";
import { call, Sim } from "./sim.ts";
import type { Link } from "./sim.ts";
import { PaymentCompany, RecommendationService } from "./world.ts";

export type Dependency = "payment" | "recommendations" | "stock";
export type DependencyClass = "essential" | "optional" | "replaceable";

export const DEPENDENCY_CLASS: Record<Dependency, DependencyClass> = {
  payment: "essential",
  recommendations: "optional",
  stock: "replaceable",
};

export type FallbackCounts = Record<Dependency, number>;
export const fallbackCounts: FallbackCounts = { payment: 0, recommendations: 0, stock: 0 };
export type Down = "none" | Dependency;

export interface PageOptions {
  seed?: number;
  down?: Down;
  customer?: CustomerId;
  product?: ProductId;
  placeOrder?: boolean;
}

export interface PageResult {
  status: "served";
  recommendations: ProductId[];
  stockPairs: number; // the live count, or the last good copy when stock is down
  stockText: string;
  stale: boolean;
  staleForMs: number;
  orderStatus: "none" | "confirmed" | "rejected";
  message: string | null;
  fallbackCounts: FallbackCounts;
}

const SIZE = 42;
const COPY_AGE_MS = 60_000; // the replaceable copy was saved about a minute before the page load
const fast: Link = { latencyMs: 20 };
const broken: Link = { latencyMs: 20, unavailable: 1 }; // every call gets a 503

async function play<T>(sim: Sim, fn: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  const result = fn().then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }));
  await sim.run();
  return result;
}

function pairsLeft(product: ProductId): number {
  const row = STOCK.find((s) => s.product === product && s.size === SIZE);
  return row ? row.onHand - row.reserved : 0;
}

// The simple version: wait for stock and suggestions together and let any error reach the screen.
export async function productPageWithoutFallbacks(down: Down, seed = 21): Promise<{ status: number; body: string }> {
  const sim = new Sim(seed);
  const product = productId("p07");
  const recs = new RecommendationService(sim, down === "recommendations" ? broken : fast);
  const page = await play(sim, () => Promise.all([
    call(sim, down === "stock" ? broken : fast, () => pairsLeft(product)),
    recs.forCustomer(customerId("c01")),
  ]));
  if (page.ok) return { status: 200, body: `${page.value[0]} pairs left; customers also bought ${page.value[1].join(", ")}` };
  return { status: page.error instanceof HttpError ? page.error.status : 500, body: String(page.error) };
}

export async function productPage(options: PageOptions = {}): Promise<PageResult> {
  const sim = new Sim(options.seed ?? 21);
  const customer = options.customer ?? customerId("c01");
  const product = options.product ?? productId("p07");
  const down = options.down ?? "none";
  const placeOrder = options.placeOrder ?? true;
  const recs = new RecommendationService(sim);
  const pay = new PaymentCompany(sim);

  fallbackCounts.payment = 0;
  fallbackCounts.recommendations = 0;
  fallbackCounts.stock = 0;

  // A minute before the page load, a good read is saved as the replaceable copy.
  const first = await play(sim, () => call(sim, fast, () => pairsLeft(product)));
  const saved = { pairs: first.ok ? first.value : 0, at: sim.now() };
  await sim.run(saved.at + COPY_AGE_MS);

  // Stock is replaceable: on failure, show the saved copy, say it is old, and word it loosely.
  let stockPairs: number, stockText: string, stale = false, staleForMs = 0;
  const loadedAt = sim.now();
  const stockRead = await play(sim, () => call(sim, down === "stock" ? broken : fast, () => pairsLeft(product)));
  if (stockRead.ok) {
    stockPairs = stockRead.value;
    stockText = `${stockPairs} pairs left in size ${SIZE}`;
  } else {
    stockPairs = saved.pairs;
    stockText = "usually ships in 2 days";
    stale = true;
    staleForMs = loadedAt - saved.at;
    fallbackCounts.stock += 1;
  }

  // Recommendations are optional: on failure, the page has no suggestions.
  recs.link = down === "recommendations" ? broken : fast;
  let recommendations: ProductId[] = [];
  const picks = await play(sim, () => recs.forCustomer(customer));
  if (picks.ok) recommendations = picks.value;
  else fallbackCounts.recommendations += 1;

  // Payment is essential: on failure, say so and keep the cart. Never report "confirmed".
  let orderStatus: PageResult["orderStatus"] = "none";
  let message: string | null = null;
  if (placeOrder) {
    pay.link = down === "payment" ? broken : fast;
    const req = {
      order: orderId("o-page"), customer, amountCents: PRODUCTS.find((p) => p.id === product)!.priceCents,
      idempotencyKey: idempotencyKey("page:authorize"),
    };
    const held = await play(sim, () => pay.authorize(req));
    if (!held.ok) {
      fallbackCounts.payment += 1;
      orderStatus = "rejected";
      message = "we can't take payments right now; your cart is saved";
    } else if (held.value.status === "declined") {
      orderStatus = "rejected";
      message = held.value.reason;
    } else {
      orderStatus = "confirmed";
    }
  }

  return {
    status: "served", recommendations, stockPairs, stockText, stale, staleForMs, orderStatus, message,
    fallbackCounts: { ...fallbackCounts },
  };
}
