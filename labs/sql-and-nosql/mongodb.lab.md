---
title: Query, change and shape documents
minutes: 40
goal: Write a filter that means one line, a payment that cannot happen twice, a pipeline that adds up the right money, and a review that keeps its product small.
---
The database in these tasks is a small copy of MongoDB written in TypeScript. It knows the operators of the chapter and gives the same answers, so what you write here is what you would pass to `db.orders.find`, `updateOne` and `aggregate`.

## code | same-line | Two conditions, one line
see: elemmatch

The warehouse packs bulk lines by hand and asks for orders where **one line** has a given product in at least a given quantity. This filter also returns order 1020, which has two packs of tea and three bottles of oil. Fix it.

`bulkLines(productId, atLeast)` returns the filter object for `db.orders.find(…)`.

```ts setup
type Doc = Record<string, any>;
const orders: Doc[] = '1001:9x2,10x1 1003:5x1,6x1 1004:11x3 1007:15x1,9x1 1008:4x2,1x1 1011:9x3,10x2,11x1 1012:12x1,11x2 1014:9x4 1020:9x2,10x3 1023:6x1,10x2 1025:7x1,11x4 1029:9x5'
  .split(' ').map((o) => { const [id, lines] = o.split(':'); return { _id: Number(id), items: lines.split(',').map((l) => { const [p, q] = l.split('x').map(Number); return { product_id: p, quantity: q }; }) }; });
// Every value a dotted path can reach. A path goes into each element of an array.
function reach(value: any, path: string[]): any[] {
  if (!path.length) return Array.isArray(value) ? [...value, value] : [value];
  if (Array.isArray(value)) return value.flatMap((v) => (v && typeof v === 'object' ? reach(v, path) : []));
  if (value === null || typeof value !== 'object' || !(path[0] in value)) return [undefined];
  return reach(value[path[0]], path.slice(1));
}
const equal = (a: any, b: any) => (b === null ? a === null || a === undefined : JSON.stringify(a) === JSON.stringify(b));
const compare: Record<string, (a: any, b: any) => boolean> = { $gt: (a, b) => a > b, $gte: (a, b) => a >= b, $lt: (a, b) => a < b, $lte: (a, b) => a <= b };
function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([field, cond]) => {
    if (field === '$or') return cond.some((f: Doc) => matches(doc, f));
    if (field === '$and') return cond.every((f: Doc) => matches(doc, f));
    if (field.startsWith('$')) throw new Error(`unknown top level operator: ${field}`);
    const found = reach(doc, field.split('.'));
    const operators = cond && typeof cond === 'object' && Object.keys(cond).some((k) => k.startsWith('$'));
    if (!operators) return found.some((v) => equal(v, cond));
    return Object.entries<any>(cond).every(([op, want]) => {
      if (op === '$eq') return found.some((v) => equal(v, want));
      if (op === '$ne') return !found.some((v) => equal(v, want));
      if (op === '$in') return found.some((v) => want.some((w: any) => equal(v, w)));
      if (op === '$exists') return found.some((v) => v !== undefined) === want;
      if (op === '$elemMatch') return found.some((v) => Array.isArray(v) && v.some((e) => matches(e, want)));
      if (compare[op]) return found.some((v) => typeof v === typeof want && compare[op](v, want));
      throw new Error(`unknown operator: ${op}`);
    });
  });
}
const find = (docs: Doc[], filter: Doc) => docs.filter((d) => matches(d, filter)).map((d) => d._id);
```

```ts starter
function bulkLines(productId: number, atLeast: number): Doc {
  return { 'items.product_id': productId, 'items.quantity': { $gte: atLeast } };
}
```

