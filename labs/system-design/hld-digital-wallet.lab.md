---
title: Finish transfers that cross partitions, and add holds
minutes: 40
goal: Write the relay that survives crashes, add a reservation to the event log, and catch a decision that replays differently.
---
Ana and Ben now live in different partitions. Each partition changes only by appending events, and everything else must be safe to do again.

## code | relay | Deliver and settle, however often you crash
see: cross

`relay(a, b, crash)` finishes the transfers that partition `a` started towards partition `b`. For each entry of `a.outgoing`: deliver it with `b.receive`, then tell the sender what happened with `a.settle(id, ok)`. `crash(step)` throws when the simulated process dies; call it with `'delivered'` between the two calls. The next run starts from what the partitions hold, nothing else.

```ts setup
type Send = { to: string; amount: number; from: string };
function partition(balances: Record<string, number>) {
  const bal = new Map(Object.entries(balances));
  const outgoing = new Map<string, Send>();
  const seen = new Map<string, boolean>();
  return {
    outgoing,
    balance: (w: string) => bal.get(w) ?? 0,
    total: () => [...bal.values()].reduce((s, n) => s + n, 0) + [...outgoing.values()].reduce((s, o) => s + o.amount, 0),
    start(id: string, from: string, to: string, amount: number) {
      bal.set(from, (bal.get(from) ?? 0) - amount);
      outgoing.set(id, { from, to, amount });
    },
    // false: the receiver refuses, such as a closed wallet. The same id always gets the same answer and credits once.
    receive(id: string, to: string, amount: number): boolean {
      if (!seen.has(id)) {
        seen.set(id, bal.has(to));
        if (bal.has(to)) bal.set(to, (bal.get(to) as number) + amount);
      }
      return seen.get(id) as boolean;
    },
    settle(id: string, ok: boolean) {
      const o = outgoing.get(id);
      if (!o) return;
      if (!ok) bal.set(o.from, (bal.get(o.from) as number) + o.amount);
      outgoing.delete(id);
    },
  };
}
type Partition = ReturnType<typeof partition>;
const world = () => ({ a: partition({ ana: 100 }), b: partition({ ben: 0 }) });
const calm = () => {};
```

```ts starter
function relay(a: Partition, b: Partition, crash: (step: string) => void): void {
  for (const [id, send] of a.outgoing) {
    a.settle(id, true);
    crash('delivered');
    b.receive(id, send.to, send.amount);
  }
}
```

```ts tests
test('a calm run delivers and settles', () => {
  const { a, b } = world();
  a.start('t1', 'ana', 'ben', 30);
  relay(a, b, calm);
  assert.equal(b.balance('ben'), 30);
  assert.equal(a.outgoing.size, 0);
});
test('a crash between the two halves loses nothing', () => {
  const { a, b } = world();
  a.start('t1', 'ana', 'ben', 30);
  assert.throws(() => relay(a, b, () => { throw new Error('crash'); }));
  relay(a, b, calm);
  assert.equal(b.balance('ben'), 30, 'the money left Ana and never arrived');
  assert.equal(a.outgoing.size, 0);
});
test('a transfer to a closed wallet comes back', () => {
  const { a, b } = world();
  a.start('t2', 'ana', 'nobody', 30);
  relay(a, b, calm);
  assert.equal(a.balance('ana'), 100);
  assert.equal(a.total() + b.total(), 100);
});
```

```ts solution
function relay(a: Partition, b: Partition, crash: (step: string) => void): void {
  for (const [id, send] of [...a.outgoing]) {
    const ok = b.receive(id, send.to, send.amount);
    crash('delivered');
    a.settle(id, ok);
  }
}
```

```ts wrong | Settles as successful whatever the receiver said
function relay(a: Partition, b: Partition, crash: (step: string) => void): void {
  for (const [id, send] of [...a.outgoing]) {
    b.receive(id, send.to, send.amount);
    crash('delivered');
    a.settle(id, true);
  }
}
```

hint: The record in `outgoing` is what lets a restarted relay know there is work. When is it safe to remove it?
why: Deliver first, settle second, and every crash leaves something to resume from. The receiver's memory of ids turns the repeat into nothing.

## code | holds | Hold money for a purchase
see: event-sourcing

A shop wants to reserve money now and take it later. Write `decide(wallet, command)`. It returns the events to append (none if nothing should change); `apply` is given. Commands:

- `hold`: reserve `amount` under `id`, if the **available** money (balance minus all holds) covers it. Otherwise one `Rejected` event.
- `post`: take the held amount. `void`: release it.
- A `hold` whose id was seen before, or a `post` or `void` with no open hold, produces no events.

Amounts are positive integers.

There is no starter code: write it from the rules above. The checks call `decide`, then apply its events with the given `apply`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Wallet = { balance: number; holds: Map<string, number>; seen: Set<string> };
type Command = { type: 'hold'; id: string; amount: number } | { type: 'post' | 'void'; id: string };
type Event =
  | { type: 'Held'; id: string; amount: number }
  | { type: 'Posted' | 'Voided' | 'Rejected'; id: string };
