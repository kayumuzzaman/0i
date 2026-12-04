// Step 26, choreography against orchestration. In choreography each service reacts to an event and
// emits the next one, so the flow lives in four services' subscriptions. In orchestration one component
// owns the sequence and sends commands, so the flow lives in one place. The rules stay in the services
// either way, and both styles reach the same final state.
export type FlowScenario = "ok" | "capture-fails";
export interface FlowResult {
  finalStatus: string;
  events: string[];
  deciders: string[]; // who chose each step after the order was placed
  stockDelta: number;
  deliveries: number;
  captures: number;
  refunds: number;
}

export interface Subscription { on: string; emit: string; service: string }

// The video's event chain, plus the compensation branch when the capture fails.
export function choreographySubscriptions(): Subscription[] {
  return [
    { on: "OrderPlaced", emit: "StockReserved", service: "inventory" },
    { on: "StockReserved", emit: "ShipmentBooked", service: "shipping" },
    { on: "ShipmentBooked", emit: "PaymentCaptured", service: "payment" },
    { on: "PaymentCaptured", emit: "OrderConfirmed", service: "orders" },
    { on: "ShipmentBooked", emit: "PaymentFailed", service: "payment" },
    { on: "PaymentFailed", emit: "ShipmentCanceled", service: "shipping" },
    { on: "ShipmentCanceled", emit: "StockReleased", service: "inventory" },
    { on: "StockReleased", emit: "OrderCanceled", service: "orders" },
  ];
}

// The four services' local steps. Both styles call these same functions; only who calls them differs.
function makeServices(scenario: FlowScenario) {
  const state = { status: "pending", reserved: 0, deliveries: 0, captures: 0, refunds: 0 };
  let captureAnswer: boolean | undefined;
  return {
    state,
    reserve: (): void => { state.reserved += 1; },
    book: (): void => { state.deliveries += 1; },
    // The payment company answers once per order; asking again returns the same answer.
    capture: (): boolean => {
      if (captureAnswer === undefined) {
        captureAnswer = scenario !== "capture-fails";
        if (captureAnswer) state.captures += 1;
      }
      return captureAnswer;
    },
    cancelDelivery: (): void => { state.deliveries -= 1; },
    release: (): void => { state.reserved -= 1; },
    confirm: (): void => { state.status = "confirmed"; },
    cancel: (): void => { state.status = "canceled"; },
  };
}
type Services = ReturnType<typeof makeServices>;

function result(svc: Services, events: string[], deciders: string[]): FlowResult {
  const s = svc.state;
  return {
    finalStatus: s.status, events, deciders,
    stockDelta: s.reserved, deliveries: s.deliveries, captures: s.captures, refunds: s.refunds,
  };
}

class Bus {
  #handlers = new Map<string, (() => void)[]>();
  on(type: string, handler: () => void): void {
    const list = this.#handlers.get(type) ?? [];
    list.push(handler);
    this.#handlers.set(type, list);
  }
  emit(type: string): void {
    for (const handler of [...(this.#handlers.get(type) ?? [])]) handler();
  }
}

// What a service does before it emits each event. False means the step did not happen, so the
// event is not emitted: payment emits PaymentCaptured or PaymentFailed, never both.
function stepsFor(svc: Services): Record<string, () => boolean> {
  return {
    StockReserved: () => { svc.reserve(); return true; },
    ShipmentBooked: () => { svc.book(); return true; },
    PaymentCaptured: () => svc.capture(),
    PaymentFailed: () => !svc.capture(),
    OrderConfirmed: () => { svc.confirm(); return true; },
    ShipmentCanceled: () => { svc.cancelDelivery(); return true; },
    StockReleased: () => { svc.release(); return true; },
    OrderCanceled: () => { svc.cancel(); return true; },
  };
}

export function runChoreography(scenario: FlowScenario): FlowResult {
  const svc = makeServices(scenario);
  const steps = stepsFor(svc);
  const events: string[] = [];
  const deciders: string[] = [];
  const bus = new Bus();
  const publish = (type: string): void => { events.push(type); bus.emit(type); };
  for (const sub of choreographySubscriptions()) {
    bus.on(sub.on, () => {
      if (!steps[sub.emit]!()) return;
      deciders.push(sub.service); // this service decided what happens next
      publish(sub.emit);
    });
  }
  publish("OrderPlaced");
  return result(svc, events, deciders);
}

// The orchestrator sends one command at a time, records each step it reaches (a real one saves that
// record, so a crash resumes rather than restarts), and runs the compensations in reverse order.
export function runOrchestration(scenario: FlowScenario): FlowResult {
  const svc = makeServices(scenario);
  const events: string[] = ["OrderPlaced"];
  const deciders: string[] = [];
  const reached = (event: string): void => { events.push(event); deciders.push("orchestrator"); };
  svc.reserve(); reached("StockReserved");
  svc.book(); reached("ShipmentBooked");
  if (svc.capture()) {
    reached("PaymentCaptured");
    svc.confirm(); reached("OrderConfirmed");
  } else {
    reached("PaymentFailed");
    svc.cancelDelivery(); reached("ShipmentCanceled");
    svc.release(); reached("StockReleased");
    svc.cancel(); reached("OrderCanceled");
  }
  return result(svc, events, deciders);
}

// Where a reader must look to follow one order: every component that chose a next step, over both
// the happy path and the failure path.
export function flowLocations(): { choreography: number; orchestration: number } {
  const places = (run: (s: FlowScenario) => FlowResult) =>
    new Set([...run("ok").deciders, ...run("capture-fails").deciders]).size;
  return { choreography: places(runChoreography), orchestration: places(runOrchestration) };
}

// A miswired graph can loop: a handler emits the event it listens for, directly or indirectly.
export function findCycles(subscriptions: Subscription[]): string[][] {
  const graph = new Map<string, string[]>();
  for (const sub of subscriptions) {
    if (!graph.has(sub.on)) graph.set(sub.on, []);
    if (!graph.has(sub.emit)) graph.set(sub.emit, []);
    graph.get(sub.on)!.push(sub.emit);
  }
  const state = new Map<string, number>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const visit = (node: string): void => {
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const seen = state.get(next) ?? 0;
      if (seen === 0) visit(next);
      else if (seen === 1) cycles.push([...stack.slice(stack.indexOf(next)), next]);
    }
    stack.pop();
    state.set(node, 2);
  };
  for (const node of graph.keys()) if ((state.get(node) ?? 0) === 0) visit(node);
  return cycles;
}
