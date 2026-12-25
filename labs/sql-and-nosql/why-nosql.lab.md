---
title: Pay for one-read pages, and see the bill
minutes: 40
goal: Match needs to database families, lay out a shop so that a page needs one machine, read from copies without selling a saree twice, and read documents that no schema ever checked.
---
Every family in this chapter gives something and takes something. These tasks let you hold both sides: first the choice, then the layout that makes a page cheap, then the two things you now have to do yourself, which are knowing how old an answer is and checking the shape of what you read.

## sort | families | Which family was built for this
see: families

None of these is from the chapter. Ask one thing of each: what is the question this data will be asked most of the time?

item: A login code sent by SMS, found by phone number, worthless after five minutes || Key-value || One key in, one small value out, with an expiry.
item: The number of requests a customer has sent in the current minute || Key-value || A counter that is read and raised by its key, and nothing else.
item: Rental listings, where a flat has floors and a boat has an engine, each shown on its own page || Document || The fields differ from one listing to the next, and the page needs one whole listing.
item: Forms built by users, each with its own questions, opened one at a time || Document || One nested thing, read whole, with a shape that nobody can fix in advance.
item: Readings from 50,000 sensors, one per second, read as "sensor 812, last Tuesday" || Wide-column || A huge stream of writes, read as a range in time order under one key.
item: Every scan of every parcel, billions of rows, read as the history of one parcel || Wide-column || Grouped by parcel and sorted by time, the history is one cheap range.
item: Accounts connected to a stolen card through shared phones and addresses, any number of steps away || Graph || The question is a walk of unknown length along connections.
item: How a job applicant is connected to people who already work here || Graph || It asks for a path between two people, which is what a graph store makes cheap.

why: Two of these also fit comfortably in one PostgreSQL server, and at Jhuri's size all of them do. The family tells you which question will stay cheap when the data is a thousand times larger.

## code | one-machine | One page, one machine
see: scale

Jhuri's rows are now split over 8 machines. Each table is split by one column, and equal values land on the same machine. Before you change anything, one order page asks up to 8 machines, because the lines are stored by product.

A signed-in customer opens an order, so the application knows the `customer_id` and the `order_id`. Return a layout in which

1. every order page reads **one** machine, and
2. the list of a customer's orders also reads **one** machine.

`copyNames` stores the customer's name and the product names inside the order and its lines, as they were on that day. Every table may carry a copy of any of the four columns to split by.

```ts setup
type Column = 'order_id' | 'customer_id' | 'product_id' | 'ship_city';
type Layout = { orders: Column; order_items: Column; payments: Column; copyNames: boolean };
const MACHINES = 8;
const machineOf = (value: number | string) => { let h = 2166136261; for (const c of String(value)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; return (h >>> 0) % MACHINES; };
const everyMachine = Array.from({ length: MACHINES }, (_, i) => i);
type Order = { id: number; customer: number; products: number[] };
const shop: Order[] = ('1001:1:9,10 1002:2:2 1003:4:5,6 1004:1:11 1005:3:7 1006:5:3 1007:6:15,9 1008:2:4,1 1009:5:3,4 1010:7:8 1011:1:9,10,11 1012:8:12,11 1013:9:14 1014:4:9 1015:3:5 '
  + '1016:2:7,8 1017:5:2,14,4 1018:7:5 1019:1:1 1020:9:9,10 1021:6:12 1022:10:2 1023:4:6,10 1024:3:3 1025:8:7,11 1026:5:5,6 1027:7:14,2 1028:2:12 1029:9:9 1030:1:4,2')
  .split(' ').map((s) => { const [id, customer, products] = s.split(':'); return { id: Number(id), customer: Number(customer), products: products.split(',').map(Number) }; });

// Which machines hold the rows, when the application knows only the given columns?
function ask(splitBy: Column, known: Partial<Record<Column, number>>): number[] {
  const value = known[splitBy];
  return value === undefined ? everyMachine : [machineOf(value)]; // unknown: every machine has to be asked
}
function orderPage(layout: Layout, o: Order): Set<number> {
  const known = { order_id: o.id, customer_id: o.customer };
  const machines = [...ask(layout.orders, known), ...ask(layout.order_items, known), ...ask(layout.payments, known)];
  if (!layout.copyNames) machines.push(machineOf(o.customer), ...o.products.map(machineOf)); // names from customers and products
  return new Set(machines);
}
const customerOrders = (layout: Layout, customer: number) => new Set(ask(layout.orders, { customer_id: customer }));
const ordersForCity = (layout: Layout) => new Set(ask(layout.orders, {}));
const rowsToRename = (layout: Layout, customer: number) => 1 + (layout.copyNames ? shop.filter((o) => o.customer === customer).length : 0);
```

