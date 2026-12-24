---
title: Answer the interviewer's follow-ups on expense sharing
minutes: 45
goal: Rotate the leftover cent, accept several payers for one bill, settle a group greedily and find the true minimum number of payments.
---
Your design divides a bill without losing a cent and keeps balances that add up to zero. Now the follow-ups arrive: the same friend always pays the extra cent, two people split the hotel at the desk, and someone asks for "simplify debts". All amounts here are whole cents.

## code | rotate-cent | Stop the first name always getting the extra cent
see: allocate

Write `allocate(cents, weights, start)`, the largest remainder method with one change. Each part first gets the whole cents of `cents × weight ÷ total`. The cents left over go one each to the parts that lost the largest fractions. **Among equal fractions, the first one at or after position `start` wins**, wrapping round to the beginning.

`cents` is zero or more, `weights` are positive whole numbers, and `start` is from 0 to `weights.length - 1`.

```ts starter
function allocate(cents: number, weights: number[], start: number): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => Math.round((cents * w) / total));
}
```

```ts tests
test('the parts always add up, and each is within a cent of its exact share', () => {
  const random = seeded(5);
  for (let k = 0; k < 2000; k += 1) {
    const weights = Array.from({ length: 1 + Math.floor(random() * 5) }, () => 1 + Math.floor(random() * 9));
    const cents = Math.floor(random() * 100_000);
    const total = weights.reduce((a, b) => a + b, 0);
    const parts = allocate(cents, weights, Math.floor(random() * weights.length));
    assert.equal(parts.reduce((a, b) => a + b, 0), cents, `parts of ${cents} by ${weights}`);
    assert.ok(parts.every((p, i) => Math.abs(p - (cents * weights[i]) / total) < 1), `a part of ${cents} by ${weights} is a cent or more off`);
  }
});
test('the dinner: 85.50 in shares of 1, 1 and 2', () => {
  assert.deepEqual(allocate(8550, [1, 1, 2], 0), [2138, 2137, 4275]);
  assert.deepEqual(allocate(8550, [1, 1, 2], 1), [2137, 2138, 4275]);
});
test('a tie wraps round from the starting position', () => {
  assert.deepEqual(allocate(100, [1, 1, 1], 0), [34, 33, 33]);
  assert.deepEqual(allocate(100, [1, 1, 1], 2), [33, 33, 34]);
  assert.deepEqual(allocate(101, [1, 1, 1], 2), [34, 33, 34]);
});
test('a larger fraction still beats the starting position', () => {
  assert.deepEqual(allocate(10, [1, 2], 0), [3, 7]);
});
test('equal fractions tie even when the parts differ in size', () => {
  assert.deepEqual(allocate(100, [1, 4, 1], 2), [17, 66, 17]);
});
```

```ts solution
function allocate(cents: number, weights: number[], start: number): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  const rests = weights.map((w) => (cents * w) % total);
  const parts = weights.map((w, i) => (cents * w - rests[i]) / total);
  const turn = (i: number) => (i - start + weights.length) % weights.length;
  const order = weights.map((_, i) => i).sort((a, b) => rests[b] - rests[a] || turn(a) - turn(b));
  const left = cents - parts.reduce((a, b) => a + b, 0);
  for (const i of order.slice(0, left)) parts[i] += 1;
  return parts;
}
```

```ts wrong | Gives the leftover cents from the start position, ignoring who lost the most
function allocate(cents: number, weights: number[], start: number): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map((w) => Math.floor((cents * w) / total));
  let left = cents - parts.reduce((a, b) => a + b, 0);
  for (let i = start; left > 0; i = (i + 1) % parts.length, left -= 1) parts[i] += 1;
  return parts;
}
```

```ts wrong | Breaks ties by position in the list and ignores start
function allocate(cents: number, weights: number[], start: number): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  const rests = weights.map((w) => (cents * w) % total);
  const parts = weights.map((w, i) => (cents * w - rests[i]) / total);
  const order = weights.map((_, i) => i).sort((a, b) => rests[b] - rests[a] || a - b);
  for (const i of order.slice(0, cents - parts.reduce((a, b) => a + b, 0))) parts[i] += 1;
  return parts;
}
```
```ts wrong | Compares the lost fractions as floating point numbers, so equal fractions differ
function allocate(cents: number, weights: number[], start: number): number[] {
  const n = weights.length, total = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (cents * w) / total);
  const parts = exact.map(Math.floor);
  const left = cents - parts.reduce((a, b) => a + b, 0);
  const order = weights.map((_, i) => i).sort((a, b) => (exact[b] - parts[b]) - (exact[a] - parts[a]) || ((a - start + n) % n) - ((b - start + n) % n));
  for (const i of order.slice(0, left)) parts[i] += 1;
  return parts;
}
```

