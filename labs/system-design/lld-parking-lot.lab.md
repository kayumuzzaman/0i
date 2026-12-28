---
title: Run the two entry gates
minutes: 40
goal: Fix a gate that sells one spot twice, keep the last large spots for vans, and extend the price of a stay to pass holders and weekends.
---
The garage is open. In the first week two cars were sent to the same space, a van was turned away while cars sat in large spots, and the owner has two new ideas about prices.

## code | gate | Fix the double-sold spot
see: gates

`Gate.enter()` takes the nearest free spot and prints a ticket, which takes a while. Fix it so that two gates entering at once never get the same spot. If printing fails, the error reaches the caller and the spot goes back to the front of the list. With no free spot, return `null` without printing.

```ts starter
class Gate {
  private free: string[];
  private print: (spot: string) => Promise<void>;
  constructor(free: string[], print: (spot: string) => Promise<void>) {
    this.free = free;
    this.print = print;
  }

  async enter(): Promise<string | null> {
    const spot = this.free[0];
    if (!spot) return null;
    await this.print(spot);
    this.free.shift();
    return spot;
  }
}
```

```ts tests
const slow = async () => { await Promise.resolve(); };
test('two gates and one spot: exactly one car gets it', async () => {
  const free = ['F1-M7'];
  const gate = new Gate(free, slow);
  const got = await Promise.all([gate.enter(), gate.enter()]);
  assert.deepEqual(got.filter(Boolean), ['F1-M7']);
});
test('two gates and two spots: two different spots', async () => {
  const gate = new Gate(['F1-M3', 'F1-M4'], slow);
  const got = await Promise.all([gate.enter(), gate.enter()]);
  assert.deepEqual(got.sort(), ['F1-M3', 'F1-M4']);
});
test('a failed print gives the spot back to the front of the list', async () => {
  const free = ['F1-M3', 'F1-M4'];
  const gate = new Gate(free, async () => { throw new Error('out of paper'); });
  await assert.rejects(() => gate.enter());
  assert.deepEqual(free, ['F1-M3', 'F1-M4']);
});
test('a full lot prints nothing', async () => {
  let printed = 0;
  assert.equal(await new Gate([], async () => { printed += 1; }).enter(), null);
  assert.equal(printed, 0);
});
```

```ts solution
class Gate {
  private free: string[];
  private print: (spot: string) => Promise<void>;
  constructor(free: string[], print: (spot: string) => Promise<void>) {
    this.free = free;
    this.print = print;
  }

  async enter(): Promise<string | null> {
    const spot = this.free.shift();
    if (!spot) return null;
    try {
      await this.print(spot);
      return spot;
    } catch (error) {
      this.free.unshift(spot);
      throw error;
    }
  }
}
```

```ts wrong | Claims first, but loses the spot when the printer fails
class Gate {
  private free: string[];
  private print: (spot: string) => Promise<void>;
  constructor(free: string[], print: (spot: string) => Promise<void>) {
    this.free = free;
    this.print = print;
  }
  async enter(): Promise<string | null> {
    const spot = this.free.shift();
    if (!spot) return null;
    await this.print(spot);
    return spot;
  }
}
```

hint: Nothing must be awaited between looking at the spot and removing it.
hint: `shift` looks and removes in one step. `unshift` puts it back.
why: Claiming before waiting closes the gap inside one process. With gate controllers on separate machines, the same idea has to be one statement in the shared database.

## code | reserve | Keep large spots for vans
see: extend

New rule: a car or a motorcycle may overflow into a large spot only while more than `reserve` large spots are free. Vans may take any large spot. Write `chooseSize(kind, free, reserve)`, returning the size to take, or `null`. The order of preference stays that of the chapter's table.

