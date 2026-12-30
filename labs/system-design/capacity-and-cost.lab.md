---
title: Size the fleet and then cut the bill
minutes: 40
goal: Read real capacity from load test results, survive a zone loss and a spike, and pick the commitment that costs least.
---
The estimate said one server handles a thousand requests a second. Nobody measured it. You will read a load test, size a fleet from what you find, teach an autoscaler to survive a spike, and then decide how much to promise the cloud provider.

## code | usable | Read the usable capacity
see: knee

Write `usableCapacity(rows, p99LimitMs)`: the highest offered rate at which the system **kept up** (completed at least 98% of what was offered) and met the latency limit (`p99 <= p99LimitMs`). Stop at the first rate that fails: a later pass is luck. Rows may arrive in any order.

```ts setup
type Row = { offered: number; completed: number; p99: number };
```

```ts starter
function usableCapacity(rows: Row[], p99LimitMs: number): number {
  return Math.max(...rows.map((r) => r.completed));
}
```

```ts tests
const row = (offered: number, completed: number, p99: number): Row => ({ offered, completed, p99 });
const measured = [
  row(500, 495, 3.7), row(1000, 998, 4.4), row(2000, 1965, 10.5), row(3000, 3012, 20), row(3500, 3474, 32),
  row(4000, 4011, 147), row(4300, 4237, 329), row(4600, 4503, 248), row(5000, 4506, 1194),
];
test('with 99% under 50 ms the capacity is 3,500 a second', () => {
  assert.equal(usableCapacity(measured, 50), 3500);
});
test('a stricter promise gives the same machine a smaller capacity', () => {
  assert.equal(usableCapacity(measured, 10), 1000);
  assert.equal(usableCapacity(measured, 32), 3500, 'exactly at the limit still meets it');
});
test('a lucky pass after a failure does not count', () => {
  assert.equal(usableCapacity([row(100, 100, 5), row(200, 200, 90), row(300, 300, 8)], 50), 100);
});
test('falling behind fails even when latency looks fine, in any row order', () => {
  assert.equal(usableCapacity([row(300, 200, 9), row(100, 100, 5), row(200, 199, 8)], 50), 200);
});
```

```ts solution
function usableCapacity(rows: Row[], p99LimitMs: number): number {
  let best = 0;
  for (const r of [...rows].sort((a, b) => a.offered - b.offered)) {
    if (r.completed < 0.98 * r.offered || r.p99 > p99LimitMs) break;
    best = r.offered;
  }
  return best;
}
```

```ts wrong | Takes the highest passing row anywhere, lucky ones included
function usableCapacity(rows: Row[], p99LimitMs: number): number {
  const ok = rows.filter((r) => r.completed >= 0.98 * r.offered && r.p99 <= p99LimitMs);
  return Math.max(0, ...ok.map((r) => r.offered));
}
```

```ts wrong | Fails a rate whose p99 is exactly the limit
function usableCapacity(rows: Row[], p99LimitMs: number): number {
  let best = 0; for (const r of [...rows].sort((a, b) => a.offered - b.offered)) { if (r.completed < 0.98 * r.offered || r.p99 >= p99LimitMs) break; best = r.offered; } return best;
}
```

hint: Sort a copy by `offered`, then walk up until something fails.
why: The maximum throughput of this database is about 4,500 a second, and at that rate nobody would accept the latency. Capacity quoted without a latency target means little.

## code | zones | Survive the loss of a zone
see: headroom

Write `fleetSize(peak, perInstance, zones)`: the fewest instances, spread **equally** over the zones, such that the zones left after losing one can still carry the peak. `perInstance` is the usable capacity of one instance.

```ts starter
function fleetSize(peak: number, perInstance: number, zones: number): number {
  return Math.ceil(peak / perInstance);
}
```

```ts tests
test('9,000 a second, 300 each, three zones needs 45', () => {
  assert.equal(fleetSize(9000, 300, 3), 45);
});
test('two zones means a whole second copy', () => {
  assert.equal(fleetSize(9000, 300, 2), 60);
});
test('every zone holds a whole number of instances', () => {
  assert.equal(fleetSize(1000, 300, 3), 6);
  assert.equal(fleetSize(2100, 300, 4), 12);
});
```

```ts solution
function fleetSize(peak: number, perInstance: number, zones: number): number {
  const needed = Math.ceil(peak / perInstance);
  return Math.ceil(needed / (zones - 1)) * zones;
}
```

```ts wrong | Rounds the total instead of each zone
function fleetSize(peak: number, perInstance: number, zones: number): number {
  return Math.ceil((peak / perInstance) * (zones / (zones - 1)));
}
```

hint: First find how many instances must remain, then share them among `zones - 1` zones.
why: With three zones you buy half as much again as the peak needs, with two you buy double. This is the price of the word "survive", and it should be in the estimate and not discovered later.

## code | spike | Tune the autoscaler for a spike
see: autoscaling