hint: Keep the lost fraction as the remainder `(cents * w) % total`. Whole numbers compare exactly.
hint: `(i - start + n) % n` says how far position `i` is after `start`. Use it as the second sort key.
why: Deriving `start` from the expense id keeps the result repeatable, so the stored shares can be checked, while no one person is favored over many expenses.

## code | payers | Let several people pay one bill
see: group

Write `balances(entries)`. Each entry is an expense with `paid` (who handed over how much) and `shares` (who owes how much), or a reversal of an expense by id. Return each person's net position: positive if owed money.

Throw if an expense's `paid` and `shares` do not add up to the same total. A reversed expense counts for nothing, but it must still be in the list: do not change the entries.

```ts setup
type Amounts = Record<string, number>;
type Entry = { id: string; paid: Amounts; shares: Amounts } | { reverses: string };
```

```ts starter
function balances(entries: Entry[]): Amounts {
  const net: Amounts = {};
  for (const e of entries) {
    if ('reverses' in e) continue;
    const [payer] = Object.keys(e.paid);
    const total = Object.values(e.paid).reduce((a, b) => a + b, 0);
    net[payer] = (net[payer] ?? 0) + total;
    for (const [who, share] of Object.entries(e.shares)) net[who] = (net[who] ?? 0) - share;
  }
  return net;
}
```

```ts tests
const hotel: Entry = { id: 'e1', paid: { ana: 20000, ben: 16000 }, shares: { ana: 9000, ben: 9000, chloe: 9000, dev: 9000 } };
const taxi: Entry = { id: 'e2', paid: { chloe: 4200 }, shares: { ana: 1050, dev: 3150 } };

test('each payer gains what they paid', () => {
  assert.deepEqual(balances([hotel]), { ana: 11000, ben: 7000, chloe: -9000, dev: -9000 });
});
test('balances carry over from one expense to the next', () => {
  assert.deepEqual(balances([hotel, taxi]), { ana: 9950, ben: 7000, chloe: -4800, dev: -12150 });
});
test('a reversal cancels its expense and nothing else', () => {
  const entries: Entry[] = [hotel, taxi, { reverses: 'e1' }];
  const copy = JSON.stringify(entries);
  const net = balances(entries);
  assert.deepEqual([net.chloe, net.ana, net.dev, net.ben ?? 0], [4200, -1050, -3150, 0]);
  assert.equal(JSON.stringify(entries), copy, 'history must not be edited');
});
test('a bill that does not account for every cent is refused', () => {
  assert.throws(() => balances([{ id: 'x', paid: { ana: 1000 }, shares: { ana: 500, ben: 499 } }]));
  assert.throws(() => balances([{ id: 'x', paid: { ana: 600, ben: 500 }, shares: { ana: 1000 } }]));
  assert.throws(() => balances([
    { id: 'y', paid: { ana: 1000 }, shares: { ben: 999 } },
    { id: 'z', paid: { ana: 1000 }, shares: { ben: 1001 } },
  ]), undefined, 'each expense must add up by itself, not only the whole list');
});
```

```ts solution
function balances(entries: Entry[]): Amounts {
  const reversed = new Set(entries.flatMap((e) => ('reverses' in e ? [e.reverses] : [])));
  const net: Amounts = {};
  const sum = (a: Amounts) => Object.values(a).reduce((x, y) => x + y, 0);
  for (const e of entries) {
    if ('reverses' in e || reversed.has(e.id)) continue;
    if (sum(e.paid) !== sum(e.shares)) throw new Error(`${e.id} does not add up`);
    for (const [who, cents] of Object.entries(e.paid)) net[who] = (net[who] ?? 0) + cents;
    for (const [who, cents] of Object.entries(e.shares)) net[who] = (net[who] ?? 0) - cents;
  }
  return net;
}
```

