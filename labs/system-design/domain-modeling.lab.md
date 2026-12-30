---
title: Guard the print order
minutes: 35
goal: Split money without losing a cent, close the holes in an order aggregate, and keep two simultaneous changes from erasing each other.
---
The photo app's print shop is adding three things: a discount on a whole order, a way to remove prints, and a second device that can edit the same basket. Each one is a new chance to break a rule the model is supposed to protect.

## code | allocate | Share a discount over the lines
see: values

A discount of some cents has to be shared over the lines of an order in proportion to what each line costs, so that a partial refund later is fair. `split` from the chapter only makes equal shares.

Write `allocate(total, weights)`. `total` is a whole number of cents, `weights` are whole numbers, none negative and not all zero. Return one whole number of cents per weight. First give each line its exact proportion rounded down. Then hand out the cents that are left, one each, starting with the first line. A line with weight 0 gets nothing.

```ts starter
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => Math.round((total * w) / sum));
}
```

```ts tests
test('proportional shares of 100 cents over lines worth 1, 1 and 1', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
});
test('four leftover cents go to the first four lines, one each', () => {
  assert.deepEqual(allocate(100, [1, 1, 1, 1, 1, 1]), [17, 17, 17, 17, 16, 16]);
});
test('a line three times as expensive gets three times the discount', () => {
  assert.deepEqual(allocate(400, [300, 100]), [300, 100]);
});
test('a line with weight 0 gets nothing, even when cents are left over', () => {
  assert.deepEqual(allocate(5, [0, 1, 1]), [0, 3, 2]);
});
test('the shares always add up to the total', () => {
  const random = seeded(3);
  for (let n = 0; n < 500; n += 1) {
    const total = Math.floor(random() * 10000);
    const weights = Array.from({ length: 1 + Math.floor(random() * 6) }, () => 1 + Math.floor(random() * 900));
    const shares = allocate(total, weights);
    assert.equal(shares.reduce((a, b) => a + b, 0), total, `${total} over ${weights.join(', ')}`);
    assert.ok(shares.every((s) => Number.isInteger(s)), 'every share must be a whole number of cents');
  }
});
```

```ts solution
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => Math.floor((total * w) / sum));
  let left = total - shares.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i += 1) {
    if (weights[i] === 0) continue;
    shares[i] += 1;
    left -= 1;
  }
  return shares;
}
```

```ts wrong | Rounds each share on its own, so cents appear or vanish
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => Math.round((total * w) / sum));
}
```

```ts wrong | Rounds down and drops the leftover cents
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => Math.floor((total * w) / sum));
}
```

```ts wrong | Gives every leftover cent to the first line
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => Math.floor((total * w) / sum));
  shares[weights.findIndex((w) => w > 0)] += total - shares.reduce((a, b) => a + b, 0);
  return shares;
}
```

hint: Round every share down first. The difference between the total and the sum of those is what is left to hand out.
hint: Fewer cents are left than there are lines with a weight above 0, so one pass is enough.
why: Each share rounded on its own can add up to a cent more or less than the discount, and the books stop balancing. Rounding down and then handing out the remainder cannot.

## code | aggregate | Close the holes in the aggregate
see: aggregates

A colleague added `remove` to the order. Since then, support has seen orders with a wrong total, empty orders sent to the printer, and placed orders that changed afterwards. Fix the class. Every rule stays inside it.

The rules: quantities are whole numbers of at least 1, only a draft order can change, an empty order cannot be placed, and `total` always matches the lines. Removing a photo that is not in the order throws.

```ts starter
type Line = { photo: string; quantity: number; unitCents: number };

class Order {
  private lines: Line[] = [];
  private sum = 0;
  status: 'draft' | 'placed' = 'draft';

  get items(): Line[] { return this.lines; }
  get total(): number { return this.sum; }

  add(photo: string, quantity: number, unitCents: number): void {
    if (this.status !== 'draft') throw new Error('order is not open');
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error('bad quantity');
    this.lines.push({ photo, quantity, unitCents });
    this.sum += quantity * unitCents;
  }

  remove(photo: string): void {
    this.lines = this.lines.filter((line) => line.photo !== photo);
  }

  place(): void {
    this.status = 'placed';
  }
}
```

