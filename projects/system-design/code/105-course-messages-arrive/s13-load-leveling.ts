// Step 13, queue-based load leveling. The sale brings 10,000 orders in five minutes at 2,000 a
// minute. Inventory can reserve about 1,000 a minute. Sent straight at inventory, half the orders
// are refused. Put a queue between them and the producer accepts all 10,000 while the consumer
// takes its time; the queue and the drain time are what the code prints.
import { productId } from "./contract.ts";
import type { OrderId, OrderRequest } from "./contract.ts";
import { Sim } from "./sim.ts";
import { VIDEO_NUMBERS } from "./shop.ts";

export interface SaleResult {
  rejected: number;
  processed: number;
  peakDepth: number;
  drainedAtMs: number;
}

export interface SaleOptions { consumerDownMs?: number }

// One pair per order, chosen from the seed products. The product does not affect the counts; it
// makes each queued item a real order request rather than an empty token.
function request(n: number, seed: number): OrderRequest {
  return {
    customer: `c0${(n % 5) + 1}` as OrderRequest["customer"],
    items: [{ product: productId(`p${String(((n + seed) % 12) + 1).padStart(2, "0")}`), size: 42, quantity: 1 }],
  };
}

export async function sale(mode: "direct" | "queue", seed: number, opts: SaleOptions = {}): Promise<SaleResult> {
  const sim = new Sim(seed);
  const { saleOrders, saleMinutes, reservationsPerMinute } = VIDEO_NUMBERS;
  const arrivalEveryMs = (saleMinutes * 60_000) / saleOrders; // 30 ms, or 2,000 a minute
  const serviceEveryMs = 60_000 / reservationsPerMinute; // 60 ms, or 1,000 a minute
  const down = opts.consumerDownMs ?? 0;
  let rejected = 0, processed = 0, peakDepth = 0, drainedAtMs = 0;
  const waiting: { id: OrderId; req: OrderRequest; enqueuedAt: number }[] = [];

  for (let n = 0; n < saleOrders; n += 1) {
    sim.at(n * arrivalEveryMs, () => {
      if (mode === "direct") {
        // a service slot exists at 0 ms and then every 60 ms
        const capacity = Math.floor((sim.now() + serviceEveryMs) / serviceEveryMs);
        if (processed < capacity) {
          processed += 1;
          drainedAtMs = sim.now();
        } else {
          rejected += 1; // the customer hears "out of stock" although the shelves are full
        }
        return;
      }
      waiting.push({
        id: `o-${String(n + 1).padStart(5, "0")}` as OrderId,
        req: request(n, seed),
        enqueuedAt: sim.now(),
      });
      peakDepth = Math.max(peakDepth, waiting.length);
    });
  }

  if (mode === "queue") {
    // Enough service ticks to drain the whole spike, plus room for a consumer outage.
    for (let j = 1; j <= saleOrders; j += 1) {
      sim.at(j * serviceEveryMs + down, () => {
        if (waiting.length === 0) return;
        waiting.shift(); // one reservation per tick, in arrival order
        processed += 1;
        if (processed === saleOrders) drainedAtMs = sim.now();
      });
    }
  }

  await sim.run();
  return { rejected, processed, peakDepth, drainedAtMs };
}