```ts tests
test('tea in lines of three or more', () => {
  const ids = find(orders, bulkLines(9, 3));
  assert.ok(!ids.includes(1020), 'order 1020 has tea x 2 and oil x 3: two lines that each pass one condition');
  assert.deepEqual(ids, [1011, 1014, 1029]);
});
test('other products and quantities', () => {
  assert.deepEqual(find(orders, bulkLines(11, 2)), [1004, 1012, 1025]);
  assert.deepEqual(find(orders, bulkLines(10, 3)), [1020]);
  assert.deepEqual(find(orders, bulkLines(1, 2)), [], 'order 1008 has two chargers and one router');
});
test('the smallest quantity counts too', () => {
  assert.deepEqual(find(orders, bulkLines(9, 1)), [1001, 1007, 1011, 1014, 1020, 1029]);
});
```

```ts solution
function bulkLines(productId: number, atLeast: number): Doc {
  return { items: { $elemMatch: { product_id: productId, quantity: { $gte: atLeast } } } };
}
```

```ts wrong | Joins the two conditions with $and, which still lets different lines satisfy them
function bulkLines(productId: number, atLeast: number): Doc {
  return { $and: [{ 'items.product_id': productId }, { 'items.quantity': { $gte: atLeast } }] };
}
```

```ts wrong | Uses $gt, so a line with exactly the quantity asked for is lost
function bulkLines(productId: number, atLeast: number): Doc {
  return { items: { $elemMatch: { product_id: productId, quantity: { $gt: atLeast } } } };
}
```

hint: Each condition on an array is tested on its own, and any element may satisfy it.
hint: `$elemMatch` goes on the array field, `items`. Inside it, the field names have no `items.` in front.
why: The wrong filter returned one extra order out of twelve, with no error. In SQL the question could not go wrong this way, because each line is a row of its own and `WHERE` looks at one row at a time.

## code | pay-once | A payment that cannot happen twice
see: update

A customer double-clicks "Pay", and two identical requests arrive. Write `payOrder(orderId, payment)`. It returns the two arguments for `db.orders.updateOne(filter, update)`, so that one write

- sets the status to `'paid'`,
- adds the payment to the order's `payments`,
- and does **nothing** when the order is not in status `'placed'` any more.

```ts setup
type Doc = Record<string, any>;
const shop = (): Doc[] => [
  { _id: 1015, status: 'cancelled', total: 3400, items: [{ product_id: 5, quantity: 1 }], payments: [] },
  { _id: 1029, status: 'placed', total: 1900, items: [{ product_id: 9, quantity: 5 }], payments: [{ method: 'cash_on_delivery', status: 'pending', amount: 1900 }] },
  { _id: 1030, status: 'placed', total: 2750, items: [{ product_id: 4, quantity: 1 }, { product_id: 2, quantity: 1 }], payments: [] },
];
// updateOne with equality filters and the operators $set, $inc and $push.
function updateOne(docs: Doc[], filter: Doc, update: Doc) {
  const operators = Object.keys(update);
  if (!operators.length || operators.some((k) => !k.startsWith('$'))) throw new Error('Update document requires atomic operators');
  const doc = docs.find((d) => Object.entries(filter).every(([k, v]) => d[k] === v));
  if (!doc) return { matchedCount: 0, modifiedCount: 0 };
  const before = JSON.stringify(doc);
  for (const [op, fields] of Object.entries<Doc>(update)) for (const [field, value] of Object.entries(fields)) {
    if (op === '$set') doc[field] = structuredClone(value);
    else if (op === '$inc') doc[field] = (doc[field] ?? 0) + value;
    else if (op === '$push') (doc[field] ??= []).push(structuredClone(value));
    else throw new Error(`Unknown modifier: ${op}`);
  }
  return { matchedCount: 1, modifiedCount: JSON.stringify(doc) === before ? 0 : 1 };
}
```

```ts starter
function payOrder(orderId: number, payment: Doc): { filter: Doc; update: Doc } {
  return { filter: { _id: orderId }, update: { status: 'paid', payments: [payment] } };
}
```

