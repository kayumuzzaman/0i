---
title: Never keep money you did not earn
minutes: 40
goal: Fix a sale that takes money before the bottle drops, decide when to light "exact change only", and give card payments the same hold-then-keep rule.
---
The machine by the print shop door has been keeping people's money when the spiral jams. Cards are coming next month, and the operator wants a lamp that says when the machine cannot give change.

## code | sale | Hold the coins until the bottle drops
see: money

This machine has one product. Its sale is a single function, `step(machine, event)`, which changes `machine` and returns the coins to hand back now. Fix it and add two events the rules need.

- `insert`: hold the coin. When the price is reached, move to `dispensing`. Any coin inserted while dispensing goes straight back.
- `delivered`: the held coins go into `cash`; return nothing (this product is paid exactly or the rest is a tip).
- `failed` and `timeout` while dispensing: return every held coin, and the slot becomes `jammed`.
- `cancel` or `timeout` while paying: return every held coin. `cancel` while dispensing does nothing.
- While `jammed`, every inserted coin goes straight back.

```ts setup
type State = 'paying' | 'dispensing' | 'jammed';
type Machine = { price: number; state: State; held: number[]; cash: number[] };
type Event = { type: 'insert'; coin: number } | { type: 'delivered' | 'failed' | 'timeout' | 'cancel' };
```

```ts starter
function step(m: Machine, event: Event): number[] {
  if (event.type === 'insert') {
    m.cash.push(event.coin);
    if (m.cash.reduce((a, b) => a + b, 0) >= m.price) m.state = 'dispensing';
  }
  return [];
}
```

```ts tests
const machine = (): Machine => ({ price: 125, state: 'paying', held: [], cash: [] });
const run = (m: Machine, ...events: (Event | number)[]) =>
  events.flatMap((e) => step(m, typeof e === 'number' ? { type: 'insert', coin: e } : e));
test('money stays apart until delivery', () => {
  const m = machine();
  run(m, 100, 25);
  assert.equal(m.state, 'dispensing');
  assert.deepEqual(m.cash, []);
  assert.deepEqual(m.held, [100, 25]);
});
test('delivery moves it into the cash box', () => {
  const m = machine();
  assert.deepEqual(run(m, 100, 25, { type: 'delivered' }), []);
  assert.deepEqual(m.cash, [100, 25]);
  assert.deepEqual(m.held, []);
  assert.equal(m.state, 'paying');
});
test('a jam or a silent sensor refunds everything', () => {
  for (const type of ['failed', 'timeout'] as const) {
    const m = machine();
    assert.deepEqual(run(m, 100, 25, { type }), [100, 25], type);
    assert.deepEqual([m.held, m.cash, m.state], [[], [], 'jammed']);
    assert.deepEqual(run(m, 200), [200], 'a jammed slot takes no money');
  }
});
test('a customer who cancels or walks away gets the coins back', () => {
  for (const type of ['cancel', 'timeout'] as const) {
    const m = machine();
    assert.deepEqual(run(m, 100, { type }), [100], type);
    assert.equal(m.state, 'paying');
  }
});
test('cancel is too late once the spiral is turning, and extra coins go back', () => {
  const m = machine();
  assert.deepEqual(run(m, 200, { type: 'cancel' }, 25), [25]);
  assert.deepEqual([m.held, m.state], [[200], 'dispensing']);
});
test('a stray sensor signal while paying changes nothing', () => {
  const m = machine();
  run(m, 100, { type: 'delivered' }, { type: 'failed' });
  assert.deepEqual([m.held, m.cash, m.state], [[100], [], 'paying']);
});
```

```ts solution
function step(m: Machine, event: Event): number[] {
  if (event.type === 'insert') {
    if (m.state !== 'paying') return [event.coin];
    m.held.push(event.coin);
    if (m.held.reduce((a, b) => a + b, 0) >= m.price) m.state = 'dispensing';
    return [];
  }
  if (m.state === 'dispensing') {
    if (event.type === 'delivered') {
      m.cash.push(...m.held.splice(0));
      m.state = 'paying';
    } else if (event.type === 'failed' || event.type === 'timeout') {
      m.state = 'jammed';
      return m.held.splice(0);
    }
  } else if (m.state === 'paying' && (event.type === 'cancel' || event.type === 'timeout')) {
    return m.held.splice(0);
  }
  return [];
}
```

```ts wrong | Lets cancel refund a sale that is already being dispensed
function step(m: Machine, event: Event): number[] {
  if (event.type === 'insert') {
    if (m.state !== 'paying') return [event.coin];
    m.held.push(event.coin);
    if (m.held.reduce((a, b) => a + b, 0) >= m.price) m.state = 'dispensing';
    return [];
  }
  if (event.type === 'cancel') { m.state = m.state === 'jammed' ? 'jammed' : 'paying'; return m.held.splice(0); }
  if (m.state === 'dispensing') {
    if (event.type === 'delivered') { m.cash.push(...m.held.splice(0)); m.state = 'paying'; }
    else { m.state = 'jammed'; return m.held.splice(0); }
  } else if (event.type === 'timeout') return m.held.splice(0);
  return [];
}
```

hint: Decide first which state you are in, then what the event means there.
hint: `splice(0)` empties an array and returns what was in it.
why: One event means different things in different states. With the coins held apart, every unhappy path is the same line: give back what is held.

## code | exact-change | Light the "exact change only" lamp
see: change

