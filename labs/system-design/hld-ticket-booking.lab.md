---
title: Sell the nights, set the overbooking, run the line
minutes: 40
goal: Reserve a stay all or nothing and safely on retry, choose an overbooking number from its costs, and give a fair place in line.
---
A hotel and a sale fail differently. You will write the three decisions that matter most: what a reservation changes, how far to overbook, and who goes first.

## code | stay | Reserve every night or none
see: nights

`reserve(hotel, id, nights)` adds one reservation to **every** night in `nights`, or changes nothing. It returns `{ ok: true }`, or `{ ok: false, full }` listing the nights that had no room (in the order given). The client makes `id` once and resends it after a timeout: a repeated `id` that already succeeded returns `{ ok: true }` and counts nothing again. Treat the function body as one transaction.

```ts setup
type Hotel = { limit: number; reserved: Record<string, number>; done: Set<string> };
type Answer = { ok: true } | { ok: false; full: string[] };
const hotel = (limit: number, reserved: Record<string, number> = {}): Hotel => ({ limit, reserved: { ...reserved }, done: new Set() });
```

```ts starter
function reserve(h: Hotel, id: string, nights: string[]): Answer {
  for (const n of nights) {
    if ((h.reserved[n] ?? 0) >= h.limit) return { ok: false, full: [n] };
    h.reserved[n] = (h.reserved[n] ?? 0) + 1;
  }
  return { ok: true };
}
```

```ts tests
test('a stay with room on every night is counted on every night', () => {
  const h = hotel(52, { fri: 51 });
  assert.deepEqual(reserve(h, 'r-1', ['thu', 'fri', 'sat']), { ok: true });
  assert.deepEqual(h.reserved, { thu: 1, fri: 52, sat: 1 });
});
test('one full night means nothing is taken', () => {
  const h = hotel(52, { sat: 52 });
  reserve(h, 'r-1', ['thu', 'fri', 'sat']);
  assert.equal(h.reserved.thu ?? 0, 0, 'thu is now counted as taken and belongs to nobody');
});
test('the answer names every full night', () => {
  const h = hotel(2, { thu: 2, sat: 2 });
  assert.deepEqual(reserve(h, 'r-1', ['thu', 'fri', 'sat']), { ok: false, full: ['thu', 'sat'] });
});
test('a retry is the same reservation, even when the hotel is now full', () => {
  const h = hotel(1);
  reserve(h, 'r-1', ['fri']);
  assert.deepEqual(reserve(h, 'r-1', ['fri']), { ok: true });
  assert.equal(h.reserved.fri, 1);
});
test('a refused id can succeed later', () => {
  const h = hotel(1, { fri: 1 });
  reserve(h, 'r-2', ['fri']);
  h.reserved.fri = 0;
  assert.deepEqual(reserve(h, 'r-2', ['fri']), { ok: true });
  assert.equal(h.reserved.fri, 1);
});
```

```ts solution
function reserve(h: Hotel, id: string, nights: string[]): Answer {
  if (h.done.has(id)) return { ok: true };
  const full = nights.filter((n) => (h.reserved[n] ?? 0) >= h.limit);
  if (full.length > 0) return { ok: false, full };
  for (const n of nights) h.reserved[n] = (h.reserved[n] ?? 0) + 1;
  h.done.add(id);
  return { ok: true };
}
```

```ts wrong | Remembers the id before knowing whether it succeeded
function reserve(h: Hotel, id: string, nights: string[]): Answer {
  if (h.done.has(id)) return { ok: true };
  h.done.add(id);
  const full = nights.filter((n) => (h.reserved[n] ?? 0) >= h.limit);
  if (full.length > 0) return { ok: false, full };
  for (const n of nights) h.reserved[n] = (h.reserved[n] ?? 0) + 1;
  return { ok: true };
}
```

```ts wrong | Checks for a full hotel before recognizing a retry
function reserve(h: Hotel, id: string, nights: string[]): Answer {
  const full = nights.filter((n) => (h.reserved[n] ?? 0) >= h.limit);
  if (full.length > 0) return { ok: false, full };
  if (!h.done.has(id)) for (const n of nights) h.reserved[n] = (h.reserved[n] ?? 0) + 1;
  h.done.add(id);
  return { ok: true };
}
```

hint: Ask every night first. Change counters only after all of them said yes.
why: Checked night by night, the chapter's hotel looked full with 199 room-nights belonging to nobody. In a database this is one transaction, with the client's id as the primary key.

## code | overbook | Choose how far to overbook
see: overbooking

Each reservation arrives with probability `p`, independently. An empty room costs `emptyCost`; a guest sent to another hotel costs `walkCost`. Write `bestAccept(rooms, p, emptyCost, walkCost)`: the number of reservations to accept, from `rooms` to `rooms + 20`, with the lowest **expected** cost per night. `binomial` is given.

```ts setup
// binomial(n, p)[k] is the probability that exactly k of n guests arrive.
function binomial(n: number, p: number): number[] {
  let dist = [1];
  for (let i = 0; i < n; i += 1) {
    const next = new Array<number>(dist.length + 1).fill(0);
    dist.forEach((q, k) => { next[k] = (next[k] as number) + q * (1 - p); next[k + 1] = (next[k + 1] as number) + q * p; });
    dist = next;
  }
  return dist;
}
```

```ts starter
function bestAccept(rooms: number, p: number, emptyCost: number, walkCost: number): number {
  // the average number of arrivals fills the hotel exactly... is that enough?
  return Math.floor(rooms / p);
}
```

