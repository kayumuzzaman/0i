---
title: Make failure testable
minutes: 35
goal: Put a voucher's failures in its signature, repair a safety net that catches nothing, and write a property check that finds bugs you did not think of.
---
The print shop now takes vouchers and payments. Both can fail in ways a customer must be told about, and in ways a customer must never see.

## code | voucher | Put the outcomes in the signature
see: testable

The old function reads the clock and throws strings. Write `redeem(voucher, cartCents, now)` as a pure decision that returns a result. `voucher` may be `undefined` when the code does not exist.

Check in this order: `not-found`; `used`; `expired` when `now` is after `expiresAt` (at exactly `expiresAt` it is still good); `too-small` when the cart is below `minimumCents`, carrying `missingCents`. A success carries `discountCents`, never more than the cart.

```ts setup
type Voucher = { offCents: number; minimumCents: number; expiresAt: Date; used: boolean };
type Refusal = { kind: 'not-found' } | { kind: 'used' } | { kind: 'expired' } | { kind: 'too-small'; missingCents: number };
type Result = { ok: true; discountCents: number } | { ok: false; error: Refusal };
```

```ts starter
function redeem(voucher: Voucher | undefined, cartCents: number, now: Date): Result {
  if (!voucher) throw new Error('bad voucher');
  if (new Date() > voucher.expiresAt) throw new Error('expired');
  return { ok: true, discountCents: voucher.offCents };
}
```

```ts tests
const at = new Date('2030-01-01T00:00:00Z');
const v: Voucher = { offCents: 500, minimumCents: 300, expiresAt: at, used: false };
const kind = (r: Result) => (r.ok ? 'ok' : r.error.kind);
test('every refusal is returned, not thrown', () => {
  assert.equal(kind(redeem(undefined, 1000, at)), 'not-found');
  assert.equal(kind(redeem({ ...v, used: true }, 1000, at)), 'used');
  assert.equal(kind(redeem(v, 100, at)), 'too-small');
});
test('the time comes from the argument, to the millisecond', () => {
  assert.equal(kind(redeem(v, 1000, at)), 'ok', 'still good at the very moment it expires');
  assert.equal(kind(redeem(v, 1000, new Date(at.getTime() + 1))), 'expired');
  assert.equal(kind(redeem(v, 1000, new Date('2000-01-01'))), 'ok');
});
test('a cart below the minimum says how much is missing', () => {
  assert.deepEqual(redeem(v, 120, at), { ok: false, error: { kind: 'too-small', missingCents: 180 } });
});
test('the discount never exceeds the cart', () => {
  assert.deepEqual(redeem(v, 400, at), { ok: true, discountCents: 400 });
});
```

```ts solution
function redeem(voucher: Voucher | undefined, cartCents: number, now: Date): Result {
  if (!voucher) return { ok: false, error: { kind: 'not-found' } };
  if (voucher.used) return { ok: false, error: { kind: 'used' } };
  if (now.getTime() > voucher.expiresAt.getTime()) return { ok: false, error: { kind: 'expired' } };
  if (cartCents < voucher.minimumCents) {
    return { ok: false, error: { kind: 'too-small', missingCents: voucher.minimumCents - cartCents } };
  }
  return { ok: true, discountCents: Math.min(voucher.offCents, cartCents) };
}
```

```ts wrong | Still reads the real clock inside the decision
function redeem(voucher: Voucher | undefined, cartCents: number, now: Date): Result {
  if (!voucher) return { ok: false, error: { kind: 'not-found' } };
  if (voucher.used) return { ok: false, error: { kind: 'used' } };
  if (new Date() > voucher.expiresAt) return { ok: false, error: { kind: 'expired' } };
  if (cartCents < voucher.minimumCents) return { ok: false, error: { kind: 'too-small', missingCents: voucher.minimumCents - cartCents } };
  return { ok: true, discountCents: Math.min(voucher.offCents, cartCents) };
}
```

hint: A pure function has no `new Date()` inside it: `now` is all it knows about time.
hint: Compare `now.getTime()` with `voucher.expiresAt.getTime()` using `>`.
why: Five outcomes and the boundary between two of them are now tested with plain values. With the clock inside, "expires this millisecond" could not be tested at all.

## code | safety-net | Repair the safety net
see: return-await

`pay` should queue the charge for later when the gateway is down. In production the queue is never used, and the one time someone "fixed" it, a typo in another function was silently queued as a payment.

Fix `pay`. Queue and return `'later'` only for a `GatewayDown`. Let every other error reach the caller.

```ts setup
class GatewayDown extends Error {}
type Charge = () => Promise<void>;
```

```ts starter
async function pay(charge: Charge, queue: () => void): Promise<'paid' | 'later'> {
  try {
    return charge().then(() => 'paid' as const);
  } catch {
    queue();
    return 'later';
  }
}
```

```ts tests
const run = async (charge: Charge) => {
  let queued = 0;
  const outcome = await pay(charge, () => { queued += 1; });
  return { outcome, queued };
};
test('a good charge is paid and nothing is queued', async () => {
  assert.deepEqual(await run(async () => {}), { outcome: 'paid', queued: 0 });
});
test('a gateway outage is queued for later', async () => {
  assert.deepEqual(await run(async () => { throw new GatewayDown(); }), { outcome: 'later', queued: 1 });
});
test('a bug is not mistaken for an outage', async () => {
  let queued = 0;
  await assert.rejects(() => pay(async () => { throw new TypeError('x is undefined'); }, () => { queued += 1; }));
  assert.equal(queued, 0, 'a TypeError was queued as a payment');
});
```

