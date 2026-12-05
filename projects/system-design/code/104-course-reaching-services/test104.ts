import assert from "node:assert/strict";
import { customerId, orderId, productId } from "./contract.ts";
import type { CustomerId, LineItem, OrderId } from "./contract.ts";
import { Sim } from "./sim.ts";
import { VIDEO_NUMBERS } from "./shop.ts";
import { Broker, EmailSender, PaymentCompany } from "./world.ts";
import { createGateway, servicesCheckingAuthThemselves, shopAuth, spreadOverCopies } from "./s05-gateway.ts";
import type { GatewayRequest, GatewayResponse, Handler } from "./s05-gateway.ts";
import { accountPageAggregated, accountPageFromApp, mobileBff, webBff } from "./s06-aggregation-bff.ts";
import type { AccountServices } from "./s06-aggregation-bff.ts";
import { admit, FixedWindow, hotClient, TokenBucket } from "./s07-token-bucket.ts";
import { placeOrderSyncChain } from "./s08-sync-chain.ts";
import { emailSubscriber, inventorySubscriber, loyaltySubscriber, placeOrderPublish, shippingSubscriber } from "./s09-pubsub.ts";
import type { OrderState } from "./s09-pubsub.ts";
import { decide, placeWithCardHold, SHOP_DEPENDENCIES } from "./s10-call-or-event.ts";

// runs fn, then lets the virtual clock play out, and returns what fn resolved to
async function play<T>(sim: Sim, fn: () => Promise<T>): Promise<T> {
  const result = fn();
  await sim.run();
  return result;
}