```ts tests
const wallet = { method: 'mobile_wallet', status: 'captured', amount: 2750 };
const pay = (docs: Doc[], id: number, payment: Doc) => { const { filter, update } = payOrder(id, payment); return updateOne(docs, filter, update); };
const order = (docs: Doc[], id: number) => docs.find((d) => d._id === id)!;
test('paying order 1030 changes the status and adds the payment', () => {
  const docs = shop(); const result = pay(docs, 1030, wallet);
  assert.deepEqual(result, { matchedCount: 1, modifiedCount: 1 });
  assert.deepEqual([order(docs, 1030).status, order(docs, 1030).payments], ['paid', [wallet]]);
});
test('the rest of the order is still there', () => {
  const docs = shop(); pay(docs, 1030, wallet);
  assert.deepEqual([order(docs, 1030).total, order(docs, 1030).items.length], [2750, 2]);
});
test('an earlier payment attempt is kept', () => {
  const docs = shop(); pay(docs, 1029, { method: 'card', status: 'captured', amount: 1900 });
  assert.deepEqual(order(docs, 1029).payments.map((p: Doc) => p.method), ['cash_on_delivery', 'card']);
});
test('the second click changes nothing, and the program can tell', () => {
  const docs = shop(); pay(docs, 1030, wallet); const second = pay(docs, 1030, wallet);
  assert.equal(second.matchedCount, 0, 'matchedCount of the second click');
  assert.equal(order(docs, 1030).payments.length, 1, 'payments on the order');
});
test('a cancelled order cannot be paid', () => {
  const docs = shop(); pay(docs, 1015, wallet);
  assert.deepEqual([order(docs, 1015).status, order(docs, 1015).payments], ['cancelled', []]);
});
```

```ts solution
function payOrder(orderId: number, payment: Doc): { filter: Doc; update: Doc } {
  return {
    filter: { _id: orderId, status: 'placed' },
    update: { $set: { status: 'paid' }, $push: { payments: payment } },
  };
}
```

```ts wrong | Finds the order by its id alone, so the second click is a second payment
function payOrder(orderId: number, payment: Doc): { filter: Doc; update: Doc } {
  return { filter: { _id: orderId }, update: { $set: { status: 'paid' }, $push: { payments: payment } } };
}
```

```ts wrong | Sets the whole list, which wipes out the earlier attempt
function payOrder(orderId: number, payment: Doc): { filter: Doc; update: Doc } {
  return { filter: { _id: orderId, status: 'placed' }, update: { $set: { status: 'paid', payments: [payment] } } };
}
```

hint: Every key at the top of an update is an operator that starts with `$`. One update may use several.
hint: Put what must be true before the write into the filter. After the first click, is the status still `'placed'`?
why: This is the guarded `UPDATE … WHERE status = 'placed'` of the transactions chapter, in one document. No transaction is needed, because status and payments live in the same order and one document is always written as a whole.

## code | top-products | Add up the right money
see: pipeline

Finance wants the products that brought in the most money. `topProducts(n)` returns the pipeline for `db.orders.aggregate(…)`. Each result is `{ _id, units, revenue }`:

- `_id` is the **product id**, because products get renamed and old lines keep the old name,
- `units` is the quantity sold, and `revenue` is quantity × `unit_price`, both without cancelled orders,
- the highest revenue comes first, equal revenues are sorted by product id, and only the first `n` are returned.

The stages `$match`, `$unwind`, `$group`, `$sort` and `$limit` are there, with `$sum`, and `$multiply` for `{ $multiply: ["$a", "$b"] }`.