There is no starter code: write it from the rules above. The checks call `chooseSize`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Kind = 'motorcycle' | 'car' | 'van';
type Size = 'small' | 'medium' | 'large';
const acceptable: Record<Kind, Size[]> = {
  motorcycle: ['small', 'medium', 'large'],
  car: ['medium', 'large'],
  van: ['large'],
};
```

```ts starter
// There is no starter code. Write chooseSize(kind: Kind, free: Record<Size, number>, reserve: number): Size | null.
```

```ts tests
test('the preferred size is still taken first', () => {
  assert.equal(chooseSize('car', { small: 1, medium: 1, large: 9 }, 2), 'medium');
  assert.equal(chooseSize('motorcycle', { small: 0, medium: 1, large: 9 }, 2), 'medium');
});
test('cars overflow only while more than the reserve is free', () => {
  assert.equal(chooseSize('car', { small: 0, medium: 0, large: 3 }, 2), 'large');
  assert.equal(chooseSize('car', { small: 0, medium: 0, large: 2 }, 2), null);
  assert.equal(chooseSize('motorcycle', { small: 0, medium: 0, large: 2 }, 2), null);
});
test('a van may take the very last large spot', () => {
  assert.equal(chooseSize('van', { small: 0, medium: 0, large: 1 }, 2), 'large');
  assert.equal(chooseSize('van', { small: 5, medium: 5, large: 0 }, 2), null);
});
test('a reserve of 0 behaves as before', () => {
  assert.equal(chooseSize('car', { small: 0, medium: 0, large: 1 }, 0), 'large');
});
```

```ts solution
function chooseSize(kind: Kind, free: Record<Size, number>, reserve: number): Size | null {
  return (
    acceptable[kind].find((size) =>
      size === 'large' && kind !== 'van' ? free.large > reserve : free[size] > 0,
    ) ?? null
  );
}
```

```ts wrong | Applies the reserve to vans as well
function chooseSize(kind: Kind, free: Record<Size, number>, reserve: number): Size | null {
  return acceptable[kind].find((size) => (size === 'large' ? free.large > reserve : free[size] > 0)) ?? null;
}
```

```ts wrong | Keeps the old rule and lets cars take the last large spots
function chooseSize(kind: Kind, free: Record<Size, number>, reserve: number): Size | null {
  return acceptable[kind].find((size) => free[size] > 0) ?? null;
}
```

hint: The reserve matters in one case only: a large spot asked for by something that is not a van.
why: The change stayed in the allocation rule. Spot, Ticket and pricing did not move, which is what keeping the fitting rule in one place buys.

## code | pricing | Wrap the price for passes and weekends
see: pricing

The chapter's `Pricing` gets a kind and minutes, so it cannot see a plate or a date. The argument is now a `Stay`. Write two wrappers. `withPass(plates, inner)` charges 0 for those plates. `weekendRate(weekend, inner)` uses `weekend` when the stay **started** on a Saturday or Sunday (UTC), and `inner` otherwise.

```ts setup
type Stay = { plate: string; minutes: number; enteredAt: Date };
type Pricing = (stay: Stay) => number;
const perHour = (cents: number): Pricing => (stay) => Math.ceil(stay.minutes / 60) * cents;
```

```ts starter
const withPass = (plates: Set<string>, inner: Pricing): Pricing => inner;
const weekendRate = (weekend: Pricing, inner: Pricing): Pricing => inner;
```

```ts tests
const friday: Stay = { plate: 'CAR-1', minutes: 150, enteredAt: new Date('2026-10-16T23:00:00Z') };
const saturday: Stay = { ...friday, enteredAt: new Date('2026-10-17T10:00:00Z') };
const sunday: Stay = { ...friday, enteredAt: new Date('2026-10-18T23:00:00Z') };
const week = weekendRate(perHour(100), perHour(300));
test('the day of entry picks the rate', () => {
  assert.equal(week(friday), 900, 'entered on Friday, even though the car leaves on Saturday');
  assert.equal(week(saturday), 300);
  assert.equal(week(sunday), 300);
});
test('pass holders pay nothing and others pay as before', () => {
  const p = withPass(new Set(['CAR-9']), week);
  assert.equal(p({ ...friday, plate: 'CAR-9' }), 0);
  assert.equal(p(friday), 900);
});
```

```ts solution
const withPass = (plates: Set<string>, inner: Pricing): Pricing => (stay) =>
  plates.has(stay.plate) ? 0 : inner(stay);
const weekendRate = (weekend: Pricing, inner: Pricing): Pricing => (stay) =>
  [0, 6].includes(stay.enteredAt.getUTCDay()) ? weekend(stay) : inner(stay);
```

```ts wrong | Treats only Saturday as the weekend
const withPass = (plates: Set<string>, inner: Pricing): Pricing => (stay) => (plates.has(stay.plate) ? 0 : inner(stay));
const weekendRate = (weekend: Pricing, inner: Pricing): Pricing => (stay) =>
  stay.enteredAt.getUTCDay() === 6 ? weekend(stay) : inner(stay);
```

hint: A wrapper is a function that returns a function: decide, then either answer or call `inner`.
hint: `getUTCDay` gives 0 for Sunday and 6 for Saturday.
why: Once the strategy receives the whole stay, the next rule needs no new argument. Choosing what to pass a strategy is as much a design decision as having one.

## number | fee | Price a long stay
see: pricing

A van pays 5.00 for each started hour, the first 15 minutes are free, and a day costs at most 40.00. It stays 2 days, 3 hours and 10 minutes.

field: Fee || 100 || 0% || in whole currency

hint: Two full days are capped. Then count the started hours of what is left.
why: 2 capped days are 80.00, and 3 hours 10 minutes start 4 hours, another 20.00, which is under the cap.
