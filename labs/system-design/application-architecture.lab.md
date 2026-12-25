---
title: Enforce the dependency rule
minutes: 35
goal: Write the import check that keeps the core clean, add a new driving adapter, and repair a fake that does not keep the promises of the real database.
---
The print shop's code is split into `domain`, `application`, `adapters` and one composition root. Splitting it was the easy part. Now it has to stay split, gain a queue worker, and keep its fast tests honest.

## code | check-imports | Fail the build on an outward import
see: enforce

Each source file is listed with the paths it imports, all written from `src/`, such as `orders/domain/order.ts`. The first folder is the feature, the second the layer. `main.ts` is the composition root and may import anything.

Write `violations(files)`. Return one string `"from -> to"` for every import that breaks a rule:

1. Inside a feature, `domain` imports only `domain`; `application` imports `application` and `domain`; `adapters` imports all three.
2. Another feature may be imported only through its `index.ts`, for example `billing/index.ts`, and never by a `domain` file.

A feature's own `index.ts` may import any of its own layers.

```ts starter
function violations(files: Record<string, string[]>): string[] {
  const bad: string[] = [];
  return bad;
}
```

```ts tests
const run = (from: string, to: string) => violations({ [from]: [to] });
test('dependencies that point inward are allowed', () => {
  assert.deepEqual(run('orders/application/place.ts', 'orders/domain/order.ts'), []);
  assert.deepEqual(run('orders/adapters/sqlite.ts', 'orders/application/ports.ts'), []);
  assert.deepEqual(run('orders/domain/order.ts', 'orders/domain/money.ts'), []);
});
test('the domain may not import an adapter or the application', () => {
  assert.deepEqual(run('orders/domain/order.ts', 'orders/adapters/sqlite.ts'), ['orders/domain/order.ts -> orders/adapters/sqlite.ts']);
  assert.equal(run('orders/domain/order.ts', 'orders/application/ports.ts').length, 1);
  assert.equal(run('orders/application/place.ts', 'orders/adapters/http.ts').length, 1);
});
test('the composition root and a feature index may wire things up', () => {
  assert.deepEqual(run('main.ts', 'orders/adapters/sqlite.ts'), []);
  assert.deepEqual(run('main.ts', 'billing/index.ts'), []);
  assert.deepEqual(run('orders/index.ts', 'orders/adapters/http.ts'), []);
});
test('another feature is reached only through its index', () => {
  assert.deepEqual(run('billing/application/invoice.ts', 'orders/index.ts'), []);
  assert.equal(run('billing/application/invoice.ts', 'orders/domain/order.ts').length, 1);
  assert.equal(run('billing/adapters/sql.ts', 'orders/adapters/sqlite.ts').length, 1);
  assert.equal(run('billing/domain/invoice.ts', 'orders/index.ts').length, 1, 'a domain file reaches into another feature');
  assert.equal(run('billing/application/invoice.ts', 'orders/domain/index.ts').length, 1, 'orders/domain/index.ts is inside the feature: its one door is orders/index.ts');
  assert.deepEqual(run('billing/index.ts', 'orders/index.ts'), []);
  assert.equal(run('billing/index.ts', 'orders/domain/order.ts').length, 1, 'an index may import its own layers, not those of another feature');
});
test('every bad import is reported, and only the bad ones', () => {
  const found = violations({
    'orders/domain/order.ts': ['orders/domain/money.ts', 'orders/adapters/sqlite.ts'],
    'orders/adapters/http.ts': ['orders/application/place.ts', 'billing/domain/invoice.ts'],
  });
  assert.deepEqual(found.sort(), ['orders/adapters/http.ts -> billing/domain/invoice.ts', 'orders/domain/order.ts -> orders/adapters/sqlite.ts']);
});
```