```ts setup
type Doc = Record<string, any>;
const names: Record<string, string> = { 1: 'Pocket Wi-Fi router', 2: 'Wireless earbuds', 3: 'Smartphone 128 GB', 4: 'USB-C charger 30 W', 5: 'Rice cooker 1.8 L', 6: 'Steel frying pan 26 cm', 7: 'Cotton panjabi', 8: 'Handloom saree', 9: 'Sylhet black tea 400 g', 10: 'Mustard oil 1 L', 11: 'Notebook A5, pack of 5', 12: 'Bengali to English dictionary', 14: 'Bluetooth speaker', 15: 'Pressure cooker 5 L' };
// The 30 orders. Before September the earbuds were still called "Earbuds, wireless".
const orders: Doc[] = ('1001:delivered:9x2@350,10x1@290 1002:delivered:2x1@1650 1003:delivered:5x1@3400,6x1@1250 1004:delivered:11x3@240 1005:delivered:7x2@1600 1006:cancelled:3x1@21500 1007:delivered:15x1@2900,9x1@350 '
  + '1008:delivered:4x2@950,1x1@3200 1009:delivered:3x1@21500,4x1@950 1010:delivered:8x1@4200 1011:delivered:9x3@350,10x2@290,11x1@240 1012:delivered:12x1@650,11x2@240 1013:delivered:14x1@2600 1014:delivered:9x4@380 '
  + '1015:cancelled:5x1@3400 1016:delivered:7x1@1600,8x1@4200 1017:delivered:2x1@1800,14x1@2600,4x1@950 1018:delivered:5x1@3400 1019:delivered:1x1@3200 1020:delivered:9x2@380,10x3@290 1021:delivered:12x2@650 '
  + '1022:delivered:2x2@1800 1023:delivered:6x1@1250,10x2@290 1024:delivered:3x1@21500 1025:delivered:7x1@1600,11x4@240 1026:shipped:5x1@3400,6x1@1250 1027:shipped:14x1@2600,2x1@1800 1028:paid:12x1@650 1029:placed:9x5@380 1030:placed:4x1@950,2x1@1800')
  .split(' ').map((o) => {
    const [id, status, lines] = o.split(':');
    const items = lines.split(',').map((l) => { const [p, q, u] = l.split(/[x@]/).map(Number); return { product_id: p, name: p === 2 && Number(id) < 1016 ? 'Earbuds, wireless' : names[p], quantity: q, unit_price: u }; });
    return { _id: Number(id), status, items, total: items.reduce((n, i) => n + i.quantity * i.unit_price, 0) };
  });
const field = (doc: Doc, path: string): any => path.split('.').reduce((v: any, k) => v?.[k], doc);
const value = (doc: Doc, e: any): any => {
  if (typeof e === 'string' && e.startsWith('$')) return field(doc, e.slice(1));
  if (e && typeof e === 'object' && '$multiply' in e) return e.$multiply.map((x: any) => value(doc, x)).reduce((a: number, b: number) => a * b, 1);
  if (e && typeof e === 'object') return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, value(doc, v)]));
  return e;
};
const test1 = (v: any, c: any) => (c && typeof c === 'object' ? Object.entries<any>(c).every(([op, w]) => (op === '$ne' ? v !== w : op === '$in' ? w.includes(v) : op === '$nin' ? !w.includes(v) : op === '$gt' ? v > w : op === '$gte' ? v >= w : false)) : v === c);
function aggregate(docs: Doc[], pipeline: Doc[]): Doc[] {
  return pipeline.reduce((input: Doc[], stage) => {
    const [name] = Object.keys(stage); const arg = stage[name];
    if (name === '$match') return input.filter((d) => Object.entries(arg).every(([k, c]) => test1(field(d, k), c)));
    if (name === '$unwind') { const path = (typeof arg === 'string' ? arg : arg.path).slice(1); return input.flatMap((d) => (field(d, path) ?? []).map((v: any) => ({ ...d, [path]: v }))); }
    if (name === '$limit') return input.slice(0, arg);
    if (name === '$sort') return [...input].sort((a, b) => { for (const [k, dir] of Object.entries<number>(arg)) { const x = field(a, k); const y = field(b, k); if (x !== y) return x < y ? -dir : dir; } return 0; });
    if (name !== '$group') throw new Error(`Unrecognized pipeline stage name: '${name}'`);
    if (!('_id' in arg)) throw new Error('a group specification must include an _id');
    const groups = new Map<string, Doc>();
    for (const d of input) {
      const id = value(d, arg._id); const key = JSON.stringify(id) ?? 'null'; if (!groups.has(key)) groups.set(key, { _id: id ?? null });
      const g = groups.get(key)!; for (const [out, acc] of Object.entries<any>(arg)) if (out !== '_id') { const v = value(d, acc.$sum); g[out] = (g[out] ?? 0) + (typeof v === 'number' ? v : 0); }
    }
    return [...groups.values()]; // as they came up. MongoDB promises no order after $group
  }, docs);
}
```

