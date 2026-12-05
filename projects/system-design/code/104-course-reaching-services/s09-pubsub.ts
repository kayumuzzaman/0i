// Step 9, publish and subscribe. The order service saves the order and publishes one past-tense
// fact to the orders topic. It does not wait for the email company or learn who is listening.
// The price is that the work after the publish happens later, can happen twice and can fail to
// happen at all.
import { correlationId, eventId } from "./contract.ts";
import type { CustomerId, LineItem, NotificationPort, OrderId, ShopEvent } from "./contract.ts";
import type { Sim } from "./sim.ts";
import type { Broker } from "./world.ts";

export type OrderState = Map<OrderId, "received" | "reserved" | "canceled">;

export interface PublishDeps {
  order: OrderId;
  customer: CustomerId;
  items: LineItem[];
  state?: OrderState;
}

export interface PublishResult {
  status: "received";
  order: OrderId;
  published: number;
  at: number;
}

let eventNumber = 0;

export async function placeOrderPublish(sim: Sim, broker: Broker, deps: PublishDeps): Promise<PublishResult> {
  const n = ++eventNumber;
  const event: ShopEvent = {
    id: eventId(`e-${String(n).padStart(4, "0")}`),
    at: sim.now(),
    correlationId: correlationId(`pub-${n}`),
    type: "OrderPlaced",
    order: deps.order,
    customer: deps.customer,
    items: deps.items,
    totalCents: deps.items.reduce((sum, i) => sum + i.quantity * i.unitCents, 0),
  };
  deps.state?.set(deps.order, "received");
  broker.publish("orders", event);
  return { status: "received", order: deps.order, published: broker.published, at: sim.now() };
}

// Inventory reacts to the same fact by reserving the pair, a moment after the publish.
export function inventorySubscriber(state: OrderState): (e: ShopEvent) => void {
  return (e) => {
    if (e.type === "OrderPlaced" && state.get(e.order) === "received") state.set(e.order, "reserved");
  };
}

// Notification reacts by sending the email. Its five-second company call is nobody else's wait.
export function emailSubscriber(mail: NotificationPort): (e: ShopEvent) => Promise<void> {
  return async (e) => {
    if (e.type === "OrderPlaced") await mail.send(e.customer, "order-received", e.order);
  };
}

// Shipping books the packing request. Like every subscriber, it is not named in the order code.
export function shippingSubscriber(booked: Set<OrderId>): (e: ShopEvent) => void {
  return (e) => {
    if (e.type === "OrderPlaced") booked.add(e.order);
  };
}

// The fourth subscriber, added "next month" without touching placeOrderPublish.
export function loyaltySubscriber(points: Map<CustomerId, number>): (e: ShopEvent) => void {
  return (e) => {
    if (e.type === "OrderPlaced") points.set(e.customer, (points.get(e.customer) ?? 0) + 10);
  };
}