```ts wrong | Credits every payer but trusts the totals
function balances(entries: Entry[]): Amounts {
  const reversed = new Set(entries.flatMap((e) => ('reverses' in e ? [e.reverses] : [])));
  const net: Amounts = {};
  for (const e of entries) {
    if ('reverses' in e || reversed.has(e.id)) continue;
    for (const [who, cents] of Object.entries(e.paid)) net[who] = (net[who] ?? 0) + cents;
    for (const [who, cents] of Object.entries(e.shares)) net[who] = (net[who] ?? 0) - cents;
  }
  return net;
}
```
```ts wrong | Checks only that the whole list adds up to zero
function balances(entries: Entry[]): Amounts {
  const gone = new Set(entries.flatMap((e) => 'reverses' in e ? [e.reverses] : []));
  const net: Amounts = {};
  const sum = (a: Amounts) => Object.values(a).reduce((x, y) => x + y, 0);
  for (const e of entries) {
    if ('reverses' in e || gone.has(e.id)) continue;
    
    for (const [w, c] of Object.entries(e.paid)) net[w] = (net[w] ?? 0) + c;
    for (const [w, c] of Object.entries(e.shares)) net[w] = (net[w] ?? 0) - c;
  }
  if (sum(net) !== 0) throw new Error("x");
  return net;
}
```
```ts wrong | Replaces a person's balance with each new amount paid
function balances(entries: Entry[]): Amounts {
  const gone = new Set(entries.flatMap((e) => 'reverses' in e ? [e.reverses] : []));
  const net: Amounts = {};
  const sum = (a: Amounts) => Object.values(a).reduce((x, y) => x + y, 0);
  for (const e of entries) {
    if ('reverses' in e || gone.has(e.id)) continue;
    if (sum(e.paid) !== sum(e.shares)) throw new Error('unbalanced');
    for (const [w, c] of Object.entries(e.paid)) net[w] = c;
    for (const [w, c] of Object.entries(e.shares)) net[w] = (net[w] ?? 0) - c;
  }
  return net;
}
```

hint: Collect the reversed ids first, then walk the entries and skip those.
why: The only new rule is that money in equals money owed for each entry. Balances still add to zero, and the code that settles up does not change at all.

## code | greedy | Settle up in at most n − 1 payments
see: greedy

Write `settle(net)`. `net` maps each person to a balance, and the balances add up to zero. Return payments `{ from, to, cents }` that bring everyone to zero. Pay the largest debt to the largest credit, again and again.

```ts setup
type Payment = { from: string; to: string; cents: number };
```

```ts starter
function settle(net: Record<string, number>): Payment[] {
  return [];
}
```

```ts tests
const settles = (net: Record<string, number>) => {
  const left = { ...net };
  const plan = settle({ ...net });
  for (const p of plan) {
    assert.ok(Number.isInteger(p.cents) && p.cents > 0, 'every payment is a positive whole number of cents');
    left[p.from] += p.cents;
    left[p.to] -= p.cents;
    assert.ok(net[p.from] < 0 && net[p.to] > 0 && left[p.from] <= 0 && left[p.to] >= 0, `${p.from} paid ${p.to} more than was owed, or someone paid who owed nothing`);
  }
  assert.ok(Object.values(left).every((c) => c === 0), `not everyone is at zero: ${JSON.stringify(left)}`);
  return plan;
};
test('the weekend away takes three payments to Ana', () => {
  const plan = settles({ ana: 22312, ben: -4587, chloe: -9075, dev: -8650 });
  assert.deepEqual(plan.map((p) => `${p.from} ${p.cents}`), ['chloe 9075', 'dev 8650', 'ben 4587']);
});
test('after each payment, the largest debt and credit are found again', () => {
  const plan = settles({ ana: 100, ben: 90, chloe: -80, dev: -75, eve: -35 });
  assert.deepEqual(plan.map((p) => `${p.from}>${p.to} ${p.cents}`), ['chloe>ana 80', 'dev>ben 75', 'eve>ana 20', 'eve>ben 15']);
});
test('random groups settle in at most n − 1 payments', () => {
  const random = seeded(11);
  for (let k = 0; k < 500; k += 1) {
    const values = Array.from({ length: 2 + Math.floor(random() * 8) }, () => Math.floor(random() * 2000) - 1000);
    values.push(-values.reduce((a, b) => a + b, 0));
    const net = Object.fromEntries(values.map((v, i) => [`p${i}`, v]));
    const people = values.filter((v) => v !== 0).length;
    assert.ok(settles(net).length <= Math.max(0, people - 1), `too many payments for ${values}`);
  }
});
```

```ts solution
function settle(net: Record<string, number>): Payment[] {
  const left = Object.entries(net).map(([who, cents]) => ({ who, cents }));
  const plan: Payment[] = [];
  for (;;) {
    left.sort((a, b) => a.cents - b.cents);
    const debtor = left[0];
    const creditor = left[left.length - 1];
    if (!debtor || debtor.cents === 0) return plan;
    const cents = Math.min(-debtor.cents, creditor.cents);
    plan.push({ from: debtor.who, to: creditor.who, cents });
    debtor.cents += cents;
    creditor.cents -= cents;
  }
}
```