```ts solution
const allowed: Record<string, string[]> = {
  domain: ['domain'],
  application: ['application', 'domain'],
  adapters: ['adapters', 'application', 'domain'],
};

function violations(files: Record<string, string[]>): string[] {
  const bad: string[] = [];
  for (const [from, imports] of Object.entries(files)) {
    if (from === 'main.ts') continue;
    const [feature, layer] = from.split('/');
    for (const to of imports) {
      const [other, target] = to.split('/');
      const ok = other === feature
        ? layer === 'index.ts' || (allowed[layer] ?? []).includes(target)
        : target === 'index.ts' && layer !== 'domain';
      if (!ok) bad.push(`${from} -> ${to}`);
    }
  }
  return bad;
}
```

```ts wrong | Checks layers and forgets that another feature has only one door
const allowed: Record<string, string[]> = {
  domain: ['domain'], application: ['application', 'domain'], adapters: ['adapters', 'application', 'domain'],
};
function violations(files: Record<string, string[]>): string[] {
  const bad: string[] = [];
  for (const [from, imports] of Object.entries(files)) {
    if (from === 'main.ts') continue;
    const layer = from.split('/')[1];
    for (const to of imports) {
      const target = to.split('/')[1];
      if (layer !== 'index.ts' && target !== 'index.ts' && !(allowed[layer] ?? []).includes(target)) bad.push(`${from} -> ${to}`);
    }
  }
  return bad;
}
```

```ts wrong | Accepts any file called index.ts as the door of a feature
const allowed: Record<string, string[]> = { domain: ['domain'], application: ['application', 'domain'], adapters: ['adapters', 'application', 'domain'] };
function violations(files: Record<string, string[]>): string[] {
  const bad: string[] = [];
  for (const [from, imports] of Object.entries(files)) {
    if (from === 'main.ts') continue;
    const [feature, layer] = from.split('/');
    for (const to of imports) {
      const [other, target] = to.split('/');
      const ok = other === feature
        ? layer === 'index.ts' || (allowed[layer] ?? []).includes(target)
        : to.endsWith('index.ts') && layer !== 'domain';
      if (!ok) bad.push(`${from} -> ${to}`);
    }
  }
  return bad;
}
```

hint: Splitting a path on `/` gives the feature first and the layer second. For `orders/index.ts` the second part is `index.ts`.
hint: Handle two cases apart: same feature, and a different feature.
why: A rule in a wiki lasts until the first convenient import. A rule that fails the build lasts as long as the build does.

## code | worker | Add a queue worker without touching the core
see: request

Orders can now be placed from a queue. A worker is a driving adapter: it turns a message into a call, and each result or error into what the queue should do.

Write `handle(app, message)`. The message body is JSON text like `{"orderId":"o1"}`. Return `'ack'` when the order was placed. A `ConflictError` returns `'retry'`. A `DomainError`, a `NotFoundError` or a body without a string `orderId` returns `'dead-letter'`, because trying again cannot help. Any other error returns `'retry'`.

```ts setup
class DomainError extends Error {}
class NotFoundError extends Error {}
class ConflictError extends Error {}
interface OrderApp {
  placeOrder(input: { orderId: string }): Promise<void>;
}
type Verdict = 'ack' | 'retry' | 'dead-letter';
```

```ts starter
async function handle(app: OrderApp, message: string): Promise<Verdict> {
  const { orderId } = JSON.parse(message);
  await app.placeOrder({ orderId });
  return 'ack';
}
```

