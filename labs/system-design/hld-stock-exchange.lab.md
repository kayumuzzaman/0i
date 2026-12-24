---
title: Share a fill, expire orders on replay, repair the feed
minutes: 40
goal: Write pro-rata matching, make a day-order expiry identical on every replica, and build a subscriber that never applies past a gap.
---
The exchange is adding a product with a different matching rule, and two bug reports have arrived: a backup expired orders the primary kept, and a subscriber's book went wrong after a lost packet.

## code | pro-rata | Divide a fill by size
see: matching

Inside one price level, this product shares an incoming quantity **in proportion to order size** instead of oldest first. Write `proRata(level, qty)`. `level` lists the resting orders oldest first. If `qty` covers the whole level, everyone fills completely. Otherwise each order gets `floor(qty × its size / level total)`, and the shares lost to rounding go **one each** to the orders, oldest first. Return the fills in level order, leaving out zeros.

```ts setup
type Order = { id: number; qty: number };
type Fill = { id: number; qty: number };
```

```ts starter
function proRata(level: Order[], qty: number): Fill[] {
  // price-time priority: oldest first
  const fills: Fill[] = [];
  for (const o of level) {
    const n = Math.min(o.qty, qty);
    if (n > 0) fills.push({ id: o.id, qty: n });
    qty -= n;
  }
  return fills;
}
```

```ts tests
const level = [{ id: 1, qty: 200 }, { id: 2, qty: 100 }, { id: 3, qty: 700 }];
test('each order gets its share of the incoming quantity', () => {
  assert.deepEqual(proRata(level, 500), [{ id: 1, qty: 100 }, { id: 2, qty: 50 }, { id: 3, qty: 350 }]);
});
test('rounding leftovers go to the oldest, and every share is handed out', () => {
  const three = [{ id: 1, qty: 10 }, { id: 2, qty: 10 }, { id: 3, qty: 10 }];
  assert.deepEqual(proRata(three, 11), [{ id: 1, qty: 4 }, { id: 2, qty: 4 }, { id: 3, qty: 3 }]);
});
test('tiny fills leave out the orders that get nothing', () => {
  assert.deepEqual(proRata(level, 2), [{ id: 1, qty: 1 }, { id: 3, qty: 1 }]);
});
test('more than the level holds fills everyone, and no more', () => {
  assert.deepEqual(proRata(level, 5000), [{ id: 1, qty: 200 }, { id: 2, qty: 100 }, { id: 3, qty: 700 }]);
});
```

```ts solution
function proRata(level: Order[], qty: number): Fill[] {
  const total = level.reduce((s, o) => s + o.qty, 0);
  const take = Math.min(qty, total);
  const shares = level.map((o) => Math.floor((take * o.qty) / total));
  let left = take - shares.reduce((s, n) => s + n, 0);
  return level
    .map((o, i) => {
      const extra = left > 0 && (shares[i] as number) < o.qty ? 1 : 0;
      left -= extra;
      return { id: o.id, qty: (shares[i] as number) + extra };
    })
    .filter((f) => f.qty > 0);
}
```

```ts wrong | Rounds each share to the nearest, so the total can be more or less than the order
function proRata(level: Order[], qty: number): Fill[] {
  const total = level.reduce((s, o) => s + o.qty, 0);
  const take = Math.min(qty, total);
  return level.map((o) => ({ id: o.id, qty: Math.round((take * o.qty) / total) })).filter((f) => f.qty > 0);
}
```

hint: Round everything down first. The leftover is smaller than the number of orders.
why: Every replica must hand the leftover shares to the same orders, so the rule for them has to be as exact as the rest of matching.

## code | expiry | Expire day orders from the stream
see: sequencing

This engine drops day orders when **its own clock** passes the close, so a replay tonight expires them at a different point. Fix `apply`. Every message carries the time the sequencer stamped on it. When a message's `time` is at or after `CLOSE`, all resting orders expire **before** the message is handled, and a new order that arrives at or after the close is refused.

```ts setup
const CLOSE = 57_600;
type Msg = { time: number; id: number };
```

```ts starter
function apply(resting: number[], m: Msg, clock: () => number): number[] {
  if (clock() >= CLOSE) return [];
  return [...resting, m.id];
}
```

```ts tests
function run(msgs: Msg[], clock: () => number) {
  return msgs.reduce((book, m) => apply(book, m, clock), [] as number[]);
}
const day = [{ time: 100, id: 1 }, { time: 57_599, id: 2 }];
test('before the close, orders rest, whatever the replica’s clock says', () => {
  assert.deepEqual(run(day, () => 99_999), [1, 2], 'a replay at night must not expire them early');
});
test('the first message at the close expires everything, on a slow clock too', () => {
  assert.deepEqual(run([...day, { time: 57_600, id: 3 }], () => 0), []);
});
test('primary, backup and replay agree', () => {
  const msgs = [...day, { time: 57_601, id: 3 }];
  assert.deepEqual(run(msgs, () => 0), run(msgs, () => 99_999));
});
```

```ts solution
function apply(resting: number[], m: Msg, clock: () => number): number[] {
  if (m.time >= CLOSE) return [];
  return [...resting, m.id];
}
```