```ts tests
const draft = () => { const o = new Order(); o.add('a', 2, 50); o.add('b', 1, 200); return o; };
test('the total follows the lines after a removal', () => {
  const o = draft();
  o.remove('b');
  assert.equal(o.total, 100);
});
test('an empty order cannot be placed', () => {
  const o = draft();
  o.remove('a');
  o.remove('b');
  assert.throws(() => o.place());
  assert.throws(() => new Order().place());
});
test('a placed order cannot lose lines, gain lines or be placed again', () => {
  const o = draft();
  o.place();
  assert.throws(() => o.remove('a'));
  assert.throws(() => o.add('c', 1, 10));
  assert.throws(() => o.place());
  assert.equal(o.total, 300);
});
test('removing a photo that is not there is an error', () => {
  assert.throws(() => draft().remove('zzz'));
});
test('code outside cannot change the order through items', () => {
  const o = draft();
  const items = o.items as { quantity: number }[];
  try { items.push({ quantity: -2 }); } catch { /* a frozen copy is fine too */ }
  try { items[0].quantity = -5; } catch { /* a frozen line is fine too */ }
  assert.equal(o.items.length, 2, 'a line was pushed in from outside');
  assert.equal(o.items[0].quantity, 2, 'a quantity was changed from outside');
  assert.equal(o.total, 300);
});
test('code outside cannot set the status', () => {
  const o = draft();
  o.place();
  try { (o as { status: string }).status = 'draft'; } catch { /* no setter is what we want */ }
  assert.equal(o.status, 'placed', 'status was overwritten from outside');
});
test('a quantity is a whole number of at least 1', () => {
  for (const bad of [0, -1, 1.5]) assert.throws(() => new Order().add('a', bad, 50), undefined, `a quantity of ${bad} was accepted`);
});
```

```ts solution
type Line = { photo: string; quantity: number; unitCents: number };

class Order {
  private lines: Line[] = [];
  private state: 'draft' | 'placed' = 'draft';

  get status() { return this.state; }
  get items(): Line[] { return this.lines.map((line) => ({ ...line })); }
  get total(): number { return this.lines.reduce((sum, l) => sum + l.quantity * l.unitCents, 0); }

  add(photo: string, quantity: number, unitCents: number): void {
    this.mustBeDraft();
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error('bad quantity');
    this.lines.push({ photo, quantity, unitCents });
  }

  remove(photo: string): void {
    this.mustBeDraft();
    if (!this.lines.some((l) => l.photo === photo)) throw new Error('no such line');
    this.lines = this.lines.filter((l) => l.photo !== photo);
  }

  place(): void {
    this.mustBeDraft();
    if (this.lines.length === 0) throw new Error('an empty order cannot be placed');
    this.state = 'placed';
  }

  private mustBeDraft(): void {
    if (this.state !== 'draft') throw new Error('order is not open');
  }
}
```

```ts wrong | Copies the array but hands out the real line objects
type Line = { photo: string; quantity: number; unitCents: number };
class Order {
  private lines: Line[] = [];
  private state: 'draft' | 'placed' = 'draft';
  get status() { return this.state; }
  get items(): Line[] { return [...this.lines]; }
  get total(): number { return this.lines.reduce((s, l) => s + l.quantity * l.unitCents, 0); }
  add(photo: string, quantity: number, unitCents: number): void {
    this.mustBeDraft();
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error('bad quantity');
    this.lines.push({ photo, quantity, unitCents });
  }
  remove(photo: string): void {
    this.mustBeDraft();
    if (!this.lines.some((l) => l.photo === photo)) throw new Error('no such line');
    this.lines = this.lines.filter((l) => l.photo !== photo);
  }
  place(): void {
    this.mustBeDraft();
    if (this.lines.length === 0) throw new Error('empty');
    this.state = 'placed';
  }
  private mustBeDraft(): void { if (this.state !== 'draft') throw new Error('closed'); }
}
```

hint: A total that is computed when asked for cannot be forgotten by the next method someone adds.
hint: `[...this.lines]` copies the list, not the objects in it.
hint: Make the status private and expose it with a getter only.
why: Every one of these holes was a method or a field that let a caller skip a rule. In the aggregate the check is written once, and a new caller cannot forget it.

## code | conflict | Keep both changes
see: repositories

A phone and a laptop edit the same basket. The store below already keeps a version number with each basket, but `save` ignores it, so the second save erases the first.

Write `save(store, id, lines, expected)`: it writes only if the stored version equals `expected`, bumps the version and returns `true`, and otherwise changes nothing and returns `false`. Then write `addLine(store, id, photo, between)`: load, append the photo, save, and on a refusal start again from a fresh load, at most 3 attempts in all. Call `between()` after each load and before the save: the tests use it to make the other device act. Throw if the third attempt fails. A basket holds at most 3 lines, checked against what was just loaded.

```ts setup
type Row = { version: number; lines: string[] };
type Store = Map<string, Row>;
function load(store: Store, id: string): Row {
  const row = store.get(id);
  if (!row) throw new Error(`no basket ${id}`);
  return { version: row.version, lines: [...row.lines] };
}
```

```ts starter
function save(store: Store, id: string, lines: string[], expected: number): boolean {
  store.set(id, { version: expected + 1, lines });
  return true;
}

function addLine(store: Store, id: string, photo: string, between: () => void = () => {}): void {
  const row = load(store, id);
  between();
  save(store, id, [...row.lines, photo], row.version);
}
```

