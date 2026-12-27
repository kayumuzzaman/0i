import assert from "node:assert/strict";
import { CircuitBreaker } from "./breaker.ts";
import { TokenBucket } from "./bucket.ts";
import { FixedWindowCounter, SlidingWindowCounter } from "./window.ts";

// --- circuit breaker: a dependency that is down, then recovers
{
  let clock = 0;
  let up = false;
  let attempts = 0;
  const dependency = async () => { attempts += 1; if (!up) throw new Error("connection refused"); return "ok"; };
  const breaker = new CircuitBreaker(5, 10_000, () => clock);
  let immediate = 0;
  for (let i = 0; i < 20; i += 1) {
    try { await breaker.call(dependency); } catch (e) { if ((e as Error).message === "circuit open") immediate += 1; }
  }
  console.log(`breaker, dependency down: 20 calls, ${attempts} real attempts, ${immediate} immediate failures`);
  assert.equal(attempts, 5); assert.equal(immediate, 15);

  clock += 10_000;                                       // cool-down over
  await assert.rejects(breaker.call(dependency), /connection refused/);
  assert.equal(attempts, 6, "one trial call went through");
  await assert.rejects(breaker.call(dependency), /circuit open/);
  console.log("breaker, after the cool-down: one trial call went through, failed, and the breaker reopened");

  up = true;
  clock += 10_000;
  assert.equal(await breaker.call(dependency), "ok");
  assert.equal(await breaker.call(dependency), "ok");
  console.log("breaker, dependency back: the next trial succeeded and calls go through again");
}

// --- token bucket: capacity 50, 10 tokens a second, 30 requests a second for 10 seconds
{
  const bucket = new TokenBucket(10, 50, 0);
  let allowed = 0;
  let firstRefused = -1;
  for (let i = 0; i < 300; i += 1) {
    const now = (i * 1000) / 30;
    if (bucket.allow(now)) allowed += 1;
    else if (firstRefused < 0) firstRefused = now;
  }
  // The chapter's calculator counts requests as a steady flow: 75 by 2.5 s, 150 in 10 s. Discrete requests
  // every 1/30 s land within one of it.
  console.log(`token bucket: first refusal at ${(firstRefused / 1000).toFixed(2)} s; ${allowed} of 300 allowed in 10 s`);
  assert.ok(firstRefused > 2400 && firstRefused < 2600, "runs dry after about 2.5 s");
  assert.ok(Math.abs(allowed - 150) <= 1, "about 150 of 300");
}

// --- the boundary burst: limit 100 a minute, 100 requests in the last 3 s of a window, 100 in the first 3 s of the next
{
  const minute = 60_000;
  const noon = 12 * 3600 * 1000;
  const burst = [...Array.from({ length: 100 }, (_, i) => noon + 57_000 + i * 30), ...Array.from({ length: 100 }, (_, i) => noon + minute + i * 30)];
  const fixed = new FixedWindowCounter(100, minute);
  const sliding = new SlidingWindowCounter(100, minute);
  const fixedAllowed = burst.filter((t) => fixed.allow(t)).length;
  const slidingAllowed = burst.filter((t) => sliding.allow(t)).length;
  console.log(`boundary burst: the fixed window allowed ${fixedAllowed} of 200, the sliding window counter ${slidingAllowed}`);
  assert.equal(fixedAllowed, 200);
  assert.equal(slidingAllowed, 105);

}
console.log("all checks passed");