function apply(w: Wallet, e: Event): void {
  if (e.type === 'Held') w.holds.set(e.id, e.amount);
  if (e.type === 'Posted') { w.balance -= w.holds.get(e.id) as number; w.holds.delete(e.id); }
  if (e.type === 'Voided') w.holds.delete(e.id);
  w.seen.add(e.id);
}
```

```ts starter
// There is no starter code. Write decide(w: Wallet, c: Command): Event[].
```

```ts tests
function run(commands: Command[]) {
  const w: Wallet = { balance: 100, holds: new Map(), seen: new Set() };
  const log: Event[] = [];
  for (const c of commands) for (const e of decide(w, c)) { log.push(e); apply(w, e); }
  return { w, log };
}
test('a hold then a post takes the money once, even if posted twice', () => {
  const { w, log } = run([{ type: 'hold', id: 'h1', amount: 30 }, { type: 'post', id: 'h1' }, { type: 'post', id: 'h1' }]);
  assert.equal(w.balance, 70);
  assert.equal(log.length, 2);
});
test('two holds cannot promise the same money', () => {
  const { w, log } = run([{ type: 'hold', id: 'h1', amount: 70 }, { type: 'hold', id: 'h2', amount: 70 }]);
  assert.equal(log[1]?.type, 'Rejected', 'the second hold was promised money that is already held');
  assert.equal(w.holds.size, 1);
});
test('a voided hold frees the money, and a retried hold does not come back', () => {
  const hold: Command = { type: 'hold', id: 'h1', amount: 70 };
  const { w, log } = run([hold, { type: 'void', id: 'h1' }, hold, { type: 'hold', id: 'h2', amount: 100 }]);
  assert.deepEqual(log.map((e) => e.type), ['Held', 'Voided', 'Held']);
  assert.equal(w.balance, 100);
});
test('nothing happens for an unknown hold', () => {
  assert.equal(run([{ type: 'void', id: 'zz' }]).log.length, 0);
});
```

```ts solution
function decide(w: Wallet, c: Command): Event[] {
  if (c.type === 'hold') {
    if (w.seen.has(c.id)) return [];
    const held = [...w.holds.values()].reduce((s, n) => s + n, 0);
    return c.amount <= w.balance - held ? [{ type: 'Held', id: c.id, amount: c.amount }] : [{ type: 'Rejected', id: c.id }];
  }
  if (!w.holds.has(c.id)) return [];
  return [{ type: c.type === 'post' ? 'Posted' : 'Voided', id: c.id }];
}
```

```ts wrong | Checks the balance and forgets what is already held
function decide(w: Wallet, c: Command): Event[] {
  if (c.type === 'hold') {
    if (w.seen.has(c.id)) return [];
    return c.amount <= w.balance ? [{ type: 'Held', id: c.id, amount: c.amount }] : [{ type: 'Rejected', id: c.id }];
  }
  if (!w.holds.has(c.id)) return [];
  return [{ type: c.type === 'post' ? 'Posted' : 'Voided', id: c.id }];
}
```

```ts wrong | Checks the balance instead of the money that is not already held
function decide(w: Wallet, c: Command): Event[] {
  if (c.type === 'hold') return c.amount <= w.balance ? [{ type: 'Held', id: c.id, amount: c.amount }] : [{ type: 'Rejected', id: c.id }];
  return [{ type: c.type === 'post' ? 'Posted' : 'Voided', id: c.id }];
}
```

hint: Available is balance minus the sum of `w.holds`.
why: This is try-confirm-cancel inside one partition: only the amount is reserved, so a busy wallet stays usable.

## code | replay | Make the fee replay the same
see: event-sourcing

A fee of 1 cent is waived for transfers made in an even second. Replicas that apply the same log at different moments now disagree. Fix `decide` and `apply`: the clock may be read **once**, when the transfer is decided, and the event must carry the result.

```ts setup
type Transferred = { amount: number; fee?: number };
```

```ts starter
function decide(amount: number, now: () => number): Transferred {
  return { amount };
}

function apply(balance: number, e: Transferred, now: () => number): number {
  const fee = now() % 2 === 0 ? 0 : 1;
  return balance - e.amount - fee;
}
```

```ts tests
test('the fee follows the second in which the transfer was decided', () => {
  assert.equal(apply(100, decide(30, () => 10), () => 10), 70);
  assert.equal(apply(100, decide(30, () => 11), () => 11), 69);
});
test('a replay years later gives the same balance', () => {
  const e = decide(30, () => 11);
  assert.equal(apply(100, e, () => 11), apply(100, e, () => 200_000_000));
  assert.equal(apply(100, e, () => 12), 69);
});
```

```ts solution
function decide(amount: number, now: () => number): Transferred {
  return { amount, fee: now() % 2 === 0 ? 0 : 1 };
}

function apply(balance: number, e: Transferred, now: () => number): number {
  return balance - e.amount - (e.fee as number);
}
```

```ts wrong | Stores the time of the decision but still reads the clock when applying
function decide(amount: number, now: () => number): Transferred {
  return { amount, fee: now() % 2 };
}
function apply(balance: number, e: Transferred, now: () => number): number {
  return balance - e.amount - (now() % 2 === 0 ? 0 : (e.fee as number));
}
```

hint: `apply` should not call `now` at all.
why: Rules that depend on the outside world are decided once and written down. Then every replica and every later replay reads the same value.

## number | partitions | Size a bigger wallet
see: estimates

The peak grows to **3,000,000** transfers a second, and a partition still takes 200,000 events a second. A transfer is 1 event inside a partition and 3 across. Use 2.96 events a transfer (most cross).

field: Partitions needed || 45 || 0 || partitions
field: Share of transfers that cross partitions with that many, wallets spread evenly || 97.8 || 0.5% || %

hint: Partitions: events a second divided by 200,000, rounded up. A transfer crosses with probability 1 − 1/P.
why: More partitions mean almost every transfer crosses, so the average creeps towards 3 events and each added partition carries a little less.