```ts starter
function topProducts(n: number): Doc[] {
  return [
    { $unwind: '$items' },
    { $group: { _id: '$items.name', units: { $sum: '$items.quantity' }, revenue: { $sum: '$total' } } },
    { $sort: { revenue: -1 } },
    { $limit: n },
  ];
}
```

```ts tests
test('the top three by revenue', () => {
  assert.deepEqual(aggregate(orders, topProducts(3)), [
    { _id: 3, units: 2, revenue: 43000 }, { _id: 2, units: 6, revenue: 10650 }, { _id: 5, units: 3, revenue: 10200 },
  ]);
});
test('all revenue together is what the shop sold: 117,850 taka', () => {
  const all = aggregate(orders, topProducts(100));
  assert.equal(all.reduce((sum, p) => sum + p.revenue, 0), 117850, 'the sum over all products. Too high means that cancelled orders are in, or that a whole order\'s total was added once per line');
  assert.equal(all.length, 14, 'products that were sold');
});
test('a renamed product is still one product', () => {
  const earbuds = aggregate(orders, topProducts(100)).filter((p) => p._id === 2);
  assert.deepEqual(earbuds, [{ _id: 2, units: 6, revenue: 10650 }]);
});
test('equal revenue is sorted by product id', () => {
  assert.deepEqual(aggregate(orders, topProducts(7)).slice(5).map((p) => [p._id, p.revenue]), [[1, 6400], [7, 6400]], 'router and panjabi both made 6,400');
});
```

```ts solution
function topProducts(n: number): Doc[] {
  return [
    { $match: { status: { $ne: 'cancelled' } } },
    { $unwind: '$items' },
    { $group: {
      _id: '$items.product_id',
      units: { $sum: '$items.quantity' },
      revenue: { $sum: { $multiply: ['$items.quantity', '$items.unit_price'] } },
    } },
    { $sort: { revenue: -1, _id: 1 } },
    { $limit: n },
  ];
}
```

```ts wrong | Adds the order's total once for each of its lines
function topProducts(n: number): Doc[] {
  return [
    { $match: { status: { $ne: 'cancelled' } } }, { $unwind: '$items' },
    { $group: { _id: '$items.product_id', units: { $sum: '$items.quantity' }, revenue: { $sum: '$total' } } },
    { $sort: { revenue: -1, _id: 1 } }, { $limit: n },
  ];
}
```

```ts wrong | Sorts by revenue alone, so products with equal revenue come in any order
function topProducts(n: number): Doc[] {
  return [
    { $match: { status: { $ne: 'cancelled' } } },
    { $unwind: '$items' },
    { $group: { _id: '$items.product_id', units: { $sum: '$items.quantity' }, revenue: { $sum: { $multiply: ['$items.quantity', '$items.unit_price'] } } } },
    { $sort: { revenue: -1 } },
    { $limit: n },
  ];
}
```

```ts wrong | Filters cancelled orders after $group, where the status no longer exists
function topProducts(n: number): Doc[] {
  return [
    { $unwind: '$items' },
    { $group: { _id: '$items.product_id', units: { $sum: '$items.quantity' }, revenue: { $sum: { $multiply: ['$items.quantity', '$items.unit_price'] } } } },
    { $match: { status: { $ne: 'cancelled' } } },
    { $sort: { revenue: -1, _id: 1 } }, { $limit: n },
  ];
}
```