```ts tests
const failing = (error: Error): OrderApp => ({ placeOrder: async () => { throw error; } });
test('a placed order is acknowledged, after it was placed', async () => {
  const placed: string[] = [];
  const app: OrderApp = { placeOrder: async ({ orderId }) => { await Promise.resolve(); placed.push(orderId); } };
  assert.equal(await handle(app, '{"orderId":"o1"}'), 'ack');
  assert.deepEqual(placed, ['o1']);
});
test('a version conflict or an outage is tried again', async () => {
  assert.equal(await handle(failing(new ConflictError()), '{"orderId":"o1"}'), 'retry');
  assert.equal(await handle(failing(new Error('database is down')), '{"orderId":"o1"}'), 'retry');
  assert.equal(await handle(failing(new TypeError('fetch failed')), '{"orderId":"o1"}'), 'retry', 'fetch reports a lost connection as a TypeError: judge the message on its own, before the call');
});
test('a broken rule or a missing order is not tried again', async () => {
  assert.equal(await handle(failing(new DomainError('empty order')), '{"orderId":"o1"}'), 'dead-letter');
  assert.equal(await handle(failing(new NotFoundError()), '{"orderId":"o1"}'), 'dead-letter');
});
test('a message that cannot be understood never reaches the application', async () => {
  let calls = 0;
  const app: OrderApp = { placeOrder: async () => { calls += 1; } };
  for (const body of ['not json', '{}', '{"orderId":7}', 'null']) assert.equal(await handle(app, body), 'dead-letter', body);
  assert.equal(calls, 0);
});
```

```ts solution
async function handle(app: OrderApp, message: string): Promise<Verdict> {
  let orderId: unknown;
  try {
    orderId = JSON.parse(message)?.orderId;
  } catch {
    return 'dead-letter';
  }
  if (typeof orderId !== 'string') return 'dead-letter';
  try {
    await app.placeOrder({ orderId });
    return 'ack';
  } catch (error) {
    return error instanceof DomainError || error instanceof NotFoundError ? 'dead-letter' : 'retry';
  }
}
```

```ts wrong | Retries every failure, so a bad message goes round for ever
async function handle(app: OrderApp, message: string): Promise<Verdict> {
  try {
    const { orderId } = JSON.parse(message);
    if (typeof orderId !== 'string') return 'dead-letter';
    await app.placeOrder({ orderId });
    return 'ack';
  } catch {
    return 'retry';
  }
}
```

```ts wrong | Tells a bad message from an outage by the type of the error
async function handle(app: OrderApp, message: string): Promise<Verdict> {
  try {
    const { orderId } = JSON.parse(message);
    if (typeof orderId !== 'string') return 'dead-letter';
    await app.placeOrder({ orderId });
    return 'ack';
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) return 'dead-letter';
    return error instanceof DomainError || error instanceof NotFoundError ? 'dead-letter' : 'retry';
  }
}
```

hint: Parse first, in its own `try`. `JSON.parse('null')` succeeds, so use `?.` on the result.
hint: Without `await`, a rejected call escapes your `catch`, and the message is acknowledged before the work is done.
why: The use case did not change. The same errors become a status code over HTTP, text on a command line and a queue decision here, each in its own adapter.

## code | fake | Make the fake keep the promises of the real one
see: hexagon

The in-memory repository passes the tests of the use cases, yet production behaves differently: a use case that forgets to call `save` still works in the tests. A contract test catches this. Fix the fake so that, like a database, it changes only when `save` is called and accepts a save only from the latest version. Any other save throws a `ConflictError` and leaves both the stored order and the one you passed as they were.

```ts setup
type Order = { id: string; lines: string[]; version: number };
class ConflictError extends Error {}
interface OrderRepository {
  get(id: string): Order | null;
  save(order: Order): void;
}
```

```ts starter
class InMemoryOrders implements OrderRepository {
  private rows = new Map<string, Order>();

  get(id: string): Order | null {
    return this.rows.get(id) ?? null;
  }

  // A new order has version 0. A successful save raises order.version by 1.
  save(order: Order): void {
    this.rows.set(order.id, order);
  }
}
```