`simulate` runs one day: a daily wave of demand and a sudden spike at 13:00. Each instance has a hard limit of 250 requests a second, and a new one takes 3 minutes to start. You control the `target` load per instance and the `max` number of instances.

Change `policy` so that **no minute** is over the limit and the day costs **at most 560 instance-hours**.

```ts setup
type Policy = { target: number; max: number };
function demand(m: number): number {
  return 2800 + 1200 * Math.cos(((m - 1200) / 1440) * 2 * Math.PI) + (m >= 780 && m < 840 ? 2500 : 0);
}
function simulate(p: Policy): { shortMinutes: number; instanceHours: number } {
  let ready = Math.max(2, Math.ceil(demand(0) / p.target));
  const starting: number[] = [];
  let low = -1, minutes = 0, shortMinutes = 0;
  for (let m = 0; m < 1440; m += 1) {
    while (starting.length && starting[0] <= m) { starting.shift(); ready += 1; }
    const wanted = Math.min(p.max, Math.max(2, Math.ceil(demand(m) / p.target)));
    const have = ready + starting.length;
    if (wanted > have) {
      for (let i = have; i < wanted; i += 1) starting.push(m + 3);
      low = -1;
    } else if (wanted < ready && !starting.length) {
      if (low < 0) low = m;
      if (m - low >= 10) { ready = wanted; low = -1; }
    } else low = -1;
    if (demand(m) > ready * 250) shortMinutes += 1;
    minutes += ready + starting.length;
  }
  return { shortMinutes, instanceHours: minutes / 60 };
}
```

```ts starter
const policy: Policy = { target: 150, max: 27 };
console.log(simulate(policy));
```

```ts tests
test('the spike never takes the fleet over its hard limit', () => {
  assert.equal(simulate(policy).shortMinutes, 0, 'minutes over the limit: new instances are 3 minutes late, so what absorbs the first 3 minutes?');
});
test('the day costs at most 560 instance-hours', () => {
  assert.ok(simulate(policy).instanceHours <= 560, `used ${Math.round(simulate(policy).instanceHours)} instance-hours`);
});
```

```ts solution
const policy: Policy = { target: 125, max: 27 };
console.log(simulate(policy));
```

```ts wrong | Raises the maximum, which does not make instances start sooner
const policy: Policy = { target: 150, max: 60 };
```

```ts wrong | Buys safety with a very low target and pays for it all day
const policy: Policy = { target: 90, max: 60 };
```

hint: Run it and read the log. Then lower the target a little at a time.
why: For anything faster than the start-up time, the gap between the target and the limit is the only cushion you have. You pay for it in every hour of the day.

## code | commit | Choose how much to commit to
see: pricing

`hourly` lists the instances running in each hour. A committed instance is paid for **every** hour at `price × (1 − discount)`. Anything above the commitment is paid at `price`. Write `bestCommitment(hourly, price, discount)`: the number of instances to commit to for the lowest total.

```ts starter
function bestCommitment(hourly: number[], price: number, discount: number): number {
  return Math.min(...hourly);
}
```

```ts tests
const cost = (hours: number[], c: number, price: number, d: number) =>
  hours.reduce((sum, n) => sum + c * price * (1 - d) + Math.max(0, n - c) * price, 0);
const day = [23, 21, 19, 17, 15, 13, 12, 11, 11, 12, 13, 15, 17, 19, 21, 23, 24, 25, 26, 27, 27, 27, 26, 25];
function cheapest(hours: number[], d: number) {
  const chosen = bestCommitment(hours, 0.1, d);
  const lowest = Math.min(...Array.from({ length: 41 }, (_, c) => cost(hours, c, 0.1, d)));
  assert.close(cost(hours, chosen, 0.1, d), lowest, 1e-6, `committing to ${chosen} is not the cheapest`);
}
test('a 30% discount on a daily wave', () => {
  cheapest(day, 0.3);
});
test('a 60% discount makes a larger commitment worth it', () => {
  cheapest(day, 0.6);
});
test('flat load is committed in full', () => {
  assert.equal(bestCommitment([8, 8, 8, 8], 0.1, 0.3), 8);
});
```

```ts solution
function bestCommitment(hourly: number[], price: number, discount: number): number {
  const cost = (c: number) => hourly.reduce((sum, n) => sum + c * price * (1 - discount) + Math.max(0, n - c) * price, 0);
  let best = 0;
  for (let c = 1; c <= Math.max(...hourly); c += 1) if (cost(c) < cost(best)) best = c;
  return best;
}
```

```ts wrong | Commits to the average load whatever the discount
function bestCommitment(hourly: number[], price: number, discount: number): number {
  return Math.round(hourly.reduce((a, b) => a + b, 0) / hourly.length);
}
```

hint: There are only a few dozen possible commitments. Price each one.
why: A commitment pays off when an instance is used for more than the share of hours equal to `1 − discount`. It also cannot follow you when the architecture changes, so commit to what you are confident will still be there.