```ts wrong | Pays the whole debt even when the creditor is owed less
function settle(net: Record<string, number>): Payment[] {
  const left = Object.entries(net).map(([who, cents]) => ({ who, cents }));
  const plan: Payment[] = [];
  for (let k = 0; k < 100; k += 1) {
    left.sort((a, b) => a.cents - b.cents);
    const debtor = left[0];
    const creditor = left[left.length - 1];
    if (debtor.cents === 0) return plan;
    const cents = -debtor.cents;
    plan.push({ from: debtor.who, to: creditor.who, cents });
    debtor.cents += cents;
    creditor.cents -= cents;
  }
  return plan;
}
```
```ts wrong | Sorts once and walks down both lists
function settle(net: Record<string, number>): Payment[] {
  const d = Object.entries(net).filter(([, c]) => c < 0).map(([n, c]) => ({ n, c: -c })).sort((a, b) => b.c - a.c);
  const cr = Object.entries(net).filter(([, c]) => c > 0).map(([n, c]) => ({ n, c })).sort((a, b) => b.c - a.c);
  const out: Payment[] = []; let i = 0, j = 0;
  while (i < d.length && j < cr.length) {
    const x = Math.min(d[i].c, cr[j].c); out.push({ from: d[i].n, to: cr[j].n, cents: x });
    d[i].c -= x; cr[j].c -= x; if (!d[i].c) i++; if (!cr[j].c) j++;
  }
  return out;
}
```

hint: Each payment is the smaller of the debt and the credit, so at least one person reaches zero.
why: Each payment removes at least one person and the last removes two, which is the whole proof of the n − 1 bound.

## code | fewest | Find how few payments are possible
see: fewest

The fewest payments equal the number of people with a non-zero balance, minus the largest number of separate groups that each add up to zero. Write `fewestPayments(values)` for up to 12 balances that add up to zero.

```ts starter
function fewestPayments(values: number[]): number {
  return Math.max(0, values.filter((v) => v !== 0).length - 1);
}
```

```ts tests
test('two pairs need two payments', () => {
  assert.equal(fewestPayments([500, -500, 70, -70]), 2);
});
test('the group of five where greedy needs four', () => {
  assert.equal(fewestPayments([30, 20, 20, -40, -30]), 3);
});
test('settled people do not count', () => {
  assert.equal(fewestPayments([0, 0, 0]), 0);
  assert.equal(fewestPayments([10, 0, -10]), 1);
});
test('the first zero-sum group you find is not always the best one to take', () => {
  assert.equal(fewestPayments([6, 4, -10, 3, 3, -6]), 4);
  assert.equal(fewestPayments([5, 5, -10, 7, 3, -4, -6]), 5);
  assert.equal(fewestPayments([9, -7, -3, -2, -1, 5, -3, -6, 8]), 6);
});
test('twelve people in six pairs', () => {
  assert.equal(fewestPayments([1, 2, 4, 8, 16, 32, -32, -16, -8, -4, -2, -1]), 6);
});
```

```ts solution
function fewestPayments(values: number[]): number {
  const v = values.filter((x) => x !== 0);
  const size = 1 << v.length;
  const sum = new Array<number>(size).fill(0);
  const groups = new Array<number>(size).fill(0);
  for (let mask = 1; mask < size; mask += 1) {
    let best = 0;
    for (let i = 0; i < v.length; i += 1) {
      if (!(mask & (1 << i))) continue;
      sum[mask] = sum[mask ^ (1 << i)] + v[i];
      best = Math.max(best, groups[mask ^ (1 << i)]);
    }
    groups[mask] = best + (sum[mask] === 0 ? 1 : 0);
  }
  return v.length - groups[size - 1];
}
```

```ts wrong | Removes opposite pairs and assumes the rest is one group
function fewestPayments(values: number[]): number {
  const v = values.filter((x) => x !== 0);
  let pairs = 0;
  while (v.length) {
    const x = v.pop()!;
    const i = v.indexOf(-x);
    if (i >= 0) { v.splice(i, 1); pairs += 1; } else {
      return values.filter((y) => y !== 0).length - pairs - 1;
    }
  }
  return values.filter((y) => y !== 0).length - pairs;
}
```
```ts wrong | Takes the smallest zero-sum group first, again and again
function fewestPayments(values: number[]): number {
  let v = values.filter((x) => x !== 0); const n = v.length; let groups = 0;
  while (v.length) {
    let pick = 0, size = 99;
    for (let m = 1; m < 1 << v.length; m++) {
      let s = 0, c = 0; for (let i = 0; i < v.length; i++) if (m & (1 << i)) { s += v[i]; c++; }
      if (s === 0 && c < size) { pick = m; size = c; }
    }
    v = v.filter((_, i) => !(pick & (1 << i))); groups++;
  }
  return n - groups;
}
```

hint: Number the subsets with bits. For each subset, ask how many zero-sum groups it can be cut into.
hint: That number is the best over "the subset without one person", plus one if this subset itself adds up to zero.
why: The table has 2ⁿ entries, so each extra person doubles the work. That is why the app can do this for a dinner table and falls back to greedy for a large group.