```ts starter
function layout(): Layout {
  return { orders: 'order_id', order_items: 'product_id', payments: 'order_id', copyNames: false };
}
```

```ts tests
const worst = (sets: Set<number>[]) => Math.max(...sets.map((s) => s.size));
test('order 1017 reads one machine', () => {
  const asked = orderPage(layout(), shop.find((o) => o.id === 1017)!);
  assert.equal(asked.size, 1, 'machines asked for order 1017');
});
test('every order page reads one machine', () => {
  assert.equal(worst(shop.map((o) => orderPage(layout(), o))), 1, 'machines asked for the worst page');
});
test('a customer\'s order list reads one machine', () => {
  assert.equal(worst([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((c) => customerOrders(layout(), c))), 1, 'machines asked for one customer\'s list');
});
test('the bill, printed below the results', () => {
  const l = layout();
  console.log(`"All orders for Dhaka" asks ${ordersForCity(l).size} machines.`);
  console.log(`When Ayesha changes her name, ${rowsToRename(l, 1)} rows hold it.`);
  assert.ok(l.orders !== 'product_id', 'an order has several products, so it cannot be stored by product');
});
```

```ts solution
function layout(): Layout {
  return { orders: 'customer_id', order_items: 'customer_id', payments: 'customer_id', copyNames: true };
}
```

```ts wrong | Keeps each order together, but spreads one customer's orders over all machines
function layout(): Layout {
  return { orders: 'order_id', order_items: 'order_id', payments: 'order_id', copyNames: true };
}
```

```ts wrong | Puts the rows in one place and still fetches the names from other machines
function layout(): Layout {
  return { orders: 'customer_id', order_items: 'customer_id', payments: 'customer_id', copyNames: false };
}
```

```ts wrong | Splits by city, which looks natural and is not known when the page is opened
function layout(): Layout {
  return { orders: 'ship_city', order_items: 'ship_city', payments: 'ship_city', copyNames: true };
}
```

hint: Rows end up on the same machine only when they are split by the same column **and** have the same value in it.
hint: The two pages have one known column in common. Which one?
hint: Product names live on the machine of each product. The only way not to ask those machines is to have a copy.
why: This is what a document or key-value store does by design, and you have just seen the bill: "all orders for Dhaka" asks every machine, and a new name sits in several rows. Checkout pays too, because the stock of each product still lives with the product, on another machine.

## code | stale-reads | Which copy may answer
see: give-up

One primary takes all writes. A replica gets each change one second later. Write the class `Reader`:

- `write(user, key, value)` writes to the primary.
- `read(user, key, purpose)` with purpose `'decide'` must never return an old value. This is for the last saree, or a payment status.
- With purpose `'show'`, the read goes to the replica, to keep the primary free. One exception: a user who changed **this** key less than `maxLag` milliseconds ago must see the new value.

```ts setup
type Clock = { now(): number };
class Cluster {
  primaryReads = 0; replicaReads = 0;
  private changes: { at: number; key: string; value: number }[] = [];
  constructor(private clock: Clock, readonly lag: number) {}
  write(key: string, value: number) { this.changes.push({ at: this.clock.now(), key, value }); }
  readPrimary(key: string) { this.primaryReads += 1; return this.latest(key, this.clock.now()); }
  readReplica(key: string) { this.replicaReads += 1; return this.latest(key, this.clock.now() - this.lag); }
  private latest(key: string, until: number) { return this.changes.findLast((c) => c.key === key && c.at <= until)?.value; }
}
```

```ts starter
class Reader {
  constructor(private cluster: Cluster, private clock: Clock, private maxLag: number) {}

  write(user: string, key: string, value: number) {
    this.cluster.write(key, value);
  }

  read(user: string, key: string, purpose: 'show' | 'decide'): number | undefined {
    return this.cluster.readReplica(key);
  }
}
```

