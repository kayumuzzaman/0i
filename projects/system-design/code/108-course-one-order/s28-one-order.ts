// Step 28, one order through every pattern. Ana (c01) taps Place Order for the Trail runner in size
// 42, and the order passes the course's patterns in the order the video tells them. Each pattern is
// its chapter's own code, copied into this folder unchanged; test108.ts checks every copy:
//   103: order-core.ts
//   104: s05-gateway.ts, s07-token-bucket.ts
//   105: s11-dual-write.ts (s12 uses it), s12-outbox.ts, s14-competing-consumers.ts, s15-idempotency.ts, s16-dlq.ts
//   106: s17-timeouts.ts, s18-retries.ts, s19-breaker.ts, s21-fallbacks.ts, s22-observability.ts
//   107: s23-cache-aside.ts, s24-invalidation.ts, s25-saga.ts, s26-choreo-orch.ts, s27-cqrs.ts
// This file adds the wiring: who calls whom, when, and the walkthrough each step writes down. Where a
// step's code is a self-contained demonstration rather than a part to reuse (step 24's coalescing,
// step 25's reservation), the wiring repeats the idea in a few lines.
import { DatabaseSync } from "node:sqlite";
import { HttpError, correlationId, customerId, eventId, idempotencyKey, orderId, paymentId, productId, shipmentId } from "./contract.ts";
import type {
  CorrelationId, CustomerId, EmailTemplate, EventOf, IdempotencyKey, OrderId, OrderLineRow, OrderRequest, OrderRow,
  PaymentResult, PlaceOrder, PlaceOrderResult, ShopEvent, ShopEventType,
} from "./contract.ts";
import { OrderCore } from "./order-core.ts";
import { PRODUCTS, VIDEO_NUMBERS, dollars } from "./shop.ts";
import { Pool, Sim, call } from "./sim.ts";
import type { Link } from "./sim.ts";
import { Broker, EmailSender, PaymentCompany, RecommendationService, Warehouse } from "./world.ts";
import { createGateway, shopAuth, verifyToken } from "./s05-gateway.ts";
import type { GatewayRequest, GatewayResponse } from "./s05-gateway.ts";
import { TokenBucket, admit } from "./s07-token-bucket.ts";
import { oldestUnsentAgeMs, outboxTables, relay } from "./s12-outbox.ts";
import { WorkQueue } from "./s14-competing-consumers.ts";
import type { WorkItem } from "./s14-competing-consumers.ts";
import { consumeOnce, idempotencyTables, placeOrderIdempotent } from "./s15-idempotency.ts";
import { Dlq, NonRetryableError } from "./s16-dlq.ts";
import { withTimeout } from "./s17-timeouts.ts";
import { PAYMENT_POLICY, withRetry } from "./s18-retries.ts";
import { CircuitBreaker } from "./s19-breaker.ts";
import type { BreakerState } from "./s19-breaker.ts";
import { DEPENDENCY_CLASS } from "./s21-fallbacks.ts";
import { ALERTS, SIGNALS, Telemetry } from "./s22-observability.ts";
import type { LogLine } from "./s22-observability.ts";
import { CacheAside, checkoutStock, seedCatalog } from "./s23-cache-aside.ts";
import type { ProductView } from "./s23-cache-aside.ts";
import { checkoutPrice } from "./s24-invalidation.ts";
import { releaseStockOnce } from "./s25-saga.ts";
import { choreographySubscriptions } from "./s26-choreo-orch.ts";
import { myOrdersReadModel, project as projectCqrsReadModel } from "./s27-cqrs.ts";
import type { MyOrdersRow } from "./s27-cqrs.ts";

// The files this folder copies (17 step files and order-core.ts), and where each one comes from.
// test108.ts reads both copies.
export const COPIED_FROM: Readonly<Record<string, string>> = {
  "order-core.ts": "103-course-one-application",
  "s05-gateway.ts": "104-course-reaching-services",
  "s07-token-bucket.ts": "104-course-reaching-services",
  "s11-dual-write.ts": "105-course-messages-arrive",
  "s12-outbox.ts": "105-course-messages-arrive",
  "s14-competing-consumers.ts": "105-course-messages-arrive",
  "s15-idempotency.ts": "105-course-messages-arrive",
  "s16-dlq.ts": "105-course-messages-arrive",
  "s17-timeouts.ts": "106-course-when-services-fail",
  "s18-retries.ts": "106-course-when-services-fail",
  "s19-breaker.ts": "106-course-when-services-fail",
  "s21-fallbacks.ts": "106-course-when-services-fail",
  "s22-observability.ts": "106-course-when-services-fail",
  "s23-cache-aside.ts": "107-course-data-across-services",
  "s24-invalidation.ts": "107-course-data-across-services",
  "s25-saga.ts": "107-course-data-across-services",
  "s26-choreo-orch.ts": "107-course-data-across-services",
  "s27-cqrs.ts": "107-course-data-across-services",
};

export type Scenario = "ok" | "capture-fails";
export interface WalkStep { at: number; component: string; pattern: string; detail: string }
export interface Walkthrough {
  order: OrderId;
  competingCheckout?: { order: OrderId; final: MyOrdersRow };
  projectionEvents: ShopEvent[];
  steps: WalkStep[];
  logs: LogLine[];
  final: MyOrdersRow;
  signals: Record<string, number>;
  emails: { template: EmailTemplate; order: OrderId; at: number }[];
  facts: {
    orders: number;
    charges: number;
    captures: number;
    deliveries: number;
    stockBefore: number;
    stockAfter: number;
    productPageViews: number;
    productPageReads: number;
    productTtlSeconds: number;
    scraperRequests: number;
    dlqAttempts: number;
    brokerHandlerErrors: number;
    workerErrors: number;
    breakerOutcomes: number;
  };
  doneAtMs: number; // when the order reached its final status
  alsoAnswers: GatewayResponse[]; // to RunOptions.also, in order
  alsoCharges: number[]; // card holds of each order those requests made
}

type Service = "inventory" | "shipping" | "payment" | "orders";
const SERVICES: readonly Service[] = ["inventory", "shipping", "payment", "orders"];

const ANA = customerId("c01");
const ANA_TOKEN = "tok.c01.sig-c01";
const SCRAPER_TOKEN = "tok.c03.sig-c03";
const TRAIL_RUNNER = productId("p07");
const SIZE = 42;
export const TAP_AT_MS = 1_000;
const MY_ORDERS_AT_MS = 15_000;
const HORIZON_MS = 30_000; // pollers stop here; the order settles in a few seconds
const PHONE_PATIENCE_MS = 5_000;
const SHOPPERS = 20;
const SCRAPER_REQUESTS = 25;
const PAYMENT_SLOTS = 10;
const RELAY_EVERY_MS = 100;
const POLL_EVERY_MS = 50;
const VISIBILITY_MS = 5_000; // a handler that has not finished by then loses its lease
const MAX_DELIVERIES = 5;
const DB_MS = 5;

