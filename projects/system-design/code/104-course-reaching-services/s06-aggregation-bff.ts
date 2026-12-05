// Step 6, aggregation and a backend for each client. The phone asks for three account-page pieces
// one after another, paying a slow round trip each time. The gateway asks in parallel, gives every
// piece a time limit and drops the late one. Two BFFs then shape what web and mobile actually need.
import type { Link, Sim } from "./sim.ts";
import { call } from "./sim.ts";
import type { ProductId } from "./contract.ts";

export interface AccountServices {
  orders: Link;       // recent orders, 120 ms in the test
  card: Link;         // saved card, 80 ms
  recommendations: Link; // "customers also bought", 1800 ms
  phone: Link;        // one phone round trip, 300 ms
}

export interface AccountPage {
  orders: { id: string; name: string; totalCents: number }[];
  card: { last4: string; brand: string } | null;
  recommendations: ProductId[];
  elapsedMs: number;   // as the phone sees it
  gatewayMs: number;   // as the gateway sees it
  roundTrips: number;
}

export interface BffResult { status: number; body: string; bytes: number; elapsedMs: number }

const recentOrders = [
  { id: "o-1001", name: "Trail runner", totalCents: 9000 },
  { id: "o-1002", name: "Court classic", totalCents: 7500 },
];
const savedCard = { last4: "4242", brand: "visa" };
const picks: ProductId[] = ["p01", "p02", "p03"] as ProductId[];

// The obvious version: three calls from the phone, each with its own 300 ms round trip, waited for
// in sequence. One slow piece holds the whole page up, and each failure needs its own handling.
export async function accountPageFromApp(sim: Sim, svcs: AccountServices): Promise<AccountPage> {
  const started = sim.now();
  const overPhone = async <T>(inner: Link, work: () => T | Promise<T>): Promise<T> =>
    call(sim, svcs.phone, () => call(sim, inner, work));

  const orders = await overPhone(svcs.orders, () => recentOrders);
  const card = await overPhone(svcs.card, () => savedCard);
  const recommendations = await overPhone(svcs.recommendations, () => picks);
  return { orders, card, recommendations, elapsedMs: sim.now() - started, gatewayMs: 0, roundTrips: 3 };
}

// Gateway aggregation: one phone round trip, three calls at once, and a deadline per piece. The
// late recommendations are left out rather than holding the page up, and so is a piece that fails.
export async function accountPageAggregated(sim: Sim, svcs: AccountServices, limitMs: number): Promise<AccountPage> {
  const started = sim.now();
  const ask = async <T>(inner: Link, work: () => T | Promise<T>): Promise<T | null> => {
    // a piece that fails is treated like a piece that is late: the page goes on without it
    const answer = call(sim, inner, work).then((value) => ({ value, missing: false }), () => ({ value: null, missing: true }));
    const expired = sim.sleep(limitMs).then(() => ({ value: null, missing: true }));
    const first = await Promise.race([answer, expired]);
    return first.missing ? null : first.value;
  };
  let gatewayMs = 0;
  const page = await call(sim, svcs.phone, async () => {
    const gatewayStarted = sim.now();
    const [orders, card, recommendations] = await Promise.all([
      ask(svcs.orders, () => recentOrders),
      ask(svcs.card, () => savedCard),
      ask(svcs.recommendations, () => picks),
    ]);
    gatewayMs = sim.now() - gatewayStarted;
    return { orders: orders ?? [], card, recommendations: recommendations ?? [] };
  });
  return { ...page, elapsedMs: sim.now() - started, gatewayMs, roundTrips: 1 };
}

const json = (value: object): BffResult => {
  const body = JSON.stringify(value);
  return { status: 200, body, bytes: Buffer.byteLength(body), elapsedMs: 0 };
};

// Web gets the full page: order names and totals, the whole card and the picks. It is the larger body.
export async function webBff(sim: Sim, svcs: AccountServices, limitMs = 300): Promise<BffResult> {
  const page = await accountPageAggregated(sim, svcs, limitMs);
  const result = json({ orders: page.orders, card: page.card, alsoBought: page.recommendations });
  return { ...result, elapsedMs: page.elapsedMs };
}

// Mobile gets short rows, the last four digits and no picks. Same services, smaller answer.
export async function mobileBff(sim: Sim, svcs: AccountServices, limitMs = 300): Promise<BffResult> {
  const page = await accountPageAggregated(sim, svcs, limitMs);
  const result = json({ orders: page.orders.slice(0, 2).map((o) => ({ id: o.id, total: o.totalCents })), card: page.card?.last4 });
  return { ...result, elapsedMs: page.elapsedMs };
}