```ts solution
async function pay(charge: Charge, queue: () => void): Promise<'paid' | 'later'> {
  try {
    await charge();
    return 'paid';
  } catch (error) {
    if (!(error instanceof GatewayDown)) throw error;
    queue();
    return 'later';
  }
}
```

```ts wrong | Awaits, but still catches everything
async function pay(charge: Charge, queue: () => void): Promise<'paid' | 'later'> {
  try {
    await charge();
    return 'paid';
  } catch {
    queue();
    return 'later';
  }
}
```

hint: A `try` block only covers what is awaited inside it.
hint: In the `catch`, rethrow anything that is not an instance of `GatewayDown`.
why: Two mistakes hid each other: a catch that never ran, so nobody noticed it was far too wide.

## code | property | Find the bug with a property
see: property

Three people wrote a bill splitter. Write `findFailure(split, runs, random)`: try random inputs and return the first `{ cents, ways }` where `split(cents, ways)` breaks a promise, or `null` if none does in `runs` tries. The promises: there are exactly `ways` shares, each a whole number, they add up to `cents`, and no two differ by more than 1. Use amounts from 0 to 100,000 and 1 to 12 ways.

```ts setup
type Split = (cents: number, ways: number) => number[];
const rounded: Split = (c, n) => Array.from({ length: n }, () => Math.round(c / n));
const lastTakesRest: Split = (c, n) => Array.from({ length: n }, (_, i) => (i < n - 1 ? Math.floor(c / n) : c - Math.floor(c / n) * (n - 1)));
const fair: Split = (c, n) => Array.from({ length: n }, (_, i) => Math.floor(c / n) + (i < c % n ? 1 : 0));
const oneShort: Split = (c, n) => fair(c, Math.max(1, n - 1));
```

```ts starter
function findFailure(split: Split, runs: number, random: () => number): { cents: number; ways: number } | null {
  return null;
}
```

```ts tests
test('rounding every share is caught', () => {
  const found = findFailure(rounded, 1000, seeded(1));
  assert.ok(found, 'no failing input was found');
  assert.ok(rounded(found!.cents, found!.ways).reduce((a, b) => a + b, 0) !== found!.cents, 'that input does not fail');
});
test('giving the whole remainder to the last share is caught', () => {
  assert.ok(findFailure(lastTakesRest, 1000, seeded(2)), 'the shares add up, but are they close together?');
});
test('a missing share is caught', () => {
  assert.ok(findFailure(oneShort, 1000, seeded(3)), 'count the shares as well');
});
test('a correct splitter passes', () => {
  assert.equal(findFailure(fair, 2000, seeded(4)), null);
});
test('it stops after the given number of runs', () => {
  let calls = 0;
  findFailure((c, n) => { calls += 1; return fair(c, n); }, 50, seeded(5));
  assert.equal(calls, 50);
});
test('a share that is not a whole number of cents is caught', () => {
  const halves: Split = (c, n) => (n === 2 ? [c / 2, c / 2] : fair(c, n));
  assert.ok(findFailure(halves, 1000, seeded(6)), 'half a cent is not a share');
});
```

```ts solution
function findFailure(split: Split, runs: number, random: () => number): { cents: number; ways: number } | null {
  for (let run = 0; run < runs; run += 1) {
    const cents = Math.floor(random() * 100001);
    const ways = 1 + Math.floor(random() * 12);
    const shares = split(cents, ways);
    const bad =
      shares.length !== ways ||
      !shares.every((s) => Number.isInteger(s)) ||
      shares.reduce((a, b) => a + b, 0) !== cents ||
      Math.max(...shares) - Math.min(...shares) > 1;
    if (bad) return { cents, ways };
  }
  return null;
}
```

```ts wrong | Checks only that the shares add up
function findFailure(split: Split, runs: number, random: () => number): { cents: number; ways: number } | null {
  for (let run = 0; run < runs; run += 1) {
    const cents = Math.floor(random() * 100001);
    const ways = 1 + Math.floor(random() * 12);
    if (split(cents, ways).reduce((a, b) => a + b, 0) !== cents) return { cents, ways };
  }
  return null;
}
```

```ts wrong | Never checks that each share is a whole number
function findFailure(split: Split, runs: number, random: () => number): { cents: number; ways: number } | null {
  for (let run = 0; run < runs; run += 1) {
    const cents = Math.floor(random() * 100001);
    const ways = 1 + Math.floor(random() * 12);
    const shares = split(cents, ways);
    const sum = shares.reduce((a, b) => a + b, 0);
    if (shares.length !== ways || sum !== cents || Math.max(...shares) - Math.min(...shares) > 1) return { cents, ways };
  }
  return null;
}
```

hint: Draw a new amount and a new number of ways on every run.
hint: `Math.max(...shares) - Math.min(...shares)` is the spread.
why: An example test checks the inputs you thought of. A property says what must always hold, and each promise you leave out is a bug the search will walk straight past.

## sort | doubles | Pick the double
see: doubles

Each stand-in below comes from a test of the print shop. Say which of the five kinds of double it is.


item: A gateway that always answers "declined", to reach that path || Stub || It returns a canned answer to steer the code.
item: A mailer that writes down each message so the test can read them afterwards || Spy || It records calls for the test to check.
item: An in-memory bank with balances that go down when charged || Fake || It really works, by a shortcut.
item: A logger that does nothing, passed only because the constructor wants one || Dummy || It fills a parameter and is never exercised.
item: A clock that is told to say 9 o'clock || Stub || A fixed answer, used as input.
item: A repository backed by a map that refuses stale saves || Fake || It has the behavior of the real one.

why: A stub feeds the code, a spy watches it, a fake behaves. Reach for a fake when there is behavior to get right.