```ts tests
function start() {
  const clock = fakeClock(0); const cluster = new Cluster(clock, 1000); const reader = new Reader(cluster, clock, 1000);
  reader.write('jhuri', 'stock:8', 1); reader.write('jhuri', 'likes:3', 40); clock.tick(60_000);
  return { clock, cluster, reader };
}
test('Tanvir cannot buy the saree that Ayesha has just bought', () => {
  const { clock, reader } = start();
  reader.write('ayesha', 'stock:8', 0); clock.tick(300);
  assert.equal(reader.read('tanvir', 'stock:8', 'decide'), 0, 'stock at checkout, 0.3 s after the sale');
});
test('pages that only show a number leave the primary alone', () => {
  const { clock, cluster, reader } = start();
  reader.write('ayesha', 'likes:3', 41); clock.tick(300);
  for (let i = 0; i < 100; i += 1) reader.read(`visitor ${i}`, 'likes:3', 'show');
  assert.deepEqual([cluster.primaryReads, cluster.replicaReads], [0, 100], 'reads on the primary and on the replica');
});
test('Ayesha sees her own like at once', () => {
  const { clock, reader } = start();
  reader.write('ayesha', 'likes:3', 41); clock.tick(300);
  assert.equal(reader.read('ayesha', 'likes:3', 'show'), 41, 'the page after her click');
});
test('her other pages, and later visits, go to the replica again', () => {
  const { clock, cluster, reader } = start();
  reader.write('ayesha', 'likes:3', 41); clock.tick(300);
  reader.read('ayesha', 'stock:8', 'show');
  assert.equal(cluster.primaryReads, 0, 'she did not change stock:8');
  clock.tick(5000);
  assert.equal(reader.read('ayesha', 'likes:3', 'show'), 41);
  assert.equal(cluster.primaryReads, 0, 'by now the replica has caught up');
});
test('two changes in a row are both remembered, and so is a second change to the same key', () => {
  const { clock, reader } = start();
  reader.write('ayesha', 'likes:3', 41); clock.tick(100); reader.write('ayesha', 'likes:5', 7); clock.tick(200);
  assert.deepEqual([reader.read('ayesha', 'likes:3', 'show'), reader.read('ayesha', 'likes:5', 'show')], [41, 7], 'the second click must not make her first one look undone');
  clock.tick(5000); reader.write('ayesha', 'likes:3', 40); clock.tick(300);
  assert.equal(reader.read('ayesha', 'likes:3', 'show'), 40, 'she took her like back');
});
test('exactly maxLag after the write, the replica may answer', () => {
  const { clock, cluster, reader } = start();
  reader.write('ayesha', 'likes:3', 41); clock.tick(1000);
  assert.equal(reader.read('ayesha', 'likes:3', 'show'), 41);
  assert.equal(cluster.primaryReads, 0, '"less than maxLag ago" ends here');
});
```

```ts solution
class Reader {
  private changedAt = new Map<string, number>();
  constructor(private cluster: Cluster, private clock: Clock, private maxLag: number) {}

  write(user: string, key: string, value: number) {
    this.cluster.write(key, value);
    this.changedAt.set(`${user} ${key}`, this.clock.now());
  }

  read(user: string, key: string, purpose: 'show' | 'decide'): number | undefined {
    const changed = this.changedAt.get(`${user} ${key}`);
    const mine = changed !== undefined && this.clock.now() - changed < this.maxLag;
    return purpose === 'decide' || mine ? this.cluster.readPrimary(key) : this.cluster.readReplica(key);
  }
}
```

```ts wrong | Reads everything from the primary, which is always right and leaves the replica idle
class Reader {
  constructor(private cluster: Cluster, private clock: Clock, private maxLag: number) {}
  write(user: string, key: string, value: number) { this.cluster.write(key, value); }
  read(user: string, key: string, purpose: 'show' | 'decide') { return this.cluster.readPrimary(key); }
}
```

```ts wrong | Remembers which key changed but not who changed it, so one popular key sends everybody to the primary
class Reader {
  private changedAt = new Map<string, number>();
  constructor(private cluster: Cluster, private clock: Clock, private maxLag: number) {}
  write(user: string, key: string, value: number) { this.cluster.write(key, value); this.changedAt.set(key, this.clock.now()); }
  read(user: string, key: string, purpose: 'show' | 'decide') {
    const fresh = this.clock.now() - (this.changedAt.get(key) ?? -Infinity) < this.maxLag;
    return purpose === 'decide' || fresh ? this.cluster.readPrimary(key) : this.cluster.readReplica(key);
  }
}
```

