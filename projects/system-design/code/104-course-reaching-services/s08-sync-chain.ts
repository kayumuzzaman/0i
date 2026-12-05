// Step 8, synchronous calls. The order service asks inventory, then notification, then shipping,
// and waits for each answer before moving on. When the notification service is down the whole
// chain fails, even though a pair could be reserved and a courier could be booked.
import { call } from "./sim.ts";
import type { Link, Sim } from "./sim.ts";
import type { CustomerId, OrderId } from "./contract.ts";

export interface SyncDeps {
  order: OrderId;
  customer: CustomerId;
  inventory: Link;
  email: Link;
  shipping: Link;
  loyalty?: Link; // the call added "next month"
}

export interface SyncResult {
  status: "received" | "failed";
  reason?: string;
  latencyMs: number;
  calls: string[];
}

export async function placeOrderSyncChain(sim: Sim, deps: SyncDeps): Promise<SyncResult> {
  const started = sim.now();
  const calls: string[] = [];
  try {
    await call(sim, deps.inventory, () => { calls.push("inventory"); return true; });
    await call(sim, deps.email, () => { calls.push("email"); return true; });
    await call(sim, deps.shipping, () => { calls.push("shipping"); return "shp-0001"; });
    if (deps.loyalty) await call(sim, deps.loyalty, () => { calls.push("loyalty"); return true; });
    return { status: "received", calls, latencyMs: sim.now() - started };
  } catch (e) {
    return {
      status: "failed",
      reason: e instanceof Error ? e.message : "the call failed",
      calls,
      latencyMs: sim.now() - started,
    };
  }
}
