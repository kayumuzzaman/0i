// Step 22, observability. One signal for each failure pattern, alerts only for customer pain and
// lost work, and one correlation ID that travels from the gateway through the outbox, the broker
// and the worker. A tiny in-process tracer stands in for the standard spans a real system emits.
import { correlationId, customerId, eventId, orderId } from "./contract.ts";
import type { CorrelationId, EventOf } from "./contract.ts";
import { Sim } from "./sim.ts";
import { Broker } from "./world.ts";

export const SIGNALS = [
  "gateway_429_total",
  "outbox_oldest_unsent_age_ms",
  "queue_depth",
  "queue_oldest_message_age_ms",
  "dlq_depth",
  "duplicates_rejected_total",
  "timeouts_total",
  "first_attempts_total",
  "retries_total",
  "breaker_state",
  "bulkhead_rejections_total",
  "fallbacks_total",
] as const;

export type Signal = (typeof SIGNALS)[number];

// The signals that page someone: customers can feel it, or work is being lost. A rule can be
// limited to one label value: the payment breaker opening stops every checkout, while the
// recommendations breaker opening costs a few suggestions. Everything else goes on a dashboard.
export interface AlertRule { signal: Signal; only?: Record<string, string>; because: "customers feel it" | "work is lost" }
export const ALERTS: readonly AlertRule[] = [
  { signal: "outbox_oldest_unsent_age_ms", because: "work is lost" },
  { signal: "dlq_depth", because: "work is lost" },
  { signal: "breaker_state", only: { dependency: "payment" }, because: "customers feel it" },
];

export interface LogLine {
  level: string;
  msg: string;
  correlationId: string;
  component: string;
}

export interface Span {
  name: string;
  component: string;
  correlationId: string;
  startMs: number;
  endMs: number;
}

export class Telemetry {
  readonly logs: LogLine[] = [];
  readonly spans: Span[] = [];
  readonly metrics: { name: string; labels: Record<string, string>; atMs: number }[] = [];
  #sim: Sim;

  constructor(sim: Sim) {
    this.#sim = sim;
  }

  count(name: string, labels: Record<string, string>): void {
    this.metrics.push({ name, labels: { ...labels }, atMs: this.#sim.now() });
  }

  log(level: string, msg: string, fields: Record<string, unknown> & { correlationId: CorrelationId }): void {
    this.logs.push({
      level, msg, correlationId: String(fields.correlationId),
      component: String(fields.component ?? "unknown"),
    });
  }

  async span<T>(name: string, id: CorrelationId, fn: () => Promise<T> | T): Promise<T> {
    const startMs = this.#sim.now();
    const result = await fn();
    this.spans.push({
      name, component: name.split(".")[0] ?? "unknown", correlationId: String(id),
      startMs, endMs: this.#sim.now(),
    });
    return result;
  }
}

export interface TraceResult {
  telemetry: Telemetry;
  correlationIds: string[];
  components: string[];
  logCount: number;
  spanCount: number;
}

type Headers = Record<string, string>;

// One order: the gateway, the order service writing its outbox row, the relay publishing the row
// to the broker, and the inventory worker that receives it. With propagation on, each component
// reads the id from what it was handed (a header, the outbox row, the event) and passes it on.
// With it off, each one starts a local request number of its own, as most services do by default.
export async function traceOrder(opts: { seed: number; propagate: boolean }): Promise<TraceResult> {
  const sim = new Sim(opts.seed);
  const t = new Telemetry(sim);
  const broker = new Broker(sim);
  const outbox: EventOf<"OrderPlaced">[] = [];
  let local = 0;
  const localId = (component: string) => correlationId(`${component}-${++local}`);
  const idFor = (component: string, handed: string | undefined): CorrelationId =>
    opts.propagate && handed !== undefined ? correlationId(handed) : localId(component);

  // the inventory worker, at the far end of the broker
  broker.subscribe("orders", async (e) => {
    const id = idFor("worker", e.correlationId);
    await t.span("worker.reserveStock", id, async () => {
      t.log("info", "stock reserved", { correlationId: id, component: "worker", order: e.type === "OrderPlaced" ? e.order : "" });
      await sim.sleep(10);
    });
  });

  const orderService = async (headers: Headers) => {
    const id = idFor("orders", headers["x-correlation-id"]);
    await t.span("orders.placeOrder", id, async () => {
      await sim.sleep(10);
      // the event row is saved in the same transaction as the order, with the id inside it
      outbox.push({
        type: "OrderPlaced", id: eventId("e-0001"), at: sim.now(), correlationId: id,
        order: orderId("o-0001"), customer: customerId("c01"), items: [], totalCents: 9000,
      });
      t.log("info", "order saved pending with its outbox row", { correlationId: id, component: "orders" });
    });
  };

  const relay = async () => {
    for (const row of outbox.splice(0)) {
      const id = idFor("relay", row.correlationId);
      await t.span("relay.publish", id, async () => {
        broker.publish("orders", { ...row, correlationId: id });
        t.log("info", "outbox row published", { correlationId: id, component: "relay" });
      });
    }
  };

  const gateway = async () => {
    const id = correlationId("corr-0001"); // the first component to see the request creates the id
    await t.span("gateway.route", id, async () => {
      t.log("info", "order request accepted", { correlationId: id, component: "gateway", route: "POST /orders" });
      t.count("first_attempts_total", { dependency: "orders" });
      await orderService({ "x-correlation-id": id });
    });
  };

  const run = async (fn: () => Promise<void>) => { const done = fn(); await sim.run(); await done; };
  await run(gateway);
  await run(relay);

  return {
    telemetry: t,
    correlationIds: t.logs.map((line) => line.correlationId),
    // in the order the request reached them, which is the order of their first log lines
    components: [...new Set(t.spans.map((span) => span.component))]
      .sort((a, b) => t.logs.findIndex((l) => l.component === a) - t.logs.findIndex((l) => l.component === b)),
    logCount: t.logs.length,
    spanCount: t.spans.length,
  };
}
