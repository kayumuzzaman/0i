// Course kernel file: keep identical in code/103-… to code/108-… (checked by test108.ts).
// Our shop: a small online shoe store, made up for the course. Every step uses this same data.
// The name is a placeholder until the owner picks one; docs/course/mapping.md says how to rename it.
import { customerId, productId } from "./contract.ts";
import type { Cents, CustomerId, ProductRow, StockRow } from "./contract.ts";
import { seeded } from "./random.ts";

export const SHOP_NAME = "SHOP_NAME_TBD";
export const CURRENCY = "USD"; // the video prices in dollars

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const PRODUCTS: readonly ProductRow[] = [
  { id: productId("p01"), name: "Road runner", priceCents: 8500, sizes: range(38, 46) },
  { id: productId("p02"), name: "City sneaker", priceCents: 6500, sizes: range(38, 45) },
  { id: productId("p03"), name: "Court classic", priceCents: 7500, sizes: range(38, 46) },
  { id: productId("p04"), name: "Canvas low", priceCents: 4500, sizes: range(38, 44) },
  { id: productId("p05"), name: "Leather boot", priceCents: 14000, sizes: range(39, 46) },
  { id: productId("p06"), name: "Slip-on", priceCents: 5000, sizes: range(38, 45) },
  { id: productId("p07"), name: "Trail runner", priceCents: 9000, sizes: range(39, 46) }, // the 90 → 70 price change
  { id: productId("p08"), name: "Hiking boot", priceCents: 16000, sizes: range(40, 46) },
  { id: productId("p09"), name: "Sandal", priceCents: 3500, sizes: range(38, 44) },
  { id: productId("p10"), name: "Track spike", priceCents: 11000, sizes: range(39, 45) },
  { id: productId("p11"), name: "Walking shoe", priceCents: 7000, sizes: range(38, 46) },
  { id: productId("p12"), name: "Winter boot", priceCents: 15000, sizes: range(39, 46) },
];

// stock for every product and size, 0 to 25 pairs, the same on every run; p03 in size 42 is nearly gone
const stockRandom = seeded(103);
export const STOCK: readonly StockRow[] = PRODUCTS.flatMap((p) =>
  p.sizes.map((size) => ({
    product: p.id,
    size,
    onHand: p.id === "p03" && size === 42 ? 3 : Math.floor(stockRandom() * 26),
    reserved: 0,
  })),
);

export const CUSTOMERS: readonly { id: CustomerId; name: string; email: string; card: string }[] = [
  { id: customerId("c01"), name: "Ana Lima", email: "ana@example.com", card: "card_ok" },
  { id: customerId("c02"), name: "Ben Okafor", email: "ben@example.com", card: "card_ok" },
  { id: customerId("c03"), name: "Chen Wei", email: "chen@example.com", card: "card_ok" },
  { id: customerId("c04"), name: "Dara Novak", email: "dara@example.com", card: "card_ok" },
  { id: customerId("c05"), name: "Eli Moreau", email: "eli@example.com", card: "card_declines" }, // every charge is declined
];

// The numbers the video uses, checked against it (docs/course/video-map.md §3).
export const VIDEO_NUMBERS = {
  hotClientPerMinute: 3000,
  limitPerMinute: 100,
  bucketSize: 20,
  gatewayCopies: 5,
  saleOrders: 10000,
  saleMinutes: 5,
  reservationsPerMinute: 1000,
  inventoryWorkers: 5,
  maxDeliveries: 5,
  normalPaymentMs: 300,
  slowPaymentMs: 30000,
  threads: 200,
  checkoutsPerSecond: 20,
  timeoutMs: 2000,
  paymentBudgetMs: 10000,
  retryAttempts: 3,
  breakerWindow: 20,
  breakerOpenMs: 30000,
  slowRecommendationsMs: 1800,
  peakCheckoutsPerSecond: 100,
  recommendationsPool: 20,
  oldPriceCents: 9000,
  newPriceCents: 7000,
  secondAdminPriceCents: 6500,
  productTtlMs: 3600000,
  callsPerClickAllLayersRetry: 27,
} as const;

export const dollars = (c: Cents) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