```ts tests
test('when a walked guest costs far more than an empty room, stop early', () => {
  assert.equal(bestAccept(100, 0.92, 100, 1000), 105);
});
test('when both cost the same, accept more', () => {
  assert.equal(bestAccept(100, 0.92, 100, 100), 108);
});
test('everyone arrives: never overbook', () => {
  assert.equal(bestAccept(50, 1, 100, 100), 50);
});
test('walking is nearly free: go to the top of the range', () => {
  assert.equal(bestAccept(100, 0.92, 100, 0), 120);
});
```

```ts solution
function bestAccept(rooms: number, p: number, emptyCost: number, walkCost: number): number {
  let best = rooms;
  let bestCost = Infinity;
  for (let n = rooms; n <= rooms + 20; n += 1) {
    const cost = binomial(n, p).reduce((sum, q, k) => sum + q * (emptyCost * Math.max(0, rooms - k) + walkCost * Math.max(0, k - rooms)), 0);
    if (cost < bestCost) { bestCost = cost; best = n; }
  }
  return best;
}
```

```ts wrong | Costs only the average night
function bestAccept(rooms: number, p: number, emptyCost: number, walkCost: number): number {
  let best = rooms;
  let bestCost = Infinity;
  for (let n = rooms; n <= rooms + 20; n += 1) {
    const k = n * p;
    const cost = emptyCost * Math.max(0, rooms - k) + walkCost * Math.max(0, k - rooms);
    if (cost < bestCost) { bestCost = cost; best = n; }
  }
  return best;
}
```

hint: For each `n`, add up over every possible number of arrivals `k`: its probability times what that night would cost.
why: The average hides the nights that hurt. At 110 reservations the average is 101 arrivals, yet guests are turned away on 62% of nights.

## code | line | Give out places fairly
see: waiting-room

`places(joins, opensAt, rand)` returns the accounts in the order they will be admitted. Each join is `{ account, at }`, given in time order.

- One place per account: only its first join counts.
- Everyone who joined **before** `opensAt` is in random order, using `rand()` (0 up to 1). Arriving early gives no advantage.
- Then everyone who joined at or after `opensAt`, in the order they joined.

There is no starter code: write it from the rules above. The checks call `places`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Join = { account: string; at: number };
```

```ts starter
// There is no starter code. Write places(joins: Join[], opensAt: number, rand: () => number): string[].
```

```ts tests
const joins: Join[] = [
  { account: 'ana', at: 1 }, { account: 'bot', at: 2 }, { account: 'bot', at: 3 }, { account: 'ben', at: 4 },
  { account: 'chi', at: 100 }, { account: 'bot', at: 101 }, { account: 'dev', at: 102 },
];
test('one place per account, however often it joins', () => {
  assert.deepEqual([...places(joins, 100, seeded(1))].sort(), ['ana', 'ben', 'bot', 'chi', 'dev']);
});
test('latecomers stand behind everyone who was early, in arrival order', () => {
  assert.deepEqual(places(joins, 100, seeded(2)).slice(3), ['chi', 'dev']);
});
test('each early account is first about a third of the time', () => {
  const rand = seeded(3);
  const first: Record<string, number> = { ana: 0, bot: 0, ben: 0 };
  for (let i = 0; i < 3000; i += 1) {
    const f = places(joins, 100, rand)[0] as string;
    first[f] = (first[f] ?? 0) + 1;
  }
  for (const name of ['ana', 'bot', 'ben']) assert.close(first[name] as number, 1000, 120, name + ' is first too often or too rarely');
});
```

```ts solution
function places(joins: Join[], opensAt: number, rand: () => number): string[] {
  const seen = new Set<string>();
  const early: string[] = [];
  const late: string[] = [];
  for (const j of joins) {
    if (seen.has(j.account)) continue;
    seen.add(j.account);
    (j.at < opensAt ? early : late).push(j.account);
  }
  for (let i = early.length - 1; i > 0; i -= 1) {
    const k = Math.floor(rand() * (i + 1));
    [early[i], early[k]] = [early[k] as string, early[i] as string];
  }
  return [...early, ...late];
}
```

```ts wrong | Shuffles every join, then removes duplicates, so more sessions mean better odds
function places(joins: Join[], opensAt: number, rand: () => number): string[] {
  const early = joins.filter((j) => j.at < opensAt).map((j) => j.account);
  for (let i = early.length - 1; i > 0; i -= 1) {
    const k = Math.floor(rand() * (i + 1));
    [early[i], early[k]] = [early[k] as string, early[i] as string];
  }
  const late = joins.filter((j) => j.at >= opensAt).map((j) => j.account);
  return [...new Set([...early, ...late])];
}
```

```ts wrong | Admits in order of arrival, first come first served
function places(joins: Join[], opensAt: number, rand: () => number): string[] {
  return joins.map((j) => j.account);
}
```

hint: Remove repeats first, then shuffle. A Fisher-Yates shuffle swaps each position with a random one at or before it.
why: If extra sessions bought extra chances, the line would reward exactly the scripts it is there to stop.

## number | size-line | Size the next sale
see: waiting-room

The next sale has 30,000 tickets and 150,000 people. 80% of them have arrived by the end of the first minute, and the rest come over the following four minutes. The booking service completes 300 orders a second, the waiting room admits 90% of that, and each order is one ticket.

field: Admitted a second || 270 || 0 || per second
field: Seconds until the tickets are gone || 111.1 || 1% || s
field: People in the line at the end of the first minute || 103800 || 0 || people

hint: The line is who has arrived minus who has been admitted.
why: The service never sees more than 270 orders a second. Everything above that is in the line, where waiting costs almost nothing.