```ts tests
const fresh = (...lines: string[]): Store => new Map([['o9', { version: 1, lines }]]);
const other = (store: Store, photo: string) => () => {
  const row = load(store, 'o9');
  assert.ok(save(store, 'o9', [...row.lines, photo], row.version));
};
test('a stale save is refused and changes nothing', () => {
  const store = fresh('a');
  assert.ok(save(store, 'o9', ['a', 'b'], 1));
  assert.equal(save(store, 'o9', ['a', 'c'], 1), false);
  assert.deepEqual(load(store, 'o9'), { version: 2, lines: ['a', 'b'] });
});
test('both devices keep their line', () => {
  const store = fresh('a');
  let first = true;
  const act = other(store, 'laptop');
  addLine(store, 'o9', 'phone', () => { if (first) { first = false; act(); } });
  assert.deepEqual(load(store, 'o9').lines, ['a', 'laptop', 'phone']);
});
test('the limit is checked again on the retry', () => {
  const store = fresh('a', 'b');
  let first = true;
  const act = other(store, 'laptop');
  assert.throws(() => addLine(store, 'o9', 'phone', () => { if (first) { first = false; act(); } }));
  assert.deepEqual(load(store, 'o9').lines, ['a', 'b', 'laptop']);
});
test('it gives up after 3 attempts', () => {
  const store = fresh();
  let calls = 0;
  assert.throws(() => addLine(store, 'o9', 'phone', () => {
    calls += 1;
    if (calls > 10) throw new Error('still retrying');
    const row = load(store, 'o9');
    save(store, 'o9', row.lines, row.version);
  }));
  assert.equal(calls, 3);
});
```

```ts solution
function save(store: Store, id: string, lines: string[], expected: number): boolean {
  if (store.get(id)?.version !== expected) return false;
  store.set(id, { version: expected + 1, lines: [...lines] });
  return true;
}

function addLine(store: Store, id: string, photo: string, between: () => void = () => {}): void {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const row = load(store, id);
    if (row.lines.length >= 3) throw new Error('the basket is full');
    between();
    if (save(store, id, [...row.lines, photo], row.version)) return;
  }
  throw new Error('too many conflicts');
}
```

```ts wrong | Checks the limit once, on the first copy, and not on the retry
function save(store: Store, id: string, lines: string[], expected: number): boolean {
  if (store.get(id)?.version !== expected) return false;
  store.set(id, { version: expected + 1, lines: [...lines] });
  return true;
}
function addLine(store: Store, id: string, photo: string, between: () => void = () => {}): void {
  if (load(store, id).lines.length >= 3) throw new Error('full');
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const row = load(store, id);
    between();
    if (save(store, id, [...row.lines, photo], row.version)) return;
  }
  throw new Error('too many conflicts');
}
```

```ts wrong | Retries the save with the old copy and a newer version number
function save(store: Store, id: string, lines: string[], expected: number): boolean {
  if (store.get(id)?.version !== expected) return false;
  store.set(id, { version: expected + 1, lines: [...lines] });
  return true;
}
function addLine(store: Store, id: string, photo: string, between: () => void = () => {}): void {
  const row = load(store, id);
  if (row.lines.length >= 3) throw new Error('full');
  between();
  let version = row.version;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (save(store, id, [...row.lines, photo], version)) return;
    version = load(store, id).version;
  }
  throw new Error('too many conflicts');
}
```

hint: In SQL this is `WHERE id = $1 AND version = $2`, followed by a check that one row changed.
hint: The whole of load, check and save goes inside the loop.
why: A retry is safe because it runs the rules again against the new state. Retrying the old copy with a newer version number is the lost update with extra steps.

## number | collisions | What a large aggregate costs
see: size

Someone models a shared album as one aggregate with all its photos. During a party, 2 uploads a second arrive for that one album, independently of each other, and each takes 100 ms from load to save. The chance that no other change lands inside a window is e raised to minus (rate × window).

field: Chance that one attempt collides || 18.1 || 3% || %
field: Collisions in an hour of this || 1306 || 3% || collisions

hint: The rate times the window is 2 × 0.1 = 0.2 other changes per window.
hint: The chance of a collision is 1 − e^−0.2. An hour has 2 × 3,600 uploads.
why: Nearly one upload in five is redone, each time loading the whole album. With one aggregate per photo, two uploads never touch the same version number.

## sort | boundaries | Instantly true, or soon enough
see: size

For each rule in the print shop and its neighbors, decide whether it has to hold at every instant, so its data belongs in one aggregate, or may lag behind.

item: An order holds at most 50 lines || One aggregate || Lines exist only inside their order, so the root can check this on every change.
item: A voucher can be redeemed only once || One aggregate || If it is briefly untrue, money is given away twice.
item: The album page shows how many photos it has || May lag || A count that is a second old harms nobody.
item: The paper stock goes down when an order is placed || May lag || Another aggregate reacts to OrderPlaced shortly afterwards.
item: An order with no lines is never placed || One aggregate || The status and the lines must be read together.
item: The customer receives a confirmation email || May lag || It is a reaction to the event, outside the model.

why: The question is what happens if the rule is briefly untrue. Only the answers that cost money or break a promise justify loading and locking the data together.