```ts wrong | Keeps one last change per user, so a second click makes the first one look undone
class Reader {
  private last = new Map<string, { key: string; at: number }>();
  constructor(private cluster: Cluster, private clock: Clock, private maxLag: number) {}
  write(user: string, key: string, value: number) {
    this.cluster.write(key, value);
    this.last.set(user, { key, at: this.clock.now() });
  }
  read(user: string, key: string, purpose: 'show' | 'decide'): number | undefined {
    const last = this.last.get(user);
    const mine = last !== undefined && last.key === key && this.clock.now() - last.at < this.maxLag;
    return purpose === 'decide' || mine ? this.cluster.readPrimary(key) : this.cluster.readReplica(key);
  }
}
```

```ts wrong | Never forgets a write, so an active user reads from the primary for ever
class Reader {
  private mine = new Set<string>();
  constructor(private cluster: Cluster, private clock: Clock, private maxLag: number) {}
  write(user: string, key: string, value: number) { this.cluster.write(key, value); this.mine.add(`${user} ${key}`); }
  read(user: string, key: string, purpose: 'show' | 'decide') {
    return purpose === 'decide' || this.mine.has(`${user} ${key}`) ? this.cluster.readPrimary(key) : this.cluster.readReplica(key);
  }
}
```

hint: Remember the time of each write, under the user **and** the key.
hint: Two reasons lead to the primary: the purpose is `'decide'`, or this user wrote this key less than `maxLag` ago. Everything else goes to the replica.
why: Nothing here is special to NoSQL. A PostgreSQL primary with a read replica needs the same three rules, and "I saved my profile and the old one came back" is the complaint you get when the third one is missing.

## code | shapes | Read documents that nobody checked
see: schema-on-read

The catalog has been written by three versions of the application, and the document store accepted all of it:

- version 1 stored the price as text, digits only: `"price": "1250"`,
- version 2 stores a number: `"price": 1250`,
- version 3 stores an amount with its currency: `"price": { "amount": 1250, "currency": "BDT" }`.

Write `readCatalog(docs)`. It returns `{ products, rejected }`. Each product is `{ id, name, price, stock }` with the price as a whole number above 0. `stock` is `null` when the document has none. A document without a price you can trust goes into `rejected` by its `_id`, and the others are still returned. All prices are in BDT, so another currency is not one you can trust.

```ts setup
type Doc = Record<string, any>;
type Product = { id: number; name: string; price: number; stock: number | null };
```

```ts starter
function readCatalog(docs: Doc[]): { products: Product[]; rejected: number[] } {
  const products = docs.map((doc) => ({ id: doc._id, name: doc.name, price: doc.price, stock: doc.stock }));
  return { products, rejected: [] };
}
```

```ts tests
const prices = (docs: Doc[]) => readCatalog(docs).products.map((p) => p.price);
test('all three versions give the same price', () => {
  assert.deepEqual(prices([
    { _id: 6, name: 'Steel frying pan 26 cm', price: '1250', stock: 0 },
    { _id: 6, name: 'Steel frying pan 26 cm', price: 1250, stock: 0 },
    { _id: 6, name: 'Steel frying pan 26 cm', price: { amount: 1250, currency: 'BDT' }, stock: 0 },
  ]), [1250, 1250, 1250]);
});
test('sold out and unknown are different things', () => {
  const { products } = readCatalog([{ _id: 6, name: 'Pan', price: 1250, stock: 0 }, { _id: 13, name: 'Desk lamp', price: 1100 }]);
  assert.deepEqual(products.map((p) => p.stock), [0, null], 'stock 0 stays 0, and a missing stock is null');
});
test('a misspelled field is a missing price', () => {
  assert.deepEqual(readCatalog([{ _id: 4, name: 'USB-C charger 30 W', pirce: 950 }]), { products: [], rejected: [4] });
});
test('text that only starts with a number is not a price', () => {
  const bad = ['', '12 for 3', 'free', '-5', '0'].map((price, i) => ({ _id: i, name: 'x', price }));
  assert.deepEqual(readCatalog(bad), { products: [], rejected: [0, 1, 2, 3, 4] });
});
test('another currency, zero, a fraction and null are refused', () => {
  const bad = [{ amount: 30, currency: 'USD' }, 0, 12.5, null].map((price, i) => ({ _id: i, name: 'x', price }));
  assert.deepEqual(readCatalog(bad), { products: [], rejected: [0, 1, 2, 3] });
});
test('an amount in BDT goes through the same checks', () => {
  const bad = [{ amount: 0, currency: 'BDT' }, { amount: 12.5, currency: 'BDT' }, { currency: 'BDT' }].map((price, i) => ({ _id: i, name: 'x', price }));
  assert.deepEqual(readCatalog(bad), { products: [], rejected: [0, 1, 2] });
});
test('one broken document does not take the catalog down', () => {
  const { products, rejected } = readCatalog([{ _id: 1, name: 'Router', price: 3200, stock: 14 }, { _id: 2, name: 'Earbuds' }, { _id: 3, name: 'Smartphone', price: '21500', stock: 6 }]);
  assert.deepEqual([products.map((p) => p.id), rejected], [[1, 3], [2]]);
});
test('only digits count as a price in text', () => {
  const odd = ['1e3', '0x10', ' 7 ', '+5'].map((price, i) => ({ _id: i, name: 'x', price }));
  assert.deepEqual(readCatalog(odd), { products: [], rejected: [0, 1, 2, 3] });
});
```

