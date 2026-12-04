// Step 10, choosing a call or an event. Four questions decide it. An answer the caller needs before
// it can go on, or a failure that must fail the caller, means a call. Work that can wait, or that
// several services will react to, means an event. placeWithCardHold shows what a wrong answer costs.
import { idempotencyKey } from "./contract.ts";
import type { CustomerId, LineItem, OrderId, PaymentPort } from "./contract.ts";
import type { Sim } from "./sim.ts";
import type { Broker } from "./world.ts";
import { placeOrderPublish } from "./s09-pubsub.ts";
import type { OrderState } from "./s09-pubsub.ts";

export interface DecisionQuestions {
  needAnswerToContinue: boolean;
  couldWaitAnHour: boolean;
  failureShouldFailCaller: boolean;
  manyReactors: boolean;
}

export type DecisionKind = "call" | "event";

export function decide(q: DecisionQuestions): DecisionKind {
  if (q.needAnswerToContinue) return "call";
  if (q.failureShouldFailCaller) return "call";
  if (q.couldWaitAnHour || q.manyReactors) return "event";
  return "call";
}

export interface ShopDependency extends DecisionQuestions { name: string }

// The checkout's six dependencies. Email, packing and loyalty all react to the same OrderPlaced
// fact, and none of them has to finish before the customer sees the order.
export const SHOP_DEPENDENCIES: readonly ShopDependency[] = [
  { name: "price", needAnswerToContinue: true, couldWaitAnHour: false, failureShouldFailCaller: true, manyReactors: false },
  { name: "stock", needAnswerToContinue: true, couldWaitAnHour: false, failureShouldFailCaller: true, manyReactors: false },
  { name: "card hold", needAnswerToContinue: true, couldWaitAnHour: false, failureShouldFailCaller: true, manyReactors: false },
  { name: "email", needAnswerToContinue: false, couldWaitAnHour: true, failureShouldFailCaller: false, manyReactors: true },
  { name: "packing", needAnswerToContinue: false, couldWaitAnHour: true, failureShouldFailCaller: false, manyReactors: true },
  { name: "loyalty points", needAnswerToContinue: false, couldWaitAnHour: true, failureShouldFailCaller: false, manyReactors: true },
];

export interface HoldOutcome {
  told: "received" | "declined"; // what the customer is told when the checkout answers
  toldAtMs: number;
  state: "received" | "canceled"; // what the order is once the hold has been tried
  settledAtMs: number;
}

// The card hold placed either way. As a call, the checkout waits for the payment company and a
// declined card stops the order before anything is promised. As an event, the checkout publishes
// OrderPlaced and answers "received" at once; the hold runs when the event arrives, and a decline,
// or a payment company that cannot be reached, has to take back a promise the customer has already seen.
export async function placeWithCardHold(
  as: DecisionKind, sim: Sim, broker: Broker, payments: PaymentPort,
  deps: { order: OrderId; customer: CustomerId; items: LineItem[] },
): Promise<HoldOutcome> {
  const amountCents = deps.items.reduce((sum, i) => sum + i.quantity * i.unitCents, 0);
  const hold = (order: OrderId, customer: CustomerId) =>
    payments.authorize({ order, customer, amountCents, idempotencyKey: idempotencyKey(`hold-${order}`) });

  if (as === "call") {
    const result = await hold(deps.order, deps.customer);
    const ok = result.status === "authorized";
    return { told: ok ? "received" : "declined", toldAtMs: sim.now(), state: ok ? "received" : "canceled", settledAtMs: sim.now() };
  }

  const state: OrderState = new Map();
  const settled = new Promise<void>((resolve) => {
    broker.subscribe("orders", async (e) => {
      if (e.type !== "OrderPlaced" || e.order !== deps.order) return;
      try {
        const result = await hold(e.order, e.customer);
        if (result.status === "declined") state.set(e.order, "canceled");
      } catch {
        state.set(e.order, "canceled"); // no hold could be placed, so the promise is taken back too
      } finally {
        resolve();
      }
    });
  });
  const placed = await placeOrderPublish(sim, broker, { ...deps, state });
  const toldAtMs = sim.now();
  await settled;
  return { told: placed.status, toldAtMs, state: state.get(deps.order) === "canceled" ? "canceled" : "received", settledAtMs: sim.now() };
}
