import assert from "node:assert/strict";
import { HttpError } from "./contract.ts";
import { call, Pool, Sim, SimRunaway } from "./sim.ts";

// --- kernel: the same seed gives the same run, and virtual time moves only through events
{
  const a = new Sim(7), b = new Sim(7);
  assert.deepEqual([a.random(), a.random()], [b.random(), b.random()]);

  const order: string[] = [];
  const s = new Sim(1);
  s.at(20, () => order.push("b"));
  s.at(10, () => order.push("a"));
  s.at(20, () => order.push("c"));
  await s.run();
  assert.deepEqual(order, ["a", "b", "c"]);
  assert.equal(s.now(), 20);

  const t = new Sim(1);
  let woke = -1;
  void t.sleep(500).then(() => { woke = t.now(); });
  await t.run();
  assert.equal(woke, 500);

  // a timer that keeps scheduling itself stops the run instead of hanging the test
  const r = new Sim(1, 100);
  const loop = () => r.after(1, loop);
  loop();
  await assert.rejects(r.run(), SimRunaway);

  // a run can stop at a time and carry on later
  const u = new Sim(1);
  const seen: number[] = [];
  for (const ms of [10, 20, 30]) u.at(ms, () => seen.push(ms));
  await u.run(15);
  assert.deepEqual(seen, [10]);
  assert.equal(u.now(), 15);
  await u.run();
  assert.deepEqual(seen, [10, 20, 30]);

  // lost replies: the handler ran, but the caller never hears back
  const n = new Sim(3);
  let settled = 0, ran = 0;
  for (let i = 0; i < 1000; i += 1) void call(n, { latencyMs: 10, lostReply: 0.1 }, () => { ran += 1; }).then(() => { settled += 1; });
  await n.run();
  console.log(`1,000 calls with 10% of replies lost: ${ran} handled, ${settled} answered`);
  assert.equal(ran, 1000);
  assert.ok(settled > 850 && settled < 950);

  // lost requests: the handler never runs and the caller never hears back
  const q = new Sim(4);
  let qRan = 0, qSettled = 0;
  for (let i = 0; i < 1000; i += 1) void call(q, { latencyMs: 10, lostRequest: 0.2 }, () => { qRan += 1; }).then(() => { qSettled += 1; });
  await q.run();
  assert.equal(qRan, qSettled);
  assert.ok(qRan > 750 && qRan < 850);

  // an unavailable service answers 503 after the latency, and the handler never runs
  const d = new Sim(1);
  let dRan = false, failure: unknown, failedAt = -1;
  call(d, { latencyMs: 5, unavailable: 1 }, () => { dRan = true; }).catch((e: unknown) => { failure = e; failedAt = d.now(); });
  await d.run();
  assert.equal(dRan, false);
  assert.ok(failure instanceof HttpError);
  assert.equal(failure.status, 503);
  assert.equal(failedAt, 5);

  // the reply arrives at now + latency, with the handler's value; latency can be drawn per call
  const w = new Sim(1);
  let answer = "", answeredAt = -1;
  void call(w, { latencyMs: 40 }, () => "pong").then((v) => { answer = v; answeredAt = w.now(); });
  let drawnAt = -1;
  void call(w, { latencyMs: (random) => 100 + Math.floor(random() * 10) }, async () => { await w.sleep(0); return 1; }).then(() => { drawnAt = w.now(); });
  await w.run();
  assert.equal(answer, "pong");
  assert.equal(answeredAt, 40);
  assert.ok(drawnAt >= 100 && drawnAt < 110);

  // a handler that throws rejects the caller with that error
  const e = new Sim(1);
  let thrown: unknown;
  call(e, { latencyMs: 1 }, () => { throw new HttpError(409, "out of stock"); }).catch((x: unknown) => { thrown = x; });
  await e.run();
  assert.ok(thrown instanceof HttpError && thrown.status === 409);

  // a pool of 2 "threads": the third caller waits until one is released, first come first served
  const p = new Sim(1);
  const pool = new Pool(p, 2);
  const r1 = await pool.acquire();
  await pool.acquire();
  const got: string[] = [];
  void pool.acquire().then(() => got.push("third"));
  void pool.acquire().then(() => got.push("fourth"));
  assert.equal(pool.size, 2);
  assert.equal(pool.inUse(), 2);
  assert.equal(pool.waiting(), 2);
  r1();
  await p.run();
  assert.deepEqual(got, ["third"]);
  assert.equal(pool.inUse(), 2);
  assert.equal(pool.waiting(), 1);
  r1(); // releasing twice frees one slot, not two
  await p.run();
  assert.deepEqual(got, ["third"]);
  assert.equal(pool.waiting(), 1);
}

console.log("ok");