```ts solution
function priceOf(raw: any): number | null {
  if (typeof raw === 'object' && raw !== null) return raw.currency === 'BDT' ? priceOf(raw.amount) : null;
  const price = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  return Number.isInteger(price) && price > 0 ? price : null;
}

function readCatalog(docs: Doc[]): { products: Product[]; rejected: number[] } {
  const products: Product[] = [];
  const rejected: number[] = [];
  for (const doc of docs) {
    const price = priceOf(doc.price);
    if (price === null) rejected.push(doc._id);
    else products.push({ id: doc._id, name: doc.name, price, stock: doc.stock ?? null });
  }
  return { products, rejected };
}
```

```ts wrong | Trusts whatever stands in amount as soon as the currency is right
function readCatalog(docs: Doc[]): { products: Product[]; rejected: number[] } {
  const products: Product[] = [];
  const rejected: number[] = [];
  for (const doc of docs) {
    const p = doc.price;
    let price = NaN;
    if (typeof p === 'number' && Number.isInteger(p) && p > 0) price = p;
    if (typeof p === 'string' && /^\d+$/.test(p) && Number(p) > 0) price = Number(p);
    if (p !== null && typeof p === 'object' && p.currency === 'BDT') price = p.amount;
    if (Number.isNaN(price)) rejected.push(doc._id);
    else products.push({ id: doc._id, name: doc.name, price, stock: doc.stock ?? null });
  }
  return { products, rejected };
}
```

```ts wrong | Uses parseInt, which reads "12 for 3" as 12
function readCatalog(docs: Doc[]): { products: Product[]; rejected: number[] } {
  const products: Product[] = []; const rejected: number[] = [];
  for (const doc of docs) {
    const raw = doc.price?.amount !== undefined ? (doc.price.currency === 'BDT' ? doc.price.amount : 0) : doc.price;
    const price = parseInt(raw, 10);
    if (price > 0) products.push({ id: doc._id, name: doc.name, price, stock: doc.stock ?? null }); else rejected.push(doc._id);
  }
  return { products, rejected };
}
```

```ts wrong | Writes stock || null, so a sold-out product becomes "unknown"
function readCatalog(docs: Doc[]): { products: Product[]; rejected: number[] } {
  const products: Product[] = []; const rejected: number[] = [];
  for (const doc of docs) {
    const raw = doc.price && typeof doc.price === 'object' ? (doc.price.currency === 'BDT' ? doc.price.amount : null) : doc.price;
    const price = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
    if (Number.isInteger(price) && price > 0) products.push({ id: doc._id, name: doc.name, price, stock: doc.stock || null }); else rejected.push(doc._id);
  }
  return { products, rejected };
}
```

hint: Turn the three shapes into one number first, in a small function of its own. Version 3 is version 2 inside a wrapper.
hint: `Number('')` is 0 and `parseInt('12 for 3', 10)` is 12. Test the text with `/^\d+$/` before you convert it.
hint: `doc.stock ?? null` keeps 0. `doc.stock || null` does not.
why: In PostgreSQL this function is one line of the table: `price integer NOT NULL CHECK (price > 0)`. Without it, the same checks belong in every program that reads the catalog, in every language, and the one that forgets them shows a phone for `NaN` taka.