```ts wrong | Cuts the list before sorting it
function topProducts(n: number): Doc[] {
  return [
    { $match: { status: { $ne: 'cancelled' } } }, { $unwind: '$items' },
    { $group: { _id: '$items.product_id', units: { $sum: '$items.quantity' }, revenue: { $sum: { $multiply: ['$items.quantity', '$items.unit_price'] } } } },
    { $limit: n }, { $sort: { revenue: -1, _id: 1 } },
  ];
}
```

hint: Each stage sees only what the stage before it sent. Where does the status still exist?
hint: After `$unwind`, every line carries a copy of the order's other fields, `total` included. Which numbers belong to the line?
hint: The money of one line is `{ $multiply: ['$items.quantity', '$items.unit_price'] }`, and it goes inside `$sum`.
why: `$unwind` is a join in disguise: the order repeats once per line, and anything you add from the order's level is multiplied. It is the fan-out of the joins chapter, and it hides just as well here.

## code | reviews | Add a review without growing the product
see: embed

The product page shows the rating and the three newest reviews, in one read. All reviews live in their own collection. The product keeps `rating: { count, sum }`, from which the page works out the average, and `latest`, the three newest reviews, newest first.

Finish `addReview(db, review)`. It may use `db.reviews.insertOne(doc)`, `db.products.findOne(id)` and `db.products.updateOne({ _id }, update)`. All of them are asynchronous, and reviews for one product can arrive at the same moment. The update may use `$set`, `$inc` and `$push`, and `$push` takes `{ $each: [...], $position: 0, $slice: 3 }`.

```ts setup
type Doc = Record<string, any>;
type Review = { product_id: number; customer: string; rating: number; body: string };
const wait = async () => { for (let i = 0; i < 3; i += 1) await null; }; // the network
class Collection {
  docs: Doc[] = [];
  constructor(docs: Doc[] = []) { this.docs = structuredClone(docs); }
  async insertOne(doc: Doc) { await wait(); this.docs.push(structuredClone(doc)); }
  async findOne(id: number): Promise<any> { await wait(); const d = this.docs.find((x) => x._id === id); return d ? structuredClone(d) : null; }
  async updateOne(filter: { _id: number }, update: Doc) {
    await wait();
    if (Object.keys(update).some((k) => !k.startsWith('$'))) throw new Error('Update document requires atomic operators');
    const doc = this.docs.find((x) => x._id === filter._id); if (!doc) return { matchedCount: 0 };
    for (const [op, fields] of Object.entries<Doc>(update)) for (const [path, v] of Object.entries<any>(fields)) {
      const keys = path.split('.'); const last = keys.pop()!; const at = keys.reduce((o: any, k) => (o[k] ??= {}), doc);
      if (op === '$set') at[last] = structuredClone(v);
      else if (op === '$inc') at[last] = (at[last] ?? 0) + v;
      else if (op === '$push') {
        const list: any[] = (at[last] ??= []); const many = v && typeof v === 'object' && '$each' in v;
        list.splice(many && v.$position !== undefined ? v.$position : list.length, 0, ...structuredClone(many ? v.$each : [v]));
        if (many && v.$slice !== undefined) at[last] = v.$slice < 0 ? list.slice(v.$slice) : list.slice(0, v.$slice);
      } else throw new Error(`Unknown modifier: ${op}`);
    }
    return { matchedCount: 1 };
  }
}
type Db = { products: Collection; reviews: Collection };
const newDb = (): Db => ({ products: new Collection([{ _id: 9, name: 'Sylhet black tea 400 g', price: 380, rating: { count: 0, sum: 0 }, latest: [] }]), reviews: new Collection() });
```

```ts starter
async function addReview(db: Db, review: Review): Promise<void> {
  const product = await db.products.findOne(review.product_id);
  await db.products.updateOne({ _id: review.product_id }, {
    $set: { rating: { count: product.rating.count + 1, sum: product.rating.sum + review.rating } },
    $push: { latest: review },
  });
}
```