const token = (c: string) => `tok.${c}.sig-${c}`;
const json = (status: number, body: object): GatewayResponse => ({
  status, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

// --- s05: the gateway
{
  // break: each service checks itself, except recommendations, which forgot
  const direct = servicesCheckingAuthThemselves();
  const anonymous = await direct({ path: "/recommendations/c01", headers: {} });
  assert.equal(anonymous.status, 200);
  console.log(`s05 direct to recommendations, no token: ${anonymous.status}`);

  // fix: one check at the entry point, with the order service's own ownership rule
  const routes = [
    { prefix: "/products", service: async (_req: GatewayRequest) => json(200, { products: ["p07"] }) },
    { prefix: "/orders", service: async (req: GatewayRequest) => json(200, { order: req.path.slice("/orders/".length), status: "received" }) },
    { prefix: "/recommendations", service: async (_req: GatewayRequest) => json(200, { picks: ["p01"] }) },
  ];
  const gateway = createGateway(routes, shopAuth);

  const noToken = await gateway({ path: "/orders/o-1001", headers: {} });
  assert.equal(noToken.status, 401);
  console.log(`s05 through gateway, no token: ${noToken.status}`);

  const otherOrder = await gateway({ path: "/orders/o-1002", headers: { authorization: `Bearer ${token("c01")}` } });
  assert.equal(otherOrder.status, 403);
  console.log(`s05 c01 reading c02’s order: ${otherOrder.status}`);

  const ownOrder = await gateway({ path: "/orders/o-1001", headers: { authorization: `Bearer ${token("c01")}` } });
  assert.equal(ownOrder.status, 200);
  assert.ok(ownOrder.headers["x-correlation-id"]?.startsWith("gw-"));
  console.log(`s05 c01 reading own order: ${ownOrder.status}`);

  // the object-level check must not fail open: the order list, a query string and a look-alike prefix
  const asC01 = { authorization: `Bearer ${token("c01")}` };
  assert.equal((await gateway({ path: "/orders", headers: asC01 })).status, 403);
  assert.equal((await gateway({ path: "/orders?customer=c02", headers: asC01 })).status, 403);
  assert.equal((await gateway({ path: "/orders/o-1002?customer=c01", headers: asC01 })).status, 403);
  assert.equal((await gateway({ path: "/ordersall", headers: asC01 })).status, 404);
  assert.equal((await gateway({ path: "/orders/o-1001?verbose=1", headers: asC01 })).status, 200);
  // placing an order is not reading one: POST /orders needs only a signed-in customer
  assert.equal((await gateway({ method: "POST", path: "/orders", headers: asC01 })).status, 200);
  assert.equal((await gateway({ method: "POST", path: "/orders", headers: {} })).status, 401);
  assert.equal((await gateway({ method: "POST", path: "/orders/o-1002", headers: asC01 })).status, 403);
  // the simple version has the same two rules inside the services
  assert.equal((await direct({ path: "/orders", headers: asC01 })).status, 403);
  assert.equal((await direct({ path: "/orders?customer=c02", headers: asC01 })).status, 403);
  assert.equal((await direct({ path: "/ordersall", headers: asC01 })).status, 404);
  assert.equal((await direct({ path: "/orders/o-1001", headers: asC01 })).status, 200);
  assert.equal((await direct({ method: "POST", path: "/orders", headers: asC01 })).status, 200);

  // copies behind one address: copy A is stopped, so the balancer skips it
  const copyA = createGateway(routes, shopAuth);
  const copyB = createGateway(routes, shopAuth);
  let copyARunning = false;
  const stoppedA: Handler = (req) => (copyARunning ? copyA(req) : Promise.reject(new Error("copy A stopped")));
  const serveHundred = async (front: Handler) => {
    let served = 0;
    for (let i = 0; i < 100; i += 1) {
      const answer = await front({ path: "/orders/o-1001", headers: { authorization: `Bearer ${token("c01")}` } });
      if (answer.status === 200) served += 1;
    }
    return served;
  };
  const alone = await serveHundred(spreadOverCopies([stoppedA]));
  assert.equal(alone, 0);
  console.log(`s05 one gateway copy, stopped: ${alone} of 100 requests served`);
  const pair = await serveHundred(spreadOverCopies([stoppedA, copyB]));
  assert.equal(pair, 100);
  assert.equal(copyA.stats.routed, 0);
  assert.equal(copyA.stats.denied, 0);
  assert.equal(copyB.stats.routed, 100);
  console.log(`s05 two gateway copies, copy A stopped: ${pair} of 100 requests served, ${copyB.stats.routed} by copy B`);
  // the same wrapper lets copy A answer once it runs again, so the zero above is a real zero
  copyARunning = true;
  assert.equal((await stoppedA({ path: "/orders/o-1001", headers: asC01 })).status, 200);
  assert.equal(copyA.stats.routed, 1);
}

// --- s06: aggregation and a backend for each client
{
  const svcs: AccountServices = {
    orders: { latencyMs: 120 },
    card: { latencyMs: 80 },
    recommendations: { latencyMs: 1800 },
    phone: { latencyMs: 300 },
  };
  const appSim = new Sim(6);
  const app = await play(appSim, () => accountPageFromApp(appSim, svcs));
  assert.equal(app.elapsedMs, 2900);
  assert.equal(app.roundTrips, 3);
  assert.equal(app.recommendations.length, 3);
  console.log(`s06 app in sequence: ${app.elapsedMs} ms, ${app.roundTrips} phone round trips`);

  const aggSim = new Sim(6);
  const page = await play(aggSim, () => accountPageAggregated(aggSim, svcs, 300));
  assert.equal(page.gatewayMs, 300);
  assert.equal(page.roundTrips, 1);
  assert.deepEqual(page.recommendations, []);
  assert.equal(page.orders.length, 2);
  assert.equal(page.elapsedMs, 600);
  console.log(`s06 aggregated: gateway ready after ${page.gatewayMs} ms, recommendations ${page.recommendations.length}; phone sees page after ${page.elapsedMs} ms`);

  // a piece that fails, not just one that is late: the card link answers 503, the page still renders
  const brokenSim = new Sim(6);
  const withoutCard = await play(brokenSim, () => accountPageAggregated(brokenSim, { ...svcs, card: { latencyMs: 80, unavailable: 1 } }, 300));
  assert.equal(withoutCard.card, null);
  assert.equal(withoutCard.orders.length, 2);
  assert.deepEqual(withoutCard.recommendations, []);
  assert.equal(withoutCard.gatewayMs, 300);
  assert.equal(withoutCard.elapsedMs, 600);
  console.log(`s06 card service down: page still arrives after ${withoutCard.elapsedMs} ms with ${withoutCard.orders.length} orders and no card`);

  const webSim = new Sim(6);
  const mobileSim = new Sim(6);
  const web = await play(webSim, () => webBff(webSim, svcs));
  const mobile = await play(mobileSim, () => mobileBff(mobileSim, svcs));
  assert.equal(web.status, 200);
  assert.equal(mobile.status, 200);
  assert.equal(mobile.bytes, 84);
  assert.equal(web.bytes, 180);
  assert.match(web.body, /"alsoBought":\[\]/); // the picks are late, so the web body has none
  console.log(`s06 mobile body ${mobile.bytes} bytes, web body ${web.bytes} bytes`);
}

// --- s07: rate limiting
{
  const fixed = await hotClient("fixed", 7);
  assert.equal(fixed.boundaryAdmitted, VIDEO_NUMBERS.limitPerMinute * 2);
  console.log(`s07 fixed window: ${fixed.boundaryAdmitted} admitted in 2 s across one boundary`);

  const none = await hotClient("none", 7);
  assert.ok(none.normalSuccess < 0.6);
  assert.equal(none.normalServed, 0);
  assert.equal(none.hotServed, 1200);
  console.log(`s07 no limit: hot client ${none.hotServed} served, normal clients ${Math.round(none.normalSuccess * 100)}% served`);

  const bucket = await hotClient("bucket", 7);
  assert.equal(bucket.normalSuccess, 1);
  console.log(`s07 token bucket: normal clients ${Math.round(bucket.normalSuccess * 100)}% served`);
  // the full bucket, plus what two seconds of refill add: 20 + 3
  assert.equal(bucket.boundaryAdmitted, VIDEO_NUMBERS.bucketSize + Math.floor((2 * VIDEO_NUMBERS.limitPerMinute) / 60));
  console.log(`s07 token bucket, the same 200 requests across the boundary: ${bucket.boundaryAdmitted} admitted`);

  const burst = new TokenBucket(VIDEO_NUMBERS.bucketSize, VIDEO_NUMBERS.limitPerMinute / 60);
  let burstAdmitted = 0;
  for (let i = 0; i <= VIDEO_NUMBERS.bucketSize; i += 1) if (burst.take(0).ok) burstAdmitted += 1;
  assert.equal(burstAdmitted, VIDEO_NUMBERS.bucketSize);
  console.log(`s07 bucket burst: ${burstAdmitted} admitted, 21st refused`);

  const flow = new TokenBucket(VIDEO_NUMBERS.bucketSize, VIDEO_NUMBERS.limitPerMinute / 60);
  const byMinute = new Map<number, number>();
  for (let t = 0; t < 6 * 60_000; t += 10) {
    if (!flow.take(t).ok) continue;
    const m = Math.floor(t / 60_000);
    byMinute.set(m, (byMinute.get(m) ?? 0) + 1);
  }
  const steady = [1, 2, 3, 4, 5].map((m) => byMinute.get(m) ?? 0);
  assert.ok(steady.every((n) => Math.abs(n - VIDEO_NUMBERS.limitPerMinute) <= 2));
  const rate = Math.round(steady.reduce((a, b) => a + b, 0) / steady.length);
  assert.equal(rate, 100, "the long run settles at the refill rate");
  console.log(`s07 bucket long run: ${rate} per minute over 5 minutes`);

  // 20 at once, then one every 600 ms, as fast as the refill allows: 100 requests by 48 s
  const limit = new TokenBucket(VIDEO_NUMBERS.bucketSize, VIDEO_NUMBERS.limitPerMinute / 60);
  let admitted = 0;
  let atMs = 0; // when the last admitted request arrived
  for (let i = 0; i < VIDEO_NUMBERS.bucketSize; i += 1) if (admit(limit, 0).status === 200) { admitted += 1; atMs = 0; }
  for (let i = 1; i <= 80; i += 1) if (admit(limit, i * 600).status === 200) { admitted += 1; atMs = i * 600; }
  const late = admit(limit, 48_001);
  assert.equal(admitted, VIDEO_NUMBERS.limitPerMinute);
  assert.equal(atMs, 48_000);
  assert.equal(late.status, 429);
  assert.equal(late.waitMs, 599);
  assert.equal(late.headers["retry-after"], String(Math.ceil(late.waitMs / 1000)));
  console.log(`s07 100 requests in ${atMs / 1000} seconds: ${admitted} admitted`);
  console.log(`s07 101st request in a minute: ${late.status}, Retry-After: ${late.headers["retry-after"]} (next token in ${late.waitMs} ms)`);

  const ownBuckets = await hotClient("bucket-per-copy", 7);
  const sharedBucket = await hotClient("bucket-shared", 7);
  assert.equal(ownBuckets.hotPerMinute, 500);
  assert.equal(sharedBucket.hotPerMinute, 100);
  console.log(`s07 five gateways: own buckets ${ownBuckets.hotPerMinute} per minute, shared bucket ${sharedBucket.hotPerMinute} per minute`);

  const window = new FixedWindow(VIDEO_NUMBERS.limitPerMinute, 60_000);
  for (let i = 0; i < VIDEO_NUMBERS.limitPerMinute; i += 1) assert.equal(window.allow(i * 100), true);
  assert.equal(window.allow(59_000), false); // the 101st in the same window is refused
  assert.equal(window.allow(60_000), true); // a new window starts with an empty count
}

// --- s08: the synchronous chain
{
  const deps = {
    order: orderId("o-8001"),
    customer: customerId("c01"),
    inventory: { latencyMs: 100 },
    email: { latencyMs: 200 },
    shipping: { latencyMs: 50 },
  };
  const healthySim = new Sim(8);
  const healthy = await play(healthySim, () => placeOrderSyncChain(healthySim, deps));
  assert.equal(healthy.status, "received");
  assert.equal(healthy.latencyMs, 350);
  assert.deepEqual(healthy.calls, ["inventory", "email", "shipping"]);
  console.log(`s08 sync chain: ${healthy.latencyMs} ms = ${deps.inventory.latencyMs} + ${deps.email.latencyMs} + ${deps.shipping.latencyMs}, ${healthy.calls.length} calls`);

  const downSim = new Sim(8);
  const down = await play(downSim, () => placeOrderSyncChain(downSim, { ...deps, email: { latencyMs: 200, unavailable: 1 } }));
  assert.equal(down.status, "failed");
  assert.equal(down.latencyMs, 300);
  assert.deepEqual(down.calls, ["inventory"]);
  console.log(`s08 email down: order failed after ${down.latencyMs} ms, inventory already called, shipping not called`);

  const loyaltySim = new Sim(8);
  const withLoyalty = await play(loyaltySim, () => placeOrderSyncChain(loyaltySim, { ...deps, loyalty: { latencyMs: 50 } }));
  assert.equal(withLoyalty.status, "received");
  assert.equal(withLoyalty.latencyMs, 400);
  assert.equal(withLoyalty.calls.length, 4);
  console.log(`s08 with loyalty: ${withLoyalty.calls.length} calls, ${withLoyalty.latencyMs} ms`);
}

// --- s09: publish and subscribe
{
  const order = orderId("o-9001");
  const customer = customerId("c01");
  const items: LineItem[] = [{ product: productId("p07"), size: 42, quantity: 1, unitCents: 9000 }];
  const emailMs = 5000;

  // the chain from step 8, with the email company's five seconds in it
  const chainSim = new Sim(9);
  const chain = await play(chainSim, () => placeOrderSyncChain(chainSim, {
    order, customer, inventory: { latencyMs: 100 }, email: { latencyMs: emailMs }, shipping: { latencyMs: 50 },
  }));
  assert.equal(chain.latencyMs, 5150);
  console.log(`s09 chain with a ${emailMs} ms email company: the customer waits ${chain.latencyMs} ms`);

  // three subscribers, as in the video, and the email company down
  const sim = new Sim(9);
  const broker = new Broker(sim);
  const state: OrderState = new Map();
  const mail = new EmailSender(sim, { latencyMs: emailMs, unavailable: 1 });
  const booked = new Set<OrderId>();
  broker.subscribe("orders", inventorySubscriber(state));
  broker.subscribe("orders", emailSubscriber(mail));
  broker.subscribe("orders", shippingSubscriber(booked));

  const published = await placeOrderPublish(sim, broker, { order, customer, state, items });
  assert.equal(published.status, "received");
  assert.equal(published.at, 0);
  console.log(`s09 publish returns at ${published.at} ms`);

  assert.equal(state.get(order), "received");
  console.log(`s09 right after placing: state ${state.get(order)}, not reserved yet`);
  await sim.run(4);
  assert.equal(state.get(order), "received");
  await sim.run(5);
  assert.equal(state.get(order), "reserved");
  console.log(`s09 after ${sim.now()} ms: state ${state.get(order)}`);

  await sim.run();
  assert.equal(published.status, "received");
  assert.equal(mail.sent.length, 0);
  assert.equal(broker.handlerErrors, 1);
  assert.equal(booked.has(order), true);
  console.log(`s09 email down: order received, ${mail.sent.length} emails sent, ${broker.handlerErrors} handler failed`);

  // the fourth subscriber arrives "next month"; placeOrderPublish is not touched
  const points = new Map<CustomerId, number>();
  broker.subscribe("orders", loyaltySubscriber(points));
  const before = broker.published;
  const next = orderId("o-9002");
  await placeOrderPublish(sim, broker, { order: next, customer, state, items });
  await sim.run();
  assert.equal(broker.published - before, 1);
  assert.equal(points.get(customer), 10);
  assert.equal(booked.has(next), true);
  console.log(`s09 fourth subscriber added: ${broker.published - before} publish for the next order, loyalty points ${points.get(customer)}`);
}

// --- s10: call or event
{
  const calls = SHOP_DEPENDENCIES.filter((d) => decide(d) === "call").map((d) => d.name);
  const events = SHOP_DEPENDENCIES.filter((d) => decide(d) === "event").map((d) => d.name);
  assert.deepEqual(calls, ["price", "stock", "card hold"]);
  assert.deepEqual(events, ["email", "packing", "loyalty points"]);
  assert.equal(decide({ needAnswerToContinue: false, couldWaitAnHour: false, failureShouldFailCaller: true, manyReactors: false }), "call");
  assert.equal(decide({ needAnswerToContinue: false, couldWaitAnHour: false, failureShouldFailCaller: false, manyReactors: true }), "event");
  console.log(`s10 calls: ${calls.join(", ")}`);
  console.log(`s10 events: ${events.join(", ")}`);

  // break: the card hold on the wrong side. c05's card is always declined.
  const items: LineItem[] = [{ product: productId("p07"), size: 42, quantity: 1, unitCents: 9000 }];
  const deps = { order: orderId("o-1005"), customer: customerId("c05"), items };
  const callSim = new Sim(10);
  const asCall = await play(callSim, () => placeWithCardHold("call", callSim, new Broker(callSim), new PaymentCompany(callSim), deps));
  assert.equal(asCall.told, "declined");
  assert.equal(asCall.state, "canceled");
  assert.equal(asCall.toldAtMs, asCall.settledAtMs);
  assert.equal(asCall.toldAtMs, 20);
  console.log(`s10 card hold as a call: c05 told ${asCall.told} after ${asCall.toldAtMs} ms, nothing to take back`);

  const eventSim = new Sim(10);
  const asEvent = await play(eventSim, () => placeWithCardHold("event", eventSim, new Broker(eventSim), new PaymentCompany(eventSim), deps));
  assert.equal(asEvent.told, "received");
  assert.equal(asEvent.state, "canceled");
  assert.equal(asEvent.toldAtMs, 0);
  assert.equal(asEvent.settledAtMs, 25);
  console.log(`s10 card hold as an event: c05 told ${asEvent.told} at ${asEvent.toldAtMs} ms, order ${asEvent.state} at ${asEvent.settledAtMs} ms`);

  // the payment company answers 503: as a call the 503 reaches the caller, as an event the order is canceled
  const downCall = new Sim(10);
  const callAttempt = placeWithCardHold("call", downCall, new Broker(downCall), new PaymentCompany(downCall, { latencyMs: 20, unavailable: 1 }), { ...deps, customer: customerId("c01") });
  const callRejected = callAttempt.then(() => undefined, (e: unknown) => e as { status?: number });
  await downCall.run();
  assert.equal((await callRejected)?.status, 503);
  const downEvent = new Sim(10);
  const held = placeWithCardHold("event", downEvent, new Broker(downEvent), new PaymentCompany(downEvent, { latencyMs: 20, unavailable: 1 }), { ...deps, customer: customerId("c01") });
  await downEvent.run();
  const bounded = await Promise.race([held, new Promise<"hung">((r) => setTimeout(() => r("hung"), 200))]);
  assert.notEqual(bounded, "hung");
  assert.deepEqual(bounded, { told: "received", toldAtMs: 0, state: "canceled", settledAtMs: 25 });
  console.log(`s10 card hold as an event, payment company down: c01 told ${bounded.told} at ${bounded.toldAtMs} ms, order ${bounded.state} at ${bounded.settledAtMs} ms`);
}

console.log("ok");
