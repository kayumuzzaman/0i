// Course kernel file: keep identical in code/103-… to code/108-… (checked by test108.ts).
// The world outside our code: a payment company, a warehouse that books couriers, an email sender,
// a recommendation service and a message broker. Every call goes over a simulated network link, so
// it takes time and can be lost. `link` is public: a step changes it to stage an outage.
import { HttpError, paymentId, shipmentId } from "./contract.ts";
import type {
  Cents, CustomerId, EmailTemplate, IdempotencyKey, LineItem, NotificationPort, OrderId, PaymentId, PaymentPort,
  PaymentRequest, PaymentResult, ProductId, RecommendationPort, ShipmentId, ShippingPort, ShopEvent,
} from "./contract.ts";
import { CUSTOMERS, PRODUCTS } from "./shop.ts";
import { call } from "./sim.ts";
import type { Link, Sim } from "./sim.ts";

const bump = <K>(counts: Map<K, number>, key: K) => counts.set(key, (counts.get(key) ?? 0) + 1);

interface Payment {
  id: PaymentId;
  order: OrderId;
  amountCents: Cents;
  state: "authorized" | "captured" | "voided";
  refundedCents: Cents;
}

// Holds money on a card at checkout, then captures, voids or refunds it. Like a real payment API, it
// remembers each idempotency key: a repeat gets the saved answer, and the same key with a different
// request is refused with 422. Errors are not saved, so a retry after an error can succeed.
export class PaymentCompany implements PaymentPort {
  link: Link;
  captureFails = false; // while on, every capture is refused with 402 (the saga's failure case)
  #sim: Sim;
  #payments = new Map<PaymentId, Payment>();
  #answers = new Map<string, { request: string; answer: unknown }>();
  #charges = new Map<OrderId, number>();
  #captures = new Map<OrderId, number>();
  #refunds = new Map<OrderId, number>();

  constructor(sim: Sim, link: Link = { latencyMs: 20 }) {
    this.#sim = sim;
    this.link = link;
  }

  authorize(r: PaymentRequest): Promise<PaymentResult> {
    return call(this.#sim, this.link, () =>
      this.#once("authorize", r.idempotencyKey, [r.order, r.customer, r.amountCents], (): PaymentResult => {
        if (!Number.isInteger(r.amountCents) || r.amountCents <= 0) throw new HttpError(400, "the amount must be a positive whole number of cents");
        const card = CUSTOMERS.find((c) => c.id === r.customer)?.card;
        if (card === undefined) return { status: "declined", reason: "no card on file" };
        if (card === "card_declines") return { status: "declined", reason: "card declined" };
        const id = paymentId(`pay-${String(this.#payments.size + 1).padStart(4, "0")}`);
        this.#payments.set(id, { id, order: r.order, amountCents: r.amountCents, state: "authorized", refundedCents: 0 });
        bump(this.#charges, r.order);
        return { status: "authorized", payment: id };
      }),
    );
  }

  capture(p: PaymentId, key: IdempotencyKey): Promise<void> {
    return call(this.#sim, this.link, () =>
      this.#once("capture", key, [p], () => {
        const pay = this.#find(p);
        if (pay.state === "voided") throw new HttpError(409, "the hold was voided");
        if (pay.state === "captured") throw new HttpError(409, "already captured");
        if (this.captureFails) throw new HttpError(402, "capture declined");
        pay.state = "captured";
        bump(this.#captures, pay.order);
      }),
    );
  }

  voidAuthorization(p: PaymentId, key: IdempotencyKey): Promise<void> {
    return call(this.#sim, this.link, () =>
      this.#once("void", key, [p], () => {
        const pay = this.#find(p);
        if (pay.state === "captured") throw new HttpError(409, "already captured: refund it instead");
        pay.state = "voided";
      }),
    );
  }

  refund(p: PaymentId, amountCents: Cents, key: IdempotencyKey): Promise<void> {
    return call(this.#sim, this.link, () =>
      this.#once("refund", key, [p, amountCents], () => {
        const pay = this.#find(p);
        if (pay.state !== "captured") throw new HttpError(409, "nothing was captured");
        if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > pay.amountCents - pay.refundedCents) {
          throw new HttpError(409, "more than was captured");
        }
        pay.refundedCents += amountCents;
        bump(this.#refunds, pay.order);
      }),
    );
  }

  charges(order: OrderId): number {
    return this.#charges.get(order) ?? 0;
  }

  captures(order: OrderId): number {
    return this.#captures.get(order) ?? 0;
  }

  refunds(order: OrderId): number {
    return this.#refunds.get(order) ?? 0;
  }

  #find(p: PaymentId): Payment {
    const pay = this.#payments.get(p);
    if (!pay) throw new HttpError(404, `no payment ${p}`);
    return pay;
  }

  #once<T>(operation: string, key: IdempotencyKey, request: unknown[], work: () => T): T {
    const slot = `${operation}:${key}`;
    const body = JSON.stringify(request);
    const saved = this.#answers.get(slot);
    if (saved) {
      if (saved.request !== body) throw new HttpError(422, `idempotency key ${key} was used for a different request`);
      return saved.answer as T;
    }
    const answer = work();
    this.#answers.set(slot, { request: body, answer });
    return answer;
  }
}