```ts tests
const review = (n: number, rating: number): Review => ({ product_id: 9, customer: `Customer ${n}`, rating, body: `Review number ${n}` });
const tea = (db: Db) => db.products.docs[0];
test('every review is stored in its own collection', async () => {
  const db = newDb(); for (const [i, r] of [5, 4, 5].entries()) await addReview(db, review(i + 1, r));
  assert.deepEqual(db.reviews.docs.map((r) => [r.product_id, r.rating]), [[9, 5], [9, 4], [9, 5]]);
});
test('the tea has the chapter\'s rating after three reviews', async () => {
  const db = newDb(); for (const [i, r] of [5, 4, 5].entries()) await addReview(db, review(i + 1, r));
  assert.deepEqual(tea(db).rating, { count: 3, sum: 14 });
  assert.close(tea(db).rating.sum / tea(db).rating.count, 4.67, 0.01);
});
test('latest holds the three newest, newest first', async () => {
  const db = newDb(); for (let i = 1; i <= 5; i += 1) await addReview(db, review(i, 4));
  assert.deepEqual(tea(db).latest.map((r: Doc) => r.customer), ['Customer 5', 'Customer 4', 'Customer 3']);
});
test('two reviews at the same moment both count', async () => {
  const db = newDb(); await Promise.all([addReview(db, review(1, 5)), addReview(db, review(2, 3))]);
  assert.deepEqual(tea(db).rating, { count: 2, sum: 8 }, 'if one is missing, two programs read the same old number and both wrote it back');
  assert.equal(tea(db).latest.length, 2, 'reviews in latest');
});
test('after 1,000 reviews the product is as small as after three', async () => {
  const db = newDb(); for (let i = 1; i <= 1000; i += 1) await addReview(db, review(i, 4));
  const size = JSON.stringify(tea(db)).length;
  assert.ok(size < 600, `the product document has grown to ${size} characters`);
  assert.equal(db.reviews.docs.length, 1000);
});
```

```ts solution
async function addReview(db: Db, review: Review): Promise<void> {
  await db.reviews.insertOne(review);
  await db.products.updateOne({ _id: review.product_id }, {
    $inc: { 'rating.count': 1, 'rating.sum': review.rating },
    $push: { latest: { $each: [review], $position: 0, $slice: 3 } },
  });
}
```

```ts wrong | Reads the product, changes it in the program and writes it back, so simultaneous reviews get lost
async function addReview(db: Db, review: Review): Promise<void> {
  await db.reviews.insertOne(review);
  const p = await db.products.findOne(review.product_id);
  await db.products.updateOne({ _id: review.product_id }, { $set: {
    rating: { count: p.rating.count + 1, sum: p.rating.sum + review.rating },
    latest: [review, ...p.latest].slice(0, 3),
  } });
}
```

```ts wrong | Embeds every review, so the product grows for ever
async function addReview(db: Db, review: Review): Promise<void> {
  await db.reviews.insertOne(review);
  await db.products.updateOne({ _id: review.product_id }, {
    $inc: { 'rating.count': 1, 'rating.sum': review.rating },
    $push: { latest: { $each: [review], $position: 0 } },
  });
}
```

```ts wrong | Adds at the end and keeps the first three, which are the three oldest
async function addReview(db: Db, review: Review): Promise<void> {
  await db.reviews.insertOne(review);
  await db.products.updateOne({ _id: review.product_id }, {
    $inc: { 'rating.count': 1, 'rating.sum': review.rating },
    $push: { latest: { $each: [review], $slice: 3 } },
  });
}
```

hint: Do not read the product at all. Describe the change and let the database do the arithmetic.
hint: Dot notation reaches into the embedded document: `$inc: { 'rating.count': 1 }`.
hint: `$position: 0` puts the new review in front, and `$slice: 3` then keeps the first three.
why: Storing the sum and not the average is what makes `$inc` possible, because an average cannot be updated without reading it. The insert and the update are still two writes: if the program dies between them, the count is one too low, so a nightly job that counts the collection again belongs to this design.