```ts tests
const saved = () => {
  const repo = new InMemoryOrders();
  const order = { id: 'o1', lines: ['a'], version: 0 };
  repo.save(order);
  return { repo, order };
};
test('changing what get returned changes nothing until save', () => {
  const { repo } = saved();
  repo.get('o1')!.lines.push('unsaved');
  assert.deepEqual(repo.get('o1')!.lines, ['a']);
});
test('changing an object after saving it changes nothing', () => {
  const { repo, order } = saved();
  order.lines.push('unsaved');
  assert.deepEqual(repo.get('o1')!.lines, ['a']);
});
test('a stale save is refused', () => {
  const { repo } = saved();
  const first = repo.get('o1')!;
  const second = repo.get('o1')!;
  first.lines.push('b');
  repo.save(first);
  second.lines.push('c');
  assert.throws(() => repo.save(second));
  assert.deepEqual(repo.get('o1')!.lines, ['a', 'b']);
});
test('the same object can be saved twice in a row', () => {
  const { repo, order } = saved();
  order.lines.push('b');
  repo.save(order);
  assert.deepEqual(repo.get('o1')!.lines, ['a', 'b']);
});
test('a second new order with a taken id is refused', () => {
  const { repo } = saved();
  assert.throws(() => repo.save({ id: 'o1', lines: [], version: 0 }));
});
test('the refusal is a ConflictError, which is what the use cases retry on', () => {
  const { repo } = saved();
  let error: unknown;
  try { repo.save({ id: 'o1', lines: [], version: 0 }); } catch (e) { error = e; }
  assert.ok(error instanceof ConflictError, 'throw a ConflictError');
  assert.throws(() => repo.save({ id: 'never-saved', lines: [], version: 3 }), undefined, 'there is no version 3 of this order to follow');
});
test('a refused save stays refused', () => {
  const { repo } = saved();
  const stale = repo.get('o1')!;
  repo.save(repo.get('o1')!);
  assert.throws(() => repo.save(stale));
  assert.throws(() => repo.save(stale), undefined, 'the refusal raised the version, so the second try overwrote newer work');
});
```

```ts solution
class InMemoryOrders implements OrderRepository {
  private rows = new Map<string, Order>();

  get(id: string): Order | null {
    const row = this.rows.get(id);
    return row ? structuredClone(row) : null;
  }

  save(order: Order): void {
    const stored = this.rows.get(order.id)?.version ?? 0;
    if (stored !== order.version) throw new ConflictError(order.id);
    order.version += 1;
    this.rows.set(order.id, structuredClone(order));
  }
}
```

```ts wrong | Copies on the way out but keeps a reference on the way in
class InMemoryOrders implements OrderRepository {
  private rows = new Map<string, Order>();
  get(id: string): Order | null {
    const row = this.rows.get(id);
    return row ? structuredClone(row) : null;
  }
  save(order: Order): void {
    if ((this.rows.get(order.id)?.version ?? 0) !== order.version) throw new ConflictError(order.id);
    order.version += 1;
    this.rows.set(order.id, order);
  }
}
```

```ts wrong | Raises the version before it knows whether the save is allowed
class InMemoryOrders implements OrderRepository {
  private rows = new Map<string, Order>();
  get(id: string): Order | null {
    const row = this.rows.get(id);
    return row ? structuredClone(row) : null;
  }
  save(order: Order): void {
    const stored = this.rows.get(order.id)?.version ?? 0;
    order.version += 1;
    if (order.version !== stored + 1) throw new ConflictError(order.id);
    this.rows.set(order.id, structuredClone(order));
  }
}
```

hint: A database hands you a copy and stores a copy. `structuredClone` does both.
hint: Compare the stored version with `order.version` before writing.
why: A fake that is more forgiving than the database lets bugs pass the fast tests and appear in production. Running one suite against both adapters is what earns the fake its place.

## sort | sides | Which side of the hexagon
see: hexagon

Sort each part of the print shop by its place around the application.

item: The queue worker you just wrote || Driving adapter || It calls the application.
item: A scheduled job that cancels stale drafts through a use case || Driving adapter || It starts the conversation, as an HTTP handler does.
item: A client for a payment provider's API || Driven adapter || The application calls it through a port.
item: A fixed clock used in tests || Driven adapter || It implements the Clock port, which the application calls.
item: The rule that an empty order cannot be placed || Inside the hexagon || It is business logic and knows no technology.
item: The OrderRepository interface || Inside the hexagon || The application owns its ports and states them in its own terms.

why: The test is who calls whom, and who owns the interface. Adapters are outside whichever direction the call goes.