const ORDER_TABLES = `
  CREATE TABLE order_lines (order_id TEXT NOT NULL, product TEXT NOT NULL, size INTEGER NOT NULL,
    quantity INTEGER NOT NULL, unit_cents INTEGER NOT NULL);
  CREATE TABLE order_ids (key TEXT PRIMARY KEY, order_id TEXT NOT NULL);`;

// voided_holds remembers which holds are gone, so that a late or repeated PaymentAuthorized cannot
// bring one back.
export const READ_MODEL_TABLES = `
  CREATE TABLE voided_holds (order_id TEXT PRIMARY KEY);
  CREATE TABLE order_summary (order_id TEXT PRIMARY KEY, customer TEXT NOT NULL, status TEXT NOT NULL,
    total_cents INTEGER NOT NULL, item_count INTEGER NOT NULL, names TEXT NOT NULL, payment TEXT NOT NULL,
    shipment TEXT NOT NULL, updated_at INTEGER NOT NULL);`; // order_summary as in s27-cqrs.ts

export function projectReadModel(db: DatabaseSync, e: ShopEvent): void {
  if (e.type === "PaymentAuthorized" && db.prepare("SELECT 1 FROM voided_holds WHERE order_id = ?").get(e.order) !== undefined) return;
  projectCqrsReadModel(db, e);
  if (e.type === "PaymentVoided" || e.type === "PaymentFailed") {
    db.prepare("INSERT OR IGNORE INTO voided_holds VALUES (?)").run(e.order);
    db.prepare("UPDATE order_summary SET payment = 'none', updated_at = ? WHERE order_id = ?").run(e.at, e.order);
  }
}

export function rebuild(db: DatabaseSync, events: ShopEvent[]): number {
  db.exec("DELETE FROM order_summary; DELETE FROM voided_holds");
  for (const e of events) projectReadModel(db, e);
  return (db.prepare("SELECT COUNT(*) AS n FROM order_summary").get() as { n: number }).n;
}

// Every service owns one database with an outbox and a processed-events table. outboxTables also
// makes an `orders` table; only the order service writes to it.
function serviceDb(tables: string): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  outboxTables(db);
  idempotencyTables(db);
  db.exec(tables);
  return db;
}

// A service's event goes into its own outbox, inside the same transaction as its own change.
function writeEvent(db: DatabaseSync, e: ShopEvent, nowMs: number): void {
  db.prepare("INSERT INTO outbox VALUES (?, ?, ?, ?, NULL)").run(e.id, e.type, JSON.stringify(e), nowMs);
}

// The payment service's record of the card hold that PaymentAuthorized made. The capture reads it
// when ShipmentBooked arrives; if that event were processed first, there is nothing to read yet.
export function holdOf(db: DatabaseSync, order: string): { payment_id: string; amount_cents: number } {
  const row = db.prepare("SELECT payment_id, amount_cents FROM holds WHERE order_id = ?").get(order) as
    { payment_id: string; amount_cents: number } | undefined;
  if (row === undefined) throw new Error(`no card hold is recorded for ${order}: ShipmentBooked arrived before PaymentAuthorized was processed`);
  return row;
}

// A missing record is a wiring fault, not a customer answer. Name it instead of letting a cast
// turn it into a TypeError at the line that uses the field.
export class MissingRecord extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingRecord";
  }
}

export function deliveryOf(db: DatabaseSync, order: string): { id: string } {
  const row = db.prepare("SELECT id FROM deliveries WHERE order_id = ?").get(order) as { id: string } | undefined;
  if (row === undefined) throw new MissingRecord(`no delivery is recorded for ${order}: PaymentFailed arrived before ShipmentBooked was processed`);
  return row;
}

export function placedOrderOf(placed: ReadonlyMap<string, EventOf<"OrderPlaced">>, order: string): EventOf<"OrderPlaced"> {
  const event = placed.get(order);
  if (event === undefined) throw new MissingRecord(`no OrderPlaced was recorded for ${order}: a handler needs its customer and items`);
  return event;
}

// A retry that finds the key already claimed: the answer depends on whether the first attempt
// finished. The note must say which answer the shop actually returns.
export function keyNote(key: string, status: string): string {
  return status === "done"
    ? `The retry carries key ${key}, already done: the shop returns the saved answer and makes no second order.`
    : `The retry carries key ${key}, still in progress: the shop answers still-processing and makes no second order.`;
}

// One budget per queued message. The relay's duplicate OrderPlaced copies share an event id but
// are two messages, so they must not spend each other's deliveries. WorkItem objects are stable
// across redeliveries, which makes them the key, not the event id they carry.
export function deliveryCounter(): (item: WorkItem) => number {
  const counts = new WeakMap<WorkItem, number>();
  return (item) => {
    const attempt = (counts.get(item) ?? 0) + 1;
    counts.set(item, attempt);
    return attempt;
  };
}

const json = (status: number, body: unknown): GatewayResponse =>
  ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

// JSON can be valid and still not be an order. Check the shape at the door: OrderCore assumes a
// customer and a list of items, and would throw a TypeError on anything else.
function isOrderRequest(value: unknown): value is OrderRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const body = value as { customer?: unknown; items?: unknown };
  return typeof body.customer === "string" && Array.isArray(body.items);
}