A product costs `price` cents. The lamp must light when **any** single coin of 100 or 200 that is more than the price could not be changed from the machine's own coins plus that coin. Write `needsExactChange(price, box)`. Greedy search is not good enough.

There is no starter code: write it from the rules above. The checks call `needsExactChange`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Box = Record<number, number>;
```

```ts starter
// There is no starter code. Write needsExactChange(price: number, box: Box): boolean.
```

```ts tests
test('plenty of coins: no lamp', () => {
  assert.equal(needsExactChange(125, { 5: 10, 10: 10, 25: 10 }), false);
});
test('an empty till: lamp', () => {
  assert.equal(needsExactChange(125, {}), true);
});
test('the change exists although the largest coin first cannot find it', () => {
  assert.equal(needsExactChange(170, { 25: 1, 10: 3 }), false, '30 is 10 + 10 + 10');
});
test('one bad coin is enough: 75 can be changed, 175 cannot', () => {
  assert.equal(needsExactChange(25, { 25: 3 }), true);
});
test('a coin that does not cover the price is ignored', () => {
  assert.equal(needsExactChange(150, { 25: 2 }), false);
});
```

```ts solution
function needsExactChange(price: number, box: Box): boolean {
  return [100, 200].filter((coin) => coin > price).some((coin) => {
    const till: Box = { ...box, [coin]: (box[coin] ?? 0) + 1 };
    let reachable = new Set([0]);
    for (const [value, count] of Object.entries(till)) {
      for (let n = 0; n < count; n += 1) {
        reachable = new Set([...reachable, ...[...reachable].map((a) => a + Number(value)).filter((a) => a <= coin - price)]);
      }
    }
    return !reachable.has(coin - price);
  });
}
```

```ts wrong | Takes the largest coin first
function needsExactChange(price: number, box: Box): boolean {
  return [100, 200].filter((coin) => coin > price).some((coin) => {
    let left = coin - price;
    for (const value of [200, 100, 25, 10, 5]) {
      let have = (box[value] ?? 0) + (value === coin ? 1 : 0);
      while (have > 0 && left >= value) { left -= value; have -= 1; }
    }
    return left !== 0;
  });
}
```

```ts wrong | Lights the lamp only when the till is empty
function needsExactChange(price: number, box: Box): boolean {
  return Object.values(box).every((n) => n === 0);
}
```

hint: Build the set of amounts you can pay, adding one physical coin at a time.
why: The lamp is the change check moved earlier, so the customer learns it before the coins go in.

## code | card | Hold, then keep, with a card
see: extend

Write `cardSale(payment, release, cents)`. Authorize first. If the bank refuses, release nothing and return `'declined'`. Otherwise release the product: on `true` capture the hold and return `'sold'`; on `false`, or if `release` throws, void the hold and return `'refunded'`.

```ts setup
interface Payment {
  authorize(cents: number): Promise<string | null>;
  capture(hold: string): Promise<void>;
  void(hold: string): Promise<void>;
}
type Release = () => Promise<boolean>;
```

```ts starter
async function cardSale(payment: Payment, release: Release, cents: number): Promise<'sold' | 'declined' | 'refunded'> {
  const hold = await payment.authorize(cents);
  await payment.capture(hold!);
  await release();
  return 'sold';
}
```

```ts tests
const bank = (log: string[], answer: string | null = 'h1'): Payment => ({
  authorize: async (c) => { log.push(`authorize ${c}`); return answer; },
  capture: async (h) => { log.push(`capture ${h}`); },
  void: async (h) => { log.push(`void ${h}`); },
});
const motor = (log: string[], result: boolean | Error): Release => async () => {
  log.push('release');
  if (result instanceof Error) throw result;
  return result;
};
const sale = async (result: boolean | Error, answer: string | null = 'h1') => {
  const log: string[] = [];
  const outcome = await cardSale(bank(log, answer), motor(log, result), 125);
  return [outcome, ...log];
};
test('capture only after the product dropped', async () => {
  assert.deepEqual(await sale(true), ['sold', 'authorize 125', 'release', 'capture h1']);
});
test('a declined card releases nothing', async () => {
  assert.deepEqual(await sale(true, null), ['declined', 'authorize 125']);
});
test('a jam voids the hold', async () => {
  assert.deepEqual(await sale(false), ['refunded', 'authorize 125', 'release', 'void h1']);
  assert.deepEqual(await sale(new Error('motor')), ['refunded', 'authorize 125', 'release', 'void h1']);
});
```

```ts solution
async function cardSale(payment: Payment, release: Release, cents: number): Promise<'sold' | 'declined' | 'refunded'> {
  const hold = await payment.authorize(cents);
  if (hold === null) return 'declined';
  let dropped = false;
  try {
    dropped = await release();
  } catch {
    dropped = false;
  }
  if (!dropped) {
    await payment.void(hold);
    return 'refunded';
  }
  await payment.capture(hold);
  return 'sold';
}
```

```ts wrong | Leaves the hold on the customer's card when the motor throws
async function cardSale(payment: Payment, release: Release, cents: number): Promise<'sold' | 'declined' | 'refunded'> {
  const hold = await payment.authorize(cents);
  if (hold === null) return 'declined';
  if (!(await release())) { await payment.void(hold); return 'refunded'; }
  await payment.capture(hold);
  return 'sold';
}
```

hint: Treat a thrown error from `release` as "nothing dropped".
why: An authorization is the card's version of coins held in the state object: it stays the customer's money until delivery is known.