// Books a courier for an order. The same key books once; canceling is safe to repeat.
export class Warehouse implements ShippingPort {
  link: Link;
  bookingFails = false; // while on, every booking is refused with 409 (no courier slot)
  #sim: Sim;
  #shipments = new Map<ShipmentId, { order: OrderId; canceled: boolean }>();
  #byKey = new Map<IdempotencyKey, ShipmentId>();

  constructor(sim: Sim, link: Link = { latencyMs: 20 }) {
    this.#sim = sim;
    this.link = link;
  }

  bookDelivery(order: OrderId, items: LineItem[], key: IdempotencyKey): Promise<ShipmentId> {
    return call(this.#sim, this.link, () => {
      const booked = this.#byKey.get(key);
      if (booked !== undefined) return booked;
      if (items.length === 0) throw new HttpError(400, "nothing to ship");
      if (this.bookingFails) throw new HttpError(409, "no courier slot");
      const id = shipmentId(`shp-${String(this.#shipments.size + 1).padStart(4, "0")}`);
      this.#shipments.set(id, { order, canceled: false });
      this.#byKey.set(key, id);
      return id;
    });
  }

  // the key is part of the port; canceling is idempotent without it
  cancelDelivery(s: ShipmentId, _key: IdempotencyKey): Promise<void> {
    return call(this.#sim, this.link, () => {
      const shipment = this.#shipments.get(s);
      if (!shipment) throw new HttpError(404, `no shipment ${s}`);
      shipment.canceled = true;
    });
  }

  deliveries(order: OrderId): number {
    let n = 0;
    for (const s of this.#shipments.values()) if (s.order === order && !s.canceled) n += 1;
    return n;
  }
}

// Sends the shop's emails; `sent` is the outbox a test reads.
export class EmailSender implements NotificationPort {
  link: Link;
  readonly sent: { to: CustomerId; template: EmailTemplate; order: OrderId; at: number }[] = [];
  #sim: Sim;

  constructor(sim: Sim, link: Link = { latencyMs: 20 }) {
    this.#sim = sim;
    this.link = link;
  }

  send(to: CustomerId, template: EmailTemplate, order: OrderId): Promise<void> {
    return call(this.#sim, this.link, () => {
      this.sent.push({ to, template, order, at: this.#sim.now() });
    });
  }
}

// "Customers also bought": three products, the same for a customer on every run.
export class RecommendationService implements RecommendationPort {
  link: Link;
  #sim: Sim;

  constructor(sim: Sim, link: Link = { latencyMs: 20 }) {
    this.#sim = sim;
    this.link = link;
  }

  forCustomer(c: CustomerId): Promise<ProductId[]> {
    return call(this.#sim, this.link, () => {
      const start = Math.max(0, CUSTOMERS.findIndex((x) => x.id === c)) * 3;
      return [0, 1, 2].map((k) => PRODUCTS[(start + k) % PRODUCTS.length]!.id);
    });
  }
}

type Handler = (e: ShopEvent) => void | Promise<void>;

// The simplest broker: each message goes once to each subscriber after a short delay. There are no
// acknowledgements, retries or dead-letter queue yet: if a handler fails, its copy is gone.
export class Broker {
  #sim: Sim;
  #latencyMs: number;
  #topics = new Map<string, Handler[]>();
  #published = 0;
  #handlerErrors = 0;

  constructor(sim: Sim, latencyMs = 5) {
    this.#sim = sim;
    this.#latencyMs = latencyMs;
  }

  get published(): number {
    return this.#published;
  }

  get handlerErrors(): number {
    return this.#handlerErrors;
  }

  subscribe(topic: string, handler: Handler): void {
    const handlers = this.#topics.get(topic) ?? [];
    handlers.push(handler);
    this.#topics.set(topic, handlers);
  }

  // only the subscribers present now get the message
  publish(topic: string, e: ShopEvent): void {
    this.#published += 1;
    for (const handler of [...(this.#topics.get(topic) ?? [])]) {
      this.#sim.after(this.#latencyMs, () => {
        try {
          Promise.resolve(handler(e)).catch(() => { this.#handlerErrors += 1; });
        } catch {
          this.#handlerErrors += 1;
        }
      });
    }
  }
}