// The three headers takeOrder needs. A request without one gets an error that names it, so nothing
// downstream is ever bound to undefined (the key, above all, would make every such order look new).
export function readOrderHeaders(headers: Record<string, string | undefined>):
  { id: CorrelationId; key: IdempotencyKey; body: OrderRequest } | { error: string } {
  const id = headers["x-correlation-id"];
  const key = headers["idempotency-key"];
  const order = headers["x-order"];
  for (const [name, value] of [["x-correlation-id", id], ["idempotency-key", key], ["x-order", order]] as const) {
    if (value === undefined || value === "") return { error: `the ${name} header is missing` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(order!);
  } catch {
    return { error: "the x-order header is not valid JSON" };
  }
  if (!isOrderRequest(parsed)) {
    return { error: "the x-order header is not an order: it needs a customer and a list of items" };
  }
  return { id: correlationId(id!), key: idempotencyKey(key!), body: parsed };
}

// relayEveryMs: how often each service's relay polls its outbox. The run the chapter quotes uses the
// default; test108.ts also runs the order with a relay ten times as fast, and races two checkouts.
// The other options are for the tests too: more requests to POST /orders, a payment company that does
// not answer a capture before some moment, and card holds under one key whose replies are all lost.
export interface RunOptions {
  relayEveryMs?: number;
  raceForLastUnit?: boolean;
  also?: { atMs: number; headers: Record<string, string> }[];
  captureSilentUntilMs?: number;
  holdRepliesLost?: { key: string; attempts: number };
}

export async function runOneOrder(scenario: Scenario, seed: number, options: RunOptions = {}): Promise<Walkthrough> {
  const relayEveryMs = options.relayEveryMs ?? RELAY_EVERY_MS;
  const sim = new Sim(seed);
  const tel = new Telemetry(sim);
  const steps: WalkStep[] = [];
  const note = (component: string, pattern: string, detail: string): void => {
    steps.push({ at: sim.now(), component, pattern, detail });
  };
  const log = (component: string, msg: string, id: CorrelationId): void => {
    tel.log("info", msg, { correlationId: id, component });
  };
  let eventSeq = 0;
  const meta = (id: CorrelationId) => ({ id: eventId(`e-${String(++eventSeq).padStart(4, "0")}`), at: sim.now(), correlationId: id });

  // --- the world outside, and one database per service
  const payments = new PaymentCompany(sim, { latencyMs: VIDEO_NUMBERS.normalPaymentMs });
  payments.captureFails = scenario === "capture-fails";
  const warehouse = new Warehouse(sim);
  const email = new EmailSender(sim);
  const recommendations = new RecommendationService(sim, { latencyMs: 20, unavailable: 1 }); // down all day
  const broker = new Broker(sim);
  const ordersDb = serviceDb(ORDER_TABLES + READ_MODEL_TABLES);
  const inventoryDb = serviceDb(`
    CREATE TABLE holds (order_id TEXT PRIMARY KEY, product TEXT NOT NULL, size INTEGER NOT NULL, quantity INTEGER NOT NULL);
    CREATE TABLE releases (order_id TEXT PRIMARY KEY);`); // the tables releaseStockOnce (s25) expects
  seedCatalog(inventoryDb);
  if (options.raceForLastUnit) {
    inventoryDb.prepare("UPDATE stock SET on_hand = 1, reserved = 0 WHERE product = ? AND size = ?").run(TRAIL_RUNNER, SIZE);
  }
  const shippingDb = serviceDb("CREATE TABLE deliveries (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, canceled INTEGER NOT NULL)");
  const paymentsDb = serviceDb("CREATE TABLE holds (order_id TEXT PRIMARY KEY, payment_id TEXT NOT NULL, amount_cents INTEGER NOT NULL)");
  const emailDb = new DatabaseSync(":memory:");
  idempotencyTables(emailDb);
  const dbOf: Record<Service, DatabaseSync> = { inventory: inventoryDb, shipping: shippingDb, payment: paymentsDb, orders: ordersDb };
  const stockOf = () => checkoutStock(inventoryDb, TRAIL_RUNNER, SIZE);
  const stockBefore = stockOf();
  const productName = PRODUCTS.find((p) => p.id === TRAIL_RUNNER)!.name;

  note("shop", "hexagonal architecture", "The order rules are order-core.ts, which imports nothing but the contract.");
  note("shop", "ports and adapters", "This run plugs network adapters into the core's catalog, inventory and order ports.");
  note("shop", "modular monolith", "The shop began as one deploy with module borders and one database.");
  note("shop", "microservices", "Orders, inventory, shipping and payments now run apart, each with its own database.");

  // --- the product page: cache-aside with a jittered TTL, and one load shared by a crowd
  const ttlMs = VIDEO_NUMBERS.productTtlMs + Math.floor(sim.random() * 120_000);
  const cache = new CacheAside(inventoryDb, ttlMs, () => sim.now());
  let cachedUntil = -1;
  let loading: Promise<ProductView | null> | undefined;
  const productPage = async (): Promise<ProductView | null> => {
    if (sim.now() < cachedUntil) return cache.getProduct(TRAIL_RUNNER); // a hit: no database read
    loading ??= (async () => {
      await sim.sleep(DB_MS);
      const view = cache.getProduct(TRAIL_RUNNER); // the one miss reads the database and fills the cache
      cachedUntil = sim.now() + ttlMs;
      return view;
    })().finally(() => { loading = undefined; });
    return loading;
  };

  // --- the gateway: a token bucket per customer, the token check, the route, the correlation id
  const buckets = new Map<string, TokenBucket>();
  let requestSeq = 0;
  let gatewayNoted = false;
  // GatewayRequest models a path and headers (step 5), so the order's body travels in one header.
  const ordersService = (req: GatewayRequest): Promise<GatewayResponse> => takeOrder(req);
  const gateway = createGateway([
    { prefix: "/products", service: async () => json(200, await productPage()) },
    { prefix: "/orders", service: ordersService },
  ], shopAuth);
  const edge = async (req: GatewayRequest): Promise<GatewayResponse> => {
    const who = String(verifyToken(req.headers["authorization"]?.replace(/^Bearer /, "")) ?? "anonymous");
    let bucket = buckets.get(who);
    if (bucket === undefined) {
      bucket = new TokenBucket(VIDEO_NUMBERS.bucketSize, VIDEO_NUMBERS.limitPerMinute / 60);
      buckets.set(who, bucket);
    }
    const admitted = admit(bucket, sim.now());
    if (admitted.status === 429) {
      tel.count("gateway_429_total", { customer: who });
      return { status: 429, headers: admitted.headers, body: JSON.stringify({ error: "too many requests" }) };
    }
    const id = req.headers["x-correlation-id"] ?? `req-${++requestSeq}`; // the app's id, or one made here
    if (req.path === "/orders") {
      log("gateway", "POST /orders: token ok, under the limit, routed to orders", correlationId(id));
      if (!gatewayNoted) {
        gatewayNoted = true;
        note("gateway", "API gateway", "One entry point checks Ana's signed token and routes POST /orders to the order service.");
        note("gateway", "rate limiting (token bucket)", `Ana's request takes 1 of her ${VIDEO_NUMBERS.bucketSize} tokens; the limit is ${VIDEO_NUMBERS.limitPerMinute} a minute per customer.`);
        note("gateway", "correlation ID", `The app sent ${id} in x-correlation-id. The request reaches the order service with that header, and every service logs it.`);
      }
    }
    // x-customer is the customer the token names. It overwrites whatever the client sent under that name.
    return gateway({ ...req, headers: { ...req.headers, "x-correlation-id": id, "x-customer": who } });
  };

  // --- the card hold: its own bulkhead, a breaker, and a 2 s timeout with jittered retries
  const paymentSlots = new Pool(sim, PAYMENT_SLOTS);
  const holdBreaker = new CircuitBreaker();
  let lostHoldReplies = 0;
  const holdCard = async (id: CorrelationId, order: OrderId, customer: CustomerId, amountCents: number, key: IdempotencyKey): Promise<PaymentResult> => {
    const release = await paymentSlots.acquire();
    note("orders", "bulkhead", `The card hold takes 1 of the ${PAYMENT_SLOTS} slots kept for payment calls, so a slow payment company cannot take the threads other pages need.`);
    try {
      let startedAt = 0;
      let timedOutAt = 0;
      // withRetry (s18) uses random and sleep, and the withTimeout inside it (s17) uses after.
      // A plain object with those three members is enough. Object.create(sim) would also inherit
      // now(), which reads Sim's private field and throws on anything that is not a real Sim. The
      // sleep override records when a timeout gave up; every timer still belongs to the real clock.
      const retryClock = {
        after: (ms: number, fn: () => void) => sim.after(ms, fn),
        sleep: (ms: number) => {
          timedOutAt = sim.now();
          tel.count("timeouts_total", { dependency: "payment" });
          note("orders", "timeout", `No answer to the card hold after ${timedOutAt - startedAt} ms: the order service stops waiting, though the hold may have been made.`);
          return sim.sleep(ms);
        },
        random: () => sim.random(),
      } as Sim;
      // The breaker is inside the retry, so it sees every attempt. The timeout is inside the
      // breaker, so an answer that never comes counts as that attempt's failure.
      const answer = await withRetry(retryClock, (attempt) => holdBreaker.call(sim, () => {
        tel.count(attempt === 1 ? "first_attempts_total" : "retries_total", { dependency: "payment" });
        if (attempt === 1) {
          startedAt = sim.now();
          payments.link = { latencyMs: VIDEO_NUMBERS.normalPaymentMs, lostReply: 1 }; // the hold is made; its reply is lost
        } else {
          const lost = options.holdRepliesLost?.key === key && ++lostHoldReplies < options.holdRepliesLost.attempts;
          payments.link = { latencyMs: VIDEO_NUMBERS.normalPaymentMs, ...(lost ? { lostReply: 1 } : {}) };
          note("orders", "retry with backoff and jitter", `Attempt ${attempt} follows a random wait of ${sim.now() - timedOutAt} ms and sends the same key, ${key}:authorize.`);
        }
        log("orders", `card hold, attempt ${attempt}`, id);
        return withTimeout(retryClock, payments.authorize({ order, customer, amountCents, idempotencyKey: idempotencyKey(`${key}:authorize`) }), VIDEO_NUMBERS.timeoutMs);
      }));
      note("orders", "circuit breaker", `The payment breaker stays ${holdBreaker.state(sim)}: one lost reply that a retry answered is not an outage.`);
      log("orders", `card hold ${answer.status}`, id);
      return answer;
    } finally {
      release();
    }
  };

  // --- the order service: the key, the core's rules, the hold, then one local transaction
  let orderSeq = 0;
  // One key is one order, also when the first try failed half way: the card hold it may have made carries
  // this order's id, and the payment company refuses the same key for another one.
  const orderIdFor = (key: IdempotencyKey): OrderId => {
    const saved = ordersDb.prepare("SELECT order_id FROM order_ids WHERE key = ?").get(key) as { order_id: string } | undefined;
    if (saved !== undefined) return orderId(saved.order_id);
    const made = orderId(`o-${String(++orderSeq).padStart(4, "0")}`);
    ordersDb.prepare("INSERT INTO order_ids VALUES (?, ?)").run(key, made);
    return made;
  };
  const inventoryLink: Link = { latencyMs: 15 };
  const remote = <T>(fn: () => T): Promise<T> => withTimeout(sim, call(sim, inventoryLink, fn), VIDEO_NUMBERS.timeoutMs);
  const checkout = (id: CorrelationId, key: IdempotencyKey): PlaceOrder => ({
    placeOrder: async (req, ctx) => {
      const staged: { order?: OrderRow; lines?: OrderLineRow[] } = {};
      const core = new OrderCore({
        orders: { save: async (order, lines) => { staged.order = order; staged.lines = lines; }, get: async () => null },
        catalog: {
          product: (p) => remote(() => {
            const row = PRODUCTS.find((x) => x.id === p);
            return row === undefined ? null : { ...row, priceCents: checkoutPrice(inventoryDb, p) }; // the price, read fresh
          }),
        },
        inventory: {
          available: (p, size) => remote(() => checkoutStock(inventoryDb, p, size)), // the stock, read fresh
          reserve: () => Promise.reject(new Error("the saga reserves stock by event, not by this call")),
          release: () => Promise.reject(new Error("the saga releases stock by event, not by this call")),
        },
        clock: () => sim.now(),
        newOrderId: () => orderIdFor(key),
      });
      const result = await core.placeOrder(req, ctx);
      const { order, lines } = staged;
      if (result.status !== "received" || order === undefined || lines === undefined) return result;
      note("orders", "synchronous call", `Price (${dollars(lines[0]!.unitCents)}) and stock (${stockOf()} pairs) are read fresh from inventory, each call limited to ${VIDEO_NUMBERS.timeoutMs} ms. The order cannot go on without them, so they are calls, not events.`);
      log("orders", "price and stock checked", id);
      const hold = await holdCard(id, order.id, order.customer, order.totalCents, key);
      if (hold.status === "declined") return { status: "rejected", reason: hold.reason };
      const items = lines.map((l) => ({ product: l.product, size: l.size, quantity: l.quantity, unitCents: l.unitCents }));
      ordersDb.exec("BEGIN");
      try {
        ordersDb.prepare("INSERT INTO orders VALUES (?, ?, 'pending', ?, ?)").run(order.id, order.customer, order.totalCents, order.createdAt);
        for (const l of lines) ordersDb.prepare("INSERT INTO order_lines VALUES (?, ?, ?, ?, ?)").run(l.order, l.product, l.size, l.quantity, l.unitCents);
        writeEvent(ordersDb, { ...meta(id), type: "OrderPlaced", order: order.id, customer: order.customer, items, totalCents: order.totalCents }, sim.now());
        writeEvent(ordersDb, { ...meta(id), type: "PaymentAuthorized", order: order.id, payment: hold.payment, amountCents: order.totalCents }, sim.now());
        ordersDb.exec("COMMIT");
      } catch (e) {
        ordersDb.exec("ROLLBACK");
        throw e;
      }
      note("orders", "transactional outbox", `${order.id} is saved as pending, with OrderPlaced and PaymentAuthorized in the same transaction. Nothing is sent yet.`);
      log("orders", `${order.id} saved as pending with its events`, id);
      return result;
    },
  });

  const takeOrder = async (req: GatewayRequest): Promise<GatewayResponse> => {
    const read = readOrderHeaders(req.headers);
    if ("error" in read) return json(400, { error: read.error });
    const { id, key, body } = read;
    // The token says who orders and whose card pays. The customer in the body is only a claim.
    if (req.headers["x-customer"] !== body.customer) return json(403, { error: "an order is placed by the customer who signed in" });
    log("orders", "order request received", id);
    const seen = ordersDb.prepare("SELECT status FROM idem_keys WHERE key = ?").get(key) as { status: string } | undefined;
    if (seen !== undefined) {
      tel.count("duplicates_rejected_total", { consumer: "orders-api" });
      note("orders", "idempotency key", keyNote(key, seen.status));
      log("orders", "same key again: saved answer returned", id);
    } else {
      note("orders", "idempotency key", `Key ${key} is stored as in-progress before any work, so a retry cannot start a second order.`);
    }
    const result = await placeOrderIdempotent(ordersDb, checkout(id, key), body, key, { nowMs: sim.now() });
    if (result.status === "received" && seen === undefined) {
      // the confirmation page: recommendations are optional, so they get a short wait and a fallback
      try {
        await withTimeout(sim, recommendations.forCustomer(body.customer), 300);
      } catch {
        tel.count("fallbacks_total", { dependency: "recommendations" });
        note("orders", "graceful degradation", `Recommendations answer 503. They are ${DEPENDENCY_CLASS.recommendations}, so the confirmation page shows the order without them.`);
        log("orders", "recommendations down: confirmation shown without them", id);
      }
    }
    return json(200, result);
  };

  // --- relays: each service's outbox is published by polling; the order relay crashes once
  let worstUnsentAgeMs = 0;
  let relayCrashed = false;
  for (const service of SERVICES) {
    const db = dbOf[service];
    const poll = (): void => {
      if (sim.now() >= HORIZON_MS) return;
      worstUnsentAgeMs = Math.max(worstUnsentAgeMs, oldestUnsentAgeMs(db, sim.now()));
      try {
        relay(db, broker, 10, { nowMs: sim.now(), crashAfterPublish: service === "orders" && !relayCrashed });
      } catch {
        relayCrashed = true;
        note("relay", "transactional outbox", "The order relay publishes OrderPlaced, then crashes before marking the row sent. The next poll publishes it again: delivery is at least once.");
      }
      sim.after(relayEveryMs, poll);
    };
    sim.after(relayEveryMs, poll);
  }

  // --- subscriptions: each service queues the events of the step 26 table that it reacts to
  const subscriptions = choreographySubscriptions();
  const wants = (service: Service, type: ShopEventType): boolean =>
    subscriptions.some((s) => s.service === service && s.on === type)
    || (service === "payment" && (type === "PaymentAuthorized" || type === "StockReservationFailed"))
    || (service === "orders" && type === "StockReservationFailed");
  const projectionEvents: ShopEvent[] = [];
  const queues: Record<Service, WorkQueue> = {
    inventory: new WorkQueue(sim), shipping: new WorkQueue(sim), payment: new WorkQueue(sim), orders: new WorkQueue(sim),
  };
  const events = new Map<string, ShopEvent>();
  const enqueuedAt = new Map<string, number>();
  const placedOrders = new Map<string, EventOf<"OrderPlaced">>(); // what shipping and email keep from OrderPlaced
  let pubsubNoted = false;
  let levelingNoted = false;
  for (const service of SERVICES) {
    broker.subscribe("orders", (e) => {
      if (e.type === "OrderPlaced") placedOrders.set(e.order, e);
      if (!wants(service, e.type) || !("order" in e)) return;
      events.set(e.id, e);
      enqueuedAt.set(e.id, sim.now());
      queues[service].send({ id: e.id, type: e.type, order: e.order }, e.order); // grouped by order
      if (e.type === "OrderPlaced" && !levelingNoted) {
        levelingNoted = true;
        note("inventory", "queue-based load leveling", `OrderPlaced waits in the inventory queue (depth ${queues.inventory.depth()}). On a sale day the queue takes the spike and the workers drain it at their own pace.`);
      }
    });
  }
  broker.subscribe("orders", (e) => {
    projectionEvents.push(e);
    projectReadModel(ordersDb, e); // the My orders read model
    if (e.type === "OrderPlaced" && !pubsubNoted) {
      pubsubNoted = true;
      note("broker", "publish/subscribe", "Every OrderPlaced on the orders topic reaches every subscriber: inventory, shipping, payment and orders queue it if they react to it, and email and the My orders projection take copies. The code that saved the order names none of them.");
    }
  });
  const emailFor: Partial<Record<ShopEventType, EmailTemplate>> = {
    OrderPlaced: "order-received", OrderConfirmed: "order-confirmed", OrderCanceled: "order-canceled",
  };
  broker.subscribe("orders", async (e) => {
    const template = emailFor[e.type];
    if (template === undefined || !("order" in e)) return;
    // Claim first, then send. A send cannot go inside consumeOnce's transaction (a second BEGIN on this
    // connection would fail), and a lookup before the send, with the row written after it, lets a second
    // copy that arrives during the send pass the lookup too. So the unique insert comes first: the copy
    // that loses it is a duplicate, whatever the relay's speed. The price: a crash between the claim and
    // the send loses that email, where the other order would send it twice. A send that throws gives the
    // claim back, so a redelivery can try again.
    try {
      emailDb.prepare("INSERT INTO processed_events VALUES ('email', ?, ?)").run(e.id, sim.now());
    } catch (error) {
      if (error instanceof Error && /UNIQUE|constraint/i.test(error.message)) return duplicate("email", e);
      throw error;
    }
    try {
      const placed = placedOrderOf(placedOrders, e.order);
      await email.send(placed.customer, template, e.order);
    } catch (error) {
      emailDb.prepare("DELETE FROM processed_events WHERE consumer = 'email' AND event = ?").run(e.id);
      throw error;
    }
    log("email", `${template} email sent`, e.correlationId);
  });

  const duplicateNoted = new Set<string>();
  const duplicate = (service: string, e: ShopEvent): void => {
    tel.count("duplicates_rejected_total", { consumer: service });
    log(service, `${e.type} ${e.id} again: already processed, skipped`, e.correlationId);
    if (duplicateNoted.has(service)) return;
    duplicateNoted.add(service);
    note(service, "idempotent consumer", `${e.type} ${e.id} arrives a second time. The insert into the processed-events table, unique per consumer and event, fails, and that turns the copy away.`);
  };

  // --- the saga by choreography: each service reacts to an event and writes the next one
  let settledAt = 0;
  let competingNoted = false;
  const handlers: Record<Service, (e: ShopEvent, worker: string) => Promise<void>> = {
    inventory: async (e, worker) => {
      if (e.type === "OrderPlaced") {
        let reserved = false;
        const fresh = await consumeOnce(inventoryDb, "inventory", e, () => {
          const item = e.items[0]!;
          const changed = inventoryDb.prepare(`UPDATE stock SET reserved = reserved + ? WHERE product = ? AND size = ?
            AND on_hand - reserved >= ?`).run(item.quantity, item.product, item.size, item.quantity).changes;
          reserved = Number(changed) === 1;
          if (reserved) {
            inventoryDb.prepare("INSERT INTO holds VALUES (?, ?, ?, ?)").run(e.order, item.product, item.size, item.quantity);
            writeEvent(inventoryDb, { ...meta(e.correlationId), type: "StockReserved", order: e.order }, sim.now());
          } else {
            writeEvent(inventoryDb, { ...meta(e.correlationId), type: "StockReservationFailed", order: e.order, reason: "sold out" }, sim.now());
          }
        }, { nowMs: sim.now() });
        if (!fresh) return duplicate("inventory", e);
        if (!competingNoted) {
          competingNoted = true;
          note("inventory", "competing consumers", `${worker}, one of 2 inventory workers, takes OrderPlaced. The message is hidden from the other worker until it is acknowledged.`);
        }
        note("inventory", "choreography", "Inventory reacts to OrderPlaced without being told to. The flow lives in the four services' subscriptions, the table in step 26.");
        note("inventory", "saga", `Step 1, reserve: 1 pair of the ${productName} in size ${SIZE} is held in inventory's own transaction, with StockReserved in its outbox.`);
        log("inventory", "1 pair reserved", e.correlationId);
      } else if (e.type === "ShipmentCanceled") {
        const fresh = await consumeOnce(inventoryDb, "inventory", e, () => {
          releaseStockOnce(inventoryDb, e.order);
          writeEvent(inventoryDb, { ...meta(e.correlationId), type: "StockReleased", order: e.order }, sim.now());
        }, { nowMs: sim.now() });
        if (!fresh) return duplicate("inventory", e);
        note("inventory", "compensating step", "The reserved pair is released, once, as a new recorded step; StockReleased goes in the outbox.");
        log("inventory", "pair released", e.correlationId);
      }
    },
    shipping: async (e) => {
      if (e.type === "StockReserved") {
        const placed = placedOrderOf(placedOrders, e.order);
        const shipment = await withTimeout(sim, warehouse.bookDelivery(e.order, placed.items, idempotencyKey(`${e.order}:book`)), VIDEO_NUMBERS.timeoutMs);
        const fresh = await consumeOnce(shippingDb, "shipping", e, () => {
          shippingDb.prepare("INSERT INTO deliveries VALUES (?, ?, 0)").run(shipment, e.order);
          writeEvent(shippingDb, { ...meta(e.correlationId), type: "ShipmentBooked", order: e.order, shipment }, sim.now());
        }, { nowMs: sim.now() });
        if (!fresh) return duplicate("shipping", e);
        note("shipping", "saga", `Step 2, book delivery: ${shipment} is booked with key ${e.order}:book, so a repeat books nothing new.`);
        log("shipping", `delivery ${shipment} booked`, e.correlationId);
      } else if (e.type === "PaymentFailed") {
        const shipment = shipmentId(deliveryOf(shippingDb, e.order).id);
        await withTimeout(sim, warehouse.cancelDelivery(shipment, idempotencyKey(`${e.order}:cancel-delivery`)), VIDEO_NUMBERS.timeoutMs);
        const fresh = await consumeOnce(shippingDb, "shipping", e, () => {
          shippingDb.prepare("UPDATE deliveries SET canceled = 1 WHERE id = ?").run(shipment);
          writeEvent(shippingDb, { ...meta(e.correlationId), type: "ShipmentCanceled", order: e.order, shipment }, sim.now());
        }, { nowMs: sim.now() });
        if (!fresh) return duplicate("shipping", e);
        note("shipping", "compensating step", `The courier booking ${shipment} is canceled; ShipmentCanceled goes in the outbox.`);
        log("shipping", `delivery ${shipment} canceled`, e.correlationId);
      }
    },
    payment: async (e) => {
      if (e.type === "PaymentAuthorized") {
        const fresh = await consumeOnce(paymentsDb, "payment", e, () => {
          paymentsDb.prepare("INSERT INTO holds VALUES (?, ?, ?)").run(e.order, e.payment, e.amountCents);
        }, { nowMs: sim.now() });
        if (!fresh) duplicate("payment", e);
        return;
      }
      if (e.type === "StockReservationFailed") {
        const hold = holdOf(paymentsDb, e.order);
        await withTimeout(sim, payments.voidAuthorization(paymentId(hold.payment_id), idempotencyKey(`${e.order}:void`)), VIDEO_NUMBERS.timeoutMs);
        const fresh = await consumeOnce(paymentsDb, "payment", e, () => {
          writeEvent(paymentsDb, { ...meta(e.correlationId), type: "PaymentVoided", order: e.order, payment: paymentId(hold.payment_id) }, sim.now());
        }, { nowMs: sim.now() });
        if (!fresh) return duplicate("payment", e);
        note("payment", "compensating step", "Stock could not be reserved, so the card authorization is voided before any capture.");
        log("payment", "authorization voided after stock reservation failed", e.correlationId);
        return;
      }
      if (e.type !== "ShipmentBooked") return;
      const hold = holdOf(paymentsDb, e.order);
      const payment = paymentId(hold.payment_id);
      try {
        // The same order as the card hold: retry, then breaker, then timeout. With the timeout outside
        // the breaker, a payment company that never answers would never count as a failure.
        await withRetry(sim, () => captureBreaker.call(sim, () => {
          if (options.captureSilentUntilMs !== undefined) {
            payments.link = { latencyMs: VIDEO_NUMBERS.normalPaymentMs, lostReply: sim.now() < options.captureSilentUntilMs ? 1 : 0 };
          }
          return withTimeout(sim, payments.capture(payment, idempotencyKey(`${e.order}:capture`)), VIDEO_NUMBERS.timeoutMs);
        }));
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 402) throw error; // anything else: redelivered later
        await withTimeout(sim, payments.voidAuthorization(payment, idempotencyKey(`${e.order}:void`)), VIDEO_NUMBERS.timeoutMs);
        const fresh = await consumeOnce(paymentsDb, "payment", e, () => {
          writeEvent(paymentsDb, { ...meta(e.correlationId), type: "PaymentFailed", order: e.order, reason: "capture declined" }, sim.now());
        }, { nowMs: sim.now() });
        if (!fresh) return duplicate("payment", e);
        note("payment", "compensating step", "The capture is refused (402). The hold is voided, and PaymentFailed starts the compensations, newest step first.");
        log("payment", "capture refused, hold voided", e.correlationId);
        return;
      }
      const fresh = await consumeOnce(paymentsDb, "payment", e, () => {
        writeEvent(paymentsDb, { ...meta(e.correlationId), type: "PaymentCaptured", order: e.order, payment, amountCents: hold.amount_cents }, sim.now());
      }, { nowMs: sim.now() });
      if (!fresh) return duplicate("payment", e);
      note("payment", "saga", `Step 3, capture ${dollars(hold.amount_cents)}: the step hardest to undo comes last, once stock and delivery are secured.`);
      log("payment", `${dollars(hold.amount_cents)} captured`, e.correlationId);
    },
    orders: async (e) => {
      if (e.type !== "PaymentCaptured" && e.type !== "StockReleased" && e.type !== "StockReservationFailed") return;
      const confirmed = e.type === "PaymentCaptured";
      const reason = e.type === "StockReservationFailed" ? e.reason : "the payment capture failed";
      const fresh = await consumeOnce(ordersDb, "orders", e, () => {
        ordersDb.prepare("UPDATE orders SET status = ? WHERE id = ?").run(confirmed ? "confirmed" : "canceled", e.order);
        writeEvent(ordersDb, confirmed
          ? { ...meta(e.correlationId), type: "OrderConfirmed", order: e.order }
          : { ...meta(e.correlationId), type: "OrderCanceled", order: e.order, reason }, sim.now());
      }, { nowMs: sim.now() });
      if (!fresh) return duplicate("orders", e);
      settledAt = sim.now();
      if (confirmed) note("orders", "saga", "The last local transaction confirms the order. No transaction ever spanned two databases.");
      else if (e.type === "StockReservationFailed") {
        note("orders", "compensating step", "No stock was reserved, so the order is canceled and the customer's authorization is voided.");
      } else {
        note("orders", "compensating step", "The order is canceled. Its history keeps every step: reserve, book, capture refused, cancel delivery, release, cancel.");
      }
      log("orders", confirmed ? "order confirmed" : "order canceled", e.correlationId);
    },
  };
  const captureBreaker = new CircuitBreaker();

  // --- workers: competing consumers on each queue, idempotent handlers, a dead-letter queue
  const dlq = new Dlq();
  const countDelivery = deliveryCounter();
  let peakDepth = 0;
  let oldestMessageAgeMs = 0;
  let workerErrors = 0; // handler errors that left a message to come back; none in these runs
  const workers: [Service, string][] = [
    ["inventory", "inventory-1"], ["inventory", "inventory-2"], ["shipping", "shipping-1"], ["payment", "payment-1"], ["orders", "orders-1"],
  ];
  for (const [service, name] of workers) {
    const queue = queues[service];
    const poll = async (): Promise<void> => {
      if (sim.now() >= HORIZON_MS) return;
      peakDepth = Math.max(peakDepth, queue.depth());
      const lease = queue.receive(VISIBILITY_MS, name);
      if (lease === null) {
        sim.after(POLL_EVERY_MS, poll);
        return;
      }
      oldestMessageAgeMs = Math.max(oldestMessageAgeMs, sim.now() - (enqueuedAt.get(lease.item.id) ?? sim.now()));
      const attempt = countDelivery(lease.item);
      const e = events.get(lease.item.id);
      // moved to the DLQ with its error and attempt count, not deleted
      const deadLetter = (error: Error, what: string): void => {
        dlq.entries.push({ message: lease.item, error: error.message, attempts: attempt, at: sim.now() });
        queue.ack(lease.item.id, lease.token);
        const pages = ALERTS.some((a) => a.signal === "dlq_depth");
        note(service, "dead-letter queue", `${what}, so it moves to the DLQ with its error and attempt count${pages ? ", and dlq_depth pages someone" : ""}.`);
      };
      try {
        if (e === undefined) {
          // Not one of the events this run published: the message the demonstration staged below.
          // Look its product up in the catalog; a product that does not exist can never be processed.
          if (!PRODUCTS.some((p) => p.id === lease.item.product)) throw new NonRetryableError(`no product ${lease.item.product ?? "?"}`);
          throw new Error(`no event ${lease.item.id} was published`);
        }
        await handlers[service](e, name);
        queue.ack(lease.item.id, lease.token);
      } catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error));
        if (failure instanceof NonRetryableError) {
          deadLetter(failure, `A message from an old app names product ${lease.item.product}. Delivery ${attempt} fails with ${failure.name} (${failure.message}), an error no retry can fix`);
        } else if (attempt >= MAX_DELIVERIES) {
          deadLetter(failure, `${lease.item.type} ${lease.item.id} used up its ${MAX_DELIVERIES} deliveries on errors a retry might have cleared, the last one ${failure.message}`);
        } else {
          // any other error: the message reappears when its visibility timeout ends
          workerErrors += 1;
          tel.log("error", `${service} handler failed on delivery ${attempt}: ${failure.message}`, { correlationId: e?.correlationId ?? ANA_ID, component: service });
        }
      }
      sim.after(1, poll);
    };
    sim.after(POLL_EVERY_MS, poll);
  }
  // A sale-day message the shop cannot process, put on the queue by hand: an old app names a product id
  // the catalog does not have. The worker looks the product up in PRODUCTS and finds no p99.
  sim.at(TAP_AT_MS + 500, () => queues.inventory.send({ id: "old-app-1", type: "OrderPlaced", product: "p99" }));

  // --- the timeline: shoppers open the page, a scraper hits the limit, Ana taps, Ana opens My orders
  let shopperViews = 0;
  let scraperAnswers = 0;
  sim.at(0, async () => {
    const views = await Promise.all(Array.from({ length: SHOPPERS }, () => productPage()));
    shopperViews = views.length; // what the run actually served, not the configured crowd
    const view = views[0]!;
    note("catalog", "cache-aside", `The ${view.name} page: ${dollars(view.priceCents)}, ${view.available} pairs across sizes. A miss reads the database once and leaves a copy in the cache.`);
    note("catalog", "request coalescing", `${shopperViews} shoppers open the page in the same moment and share one load, so the database is read ${cache.databaseReads()} time.`);
    note("catalog", "TTL jitter", `The copy lives 1 hour plus a random ${Math.round((ttlMs - VIDEO_NUMBERS.productTtlMs) / 1000)} s, so products loaded together do not all expire in the same second.`);
  });
  sim.at(500, async () => {
    const answers = await Promise.all(Array.from({ length: SCRAPER_REQUESTS }, () =>
      edge({ path: `/products/${TRAIL_RUNNER}`, headers: { authorization: `Bearer ${SCRAPER_TOKEN}` } })));
    scraperAnswers = answers.length; // what the gateway actually answered
    const refused = answers.filter((a) => a.status === 429);
    note("gateway", "rate limiting (token bucket)", `A scraper sends ${scraperAnswers} requests at once. The bucket of ${VIDEO_NUMBERS.bucketSize} lets ${answers.length - refused.length} through and answers ${refused.length} with 429 and Retry-After ${refused[0]?.headers["retry-after"]}.`);
  });

  const ANA_ID = correlationId("cid-ana-1");
  const KEY = idempotencyKey("k-ana-1");
  const request: OrderRequest = { customer: ANA, items: [{ product: TRAIL_RUNNER, size: SIZE, quantity: 1 }] };
  const tap: GatewayRequest = {
    method: "POST",
    path: "/orders",
    headers: { authorization: `Bearer ${ANA_TOKEN}`, "idempotency-key": KEY, "x-correlation-id": ANA_ID, "x-order": JSON.stringify(request) },
  };
  const phoneLink: Link = { latencyMs: 150 };
  let placed: PlaceOrderResult | undefined;
  sim.at(TAP_AT_MS, async () => {
    log("phone", "Place Order tapped", ANA_ID);
    phoneLink.lostReply = 1; // a tunnel: the shop's answer never reaches the phone
    const send = () => withTimeout(sim, call(sim, phoneLink, () => edge(tap)), PHONE_PATIENCE_MS);
    let answer: GatewayResponse;
    try {
      answer = await send();
    } catch {
      phoneLink.lostReply = 0;
      tel.count("timeouts_total", { caller: "phone" });
      note("phone", "timeout", `No answer after ${PHONE_PATIENCE_MS / 1000} s: the phone sends the order again, with the same key and correlation id.`);
      log("phone", "no answer: sending again with the same key", ANA_ID);
      answer = await send();
    }
    placed = JSON.parse(answer.body) as PlaceOrderResult;
    log("phone", `confirmation shown: ${placed.status}`, ANA_ID);
  });
  let competingOrder: OrderId | undefined;
  if (options.raceForLastUnit) {
    const competingId = correlationId("cid-ana-race-2");
    const competingKey = idempotencyKey("k-ana-race-2");
    sim.at(TAP_AT_MS + 1, async () => {
      const answer = await edge({
        method: "POST",
        path: "/orders",
        headers: {
          authorization: `Bearer ${ANA_TOKEN}`,
          "idempotency-key": competingKey,
          "x-correlation-id": competingId,
          "x-order": JSON.stringify(request),
        },
      });
      const result = JSON.parse(answer.body) as PlaceOrderResult;
      if (result.status === "received") competingOrder = result.order;
    });
  }

  const alsoAnswers: GatewayResponse[] = [];
  for (const [i, extra] of (options.also ?? []).entries()) {
    sim.at(extra.atMs, async () => {
      alsoAnswers[i] = await edge({ method: "POST", path: "/orders", headers: { "x-correlation-id": `cid-also-${i + 1}`, ...extra.headers } })
        .catch(() => json(503, { error: "try again later" }));
    });
  }

  let final: MyOrdersRow | undefined;
  sim.at(MY_ORDERS_AT_MS, () => {
    final = myOrdersReadModel(ordersDb, ANA).find((r) => placed?.status === "received" && r.order === placed.order);
    note("my orders", "CQRS read model", `My orders is one query on order_summary, which a projection of the events keeps: ${final?.status}, payment ${final?.payment}.`);
    log("my orders", `My orders shows ${final?.order} as ${final?.status}`, ANA_ID);
    const components = new Set(tel.logs.map((l) => l.component)).size;
    note("ops", "observability", `${tel.logs.length} log lines from ${components} components share the id ${ANA_ID}; dlq_depth is ${dlq.depth()}.`);
  });

  await sim.run(HORIZON_MS);
  if (placed?.status !== "received" || final === undefined) throw new Error(`the order did not reach My orders: ${JSON.stringify(placed)}`);
  const competingFinal = competingOrder === undefined
    ? undefined
    : myOrdersReadModel(ordersDb, ANA).find((r) => r.order === competingOrder);
  if (competingOrder !== undefined && competingFinal === undefined) {
    throw new Error(`the competing order did not reach My orders: ${competingOrder}`);
  }

  const counted = (name: string) => tel.metrics.filter((m) => m.name === name).length;
  const stateCode = (s: BreakerState) => ({ closed: 0, "half-open": 1, open: 2 })[s];
  const values: Record<string, number> = {
    gateway_429_total: counted("gateway_429_total"),
    outbox_oldest_unsent_age_ms: worstUnsentAgeMs,
    queue_depth: peakDepth,
    queue_oldest_message_age_ms: oldestMessageAgeMs,
    dlq_depth: dlq.depth(),
    duplicates_rejected_total: counted("duplicates_rejected_total"),
    timeouts_total: counted("timeouts_total"),
    first_attempts_total: counted("first_attempts_total"),
    retries_total: counted("retries_total"),
    breaker_state: Math.max(stateCode(holdBreaker.state(sim)), stateCode(captureBreaker.state(sim))),
    bulkhead_rejections_total: counted("bulkhead_rejections_total"),
    fallbacks_total: counted("fallbacks_total"),
  };
  const order = placed.order;
  return {
    order,
    ...(competingOrder === undefined || competingFinal === undefined ? {} : { competingCheckout: { order: competingOrder, final: competingFinal } }),
    projectionEvents,
    steps,
    logs: tel.logs,
    final,
    signals: Object.fromEntries(SIGNALS.map((s) => [s, values[s] ?? 0])),
    emails: email.sent.map((s) => ({ template: s.template, order: s.order, at: s.at })),
    facts: {
      orders: (ordersDb.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number }).n,
      charges: payments.charges(order),
      captures: payments.captures(order),
      deliveries: warehouse.deliveries(order),
      stockBefore,
      stockAfter: stockOf(),
      productPageViews: shopperViews,
      productPageReads: cache.databaseReads(),
      productTtlSeconds: Math.round(ttlMs / 1000),
      scraperRequests: scraperAnswers,
      dlqAttempts: dlq.entries[0]?.attempts ?? 0,
      brokerHandlerErrors: broker.handlerErrors,
      workerErrors,
      breakerOutcomes: holdBreaker.outcomes.length + captureBreaker.outcomes.length,
    },
    doneAtMs: settledAt,
    alsoAnswers,
    alsoCharges: alsoAnswers.flatMap((a) => {
      const body = JSON.parse(a.body) as { status?: string; order?: OrderId };
      return body.status === "received" && body.order !== undefined ? [payments.charges(body.order)] : [];
    }),
  };
}