```ts wrong | Uses the later of the message time and the local clock
function apply(resting: number[], m: Msg, clock: () => number): number[] {
  if (Math.max(m.time, clock()) >= CLOSE) return [];
  return [...resting, m.id];
}
```

hint: The `clock` parameter is the bug. You do not need it at all.
why: Anything an engine reads from outside the stream can differ between copies. The sequencer reads the clock once, and everyone else reads the message.

## code | gaps | Never apply past a gap
see: market-data

`Subscriber.packet(first, messages)` receives a packet whose first message has sequence number `first`. Apply messages strictly in order by pushing them onto `applied`. Keep later ones aside. When messages are missing between what you have and a new packet, return the request `{ from, count }` for the messages missing just before it; otherwise return `null`. A gap already reported by an earlier packet need not be reported again when the new packet follows straight on from held ones. Messages seen twice must not be applied twice.

```ts starter
class Subscriber {
  applied: string[] = [];

  packet(first: number, messages: string[]): { from: number; count: number } | null {
    this.applied.push(...messages);
    return null;
  }
}
```

```ts tests
test('in order packets are applied as they come', () => {
  const s = new Subscriber();
  assert.equal(s.packet(1, ['a', 'b', 'c']), null);
  assert.equal(s.packet(4, ['d']), null);
  assert.deepEqual(s.applied, ['a', 'b', 'c', 'd']);
});
test('a gap is requested and nothing past it is applied', () => {
  const s = new Subscriber();
  s.packet(1, ['a', 'b', 'c']);
  assert.deepEqual(s.packet(7, ['g', 'h', 'i']), { from: 4, count: 3 });
  assert.deepEqual(s.applied, ['a', 'b', 'c']);
});
test('the repair releases what was held, in order', () => {
  const s = new Subscriber();
  s.packet(1, ['a']);
  s.packet(4, ['d', 'e']);
  s.packet(2, ['b', 'c']);
  assert.deepEqual(s.applied, ['a', 'b', 'c', 'd', 'e']);
});
test('a packet that follows held messages asks for nothing new', () => {
  const s = new Subscriber();
  s.packet(1, ['a']);
  s.packet(4, ['d']);
  const again = s.packet(5, ['e']);
  assert.ok(again === null, 'nothing is missing between 4 and 5: the gap before them was already requested');
});
test('duplicates and overlaps are applied once', () => {
  const s = new Subscriber();
  s.packet(1, ['a', 'b']);
  s.packet(1, ['a', 'b']);
  s.packet(2, ['b', 'c']);
  assert.deepEqual(s.applied, ['a', 'b', 'c']);
});
test('a second gap asks only for what is newly missing', () => {
  const s = new Subscriber();
  s.packet(1, ['a', 'b']);
  s.packet(5, ['e', 'f']);
  assert.deepEqual(s.packet(9, ['i']), { from: 7, count: 2 }, 'messages 5 and 6 are already held');
});
```

```ts solution
class Subscriber {
  applied: string[] = [];
  private held = new Map<number, string>();

  packet(first: number, messages: string[]): { from: number; count: number } | null {
    const next = this.applied.length + 1;
    messages.forEach((m, i) => {
      if (first + i >= next) this.held.set(first + i, m);
    });
    let n = next;
    while (this.held.has(n)) {
      this.applied.push(this.held.get(n) as string);
      this.held.delete(n);
      n += 1;
    }
    if (first <= n) return null;
    let from = first;
    while (from > n && !this.held.has(from - 1)) from -= 1;
    return from < first ? { from, count: first - from } : null;
  }
}
```

```ts wrong | Drops the packets that arrive early instead of keeping them
class Subscriber {
  applied: string[] = [];
  packet(first: number, messages: string[]): { from: number; count: number } | null {
    const next = this.applied.length + 1;
    if (first > next) return { from: next, count: first - next };
    this.applied.push(...messages.slice(next - first));
    return null;
  }
}
```

```ts wrong | Asks again for messages it is already holding
class Subscriber {
  applied: string[] = [];
  private next = 1;
  private highest = 0;
  private held = new Map<number, string>();

  packet(first: number, messages: string[]): { from: number; count: number } | null {
    const gap = first > Math.max(this.highest + 1, this.next);
    const request = gap ? { from: this.next, count: first - this.next } : null;
    messages.forEach((m, i) => { if (first + i >= this.next) this.held.set(first + i, m); });
    this.highest = Math.max(this.highest, first + messages.length - 1);
    while (this.held.has(this.next)) {
      this.applied.push(this.held.get(this.next) as string);
      this.held.delete(this.next);
      this.next += 1;
    }
    return request;
  }
}
```

hint: Keep held messages in a map keyed by sequence number, then drain it from the next number you need.
hint: The next number you need is always `applied.length + 1`.
why: An execution against an order you never saw corrupts the book without any error later. Holding the packet costs a little memory and keeps the book right.

## number | budget | The time budget for one busy engine
see: estimates

Volume grows to **4 billion** messages a day over the same 6.5 hour session, with a peak 10 times the average. You run 16 engines, and the busiest takes a tenth of all traffic.

field: Messages a second on the busiest engine at the peak || 170940 || 1% || per second
field: Microseconds for each message there || 5.85 || 1% || µs

hint: 6.5 hours is 23,400 seconds.
why: One book stays on one thread, so the budget is set by the busiest engine, not by the total.
