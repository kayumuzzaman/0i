// Step 4, microservices and when they are worth it. The same orders twice: once with inventory as a
// module (a function call inside one process), once with inventory split out as its own service
// behind a network link. The order is saved after the reservation answers, and there is still no
// timeout, so a lost reply leaves a reservation with no order and a customer waiting for ever.
import { orderId } from "./contract.ts";
import type { LineItem, OrderId } from "./contract.ts";
import { PRODUCTS } from "./shop.ts";
import { call, Sim } from "./sim.ts";
import type { Link } from "./sim.ts";

export interface SplitResult { saved: number; rejected: number; stuck: number; reservedWithoutOrder: number }

interface Order { id: OrderId; items: LineItem[] }

// One pair per order, chosen at random; the same orders for the same seed.
function makeOrders(sim: Sim, count: number): Order[] {
  return Array.from({ length: count }, (_, i) => {
    const p = PRODUCTS[Math.floor(sim.random() * PRODUCTS.length)]!;
    const size = p.sizes[Math.floor(sim.random() * p.sizes.length)]!;
    return { id: orderId(`o-${String(i + 1).padStart(4, "0")}`), items: [{ product: p.id, size, quantity: 1, unitCents: p.priceCents }] };
  });
}

// The stockroom has plenty of every shoe, so every rejection below comes from the network, not an empty shelf.
type Reserve = (sim: Sim, reserveHere: () => boolean) => Promise<boolean>;

async function simulate(seed: number, count: number, reserve: Reserve): Promise<SplitResult> {
  const sim = new Sim(seed);
  const orders = makeOrders(sim, count);
  const reserved = new Set<OrderId>();
  const saved = new Set<OrderId>();
  let rejected = 0, finished = 0;
  orders.forEach((o, i) => {
    sim.at(i * 60, () => {
      const place = async () => {
        try {
          await reserve(sim, () => { reserved.add(o.id); return true; });
          saved.add(o.id); // the order is saved once the reservation has answered
        } catch {
          rejected += 1; // the customer sees an error and nothing is saved
        }
      };
      void place().then(() => { finished += 1; });
    });
  });
  await sim.run();
  return {
    saved: saved.size,
    rejected,
    stuck: count - finished,
    reservedWithoutOrder: [...reserved].filter((id) => !saved.has(id)).length,
  };
}

// Inventory as a module: a function call. It cannot be lost on the way, so it cannot half happen.
export function runMonolith(opts: { seed: number; orders: number }): Promise<SplitResult> {
  return simulate(opts.seed, opts.orders, async (_sim, reserveHere) => reserveHere());
}

// Inventory as a service: the same reservation, over a link that can be down or lose the reply.
export function runSplit(opts: { seed: number; orders: number; link: Link }): Promise<SplitResult> {
  return simulate(opts.seed, opts.orders, (sim, reserveHere) => call(sim, opts.link, reserveHere));
}
