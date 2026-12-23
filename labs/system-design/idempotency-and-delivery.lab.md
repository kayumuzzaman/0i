---
title: Make the second delivery harmless
minutes: 50
goal: Write a retry that is recognized as a retry, a server that answers it without repeating the work, a consumer that survives duplicates and late messages, and a charge that cannot happen twice.
---
In these tasks every request may arrive twice and every program may die between two lines. You cannot stop either. You can make them harmless.

The print shop charges real cards, so the tests count orders, shipments and charges.

## text | retry | Send the second attempt
see: keys

The user pressed "Order" once. The app sent this request and got no answer within ten seconds:

```
POST /orders HTTP/1.1
Host: api.photos.example
Content-Type: application/json
Idempotency-Key: 7f3a9c52-4a51-4b0e-9d1b-5f0c6a7e2b11

{"printId": 871, "size": "A3", "cents": 4200}
```

Write the complete second attempt. The server from the chapter receives it. If your request is right, the server returns the order it already has, or creates it if the first request never arrived.

```http starter
POST /orders HTTP/1.1
Host: api.photos.example
Content-Type: application/json

{"printId": 871, "size": "A3", "cents": 4200, "attempt": 2}
```

```ts setup
interface Parsed { method: string; path: string; headers: Map<string, string>; body: string }
function parseHttp(text: string): Parsed {
  const [head, ...rest] = text.replace(/\r\n/g, '\n').trim().split(/\n\s*\n/);
  const [first, ...lines] = head.split('\n');
  const [method = '', path = ''] = first.trim().split(/\s+/);
  const headers = new Map(lines.map((l) => { const at = l.indexOf(':'); return [l.slice(0, at).trim().toLowerCase(), l.slice(at + 1).trim()] as [string, string]; }));
  return { method, path, headers, body: rest.join('\n\n').trim() };
}
const sortKeys = (v: unknown): string => JSON.stringify(v, v && typeof v === 'object' ? Object.keys(v).sort() : undefined);
/** The server of the chapter: it stores the first answer under the key. */
class OrderServer {
  orders = 0;
  private seen = new Map<string, { print: string; status: number; order: number }>();
  handle(r: Parsed): { status: number; order: number } {
    const key = r.headers.get('idempotency-key') ?? '';
    const print = sortKeys(JSON.parse(r.body));
    const prior = key ? this.seen.get(key) : undefined;
    if (prior) return prior.print === print ? prior : { status: 422, order: 0 };
    this.orders += 1;
    const answer = { print, status: 201, order: this.orders };
    if (key) this.seen.set(key, answer);
    return answer;
  }
}
const FIRST = `POST /orders HTTP/1.1
Host: api.photos.example
Content-Type: application/json
Idempotency-Key: 7f3a9c52-4a51-4b0e-9d1b-5f0c6a7e2b11

{"printId": 871, "size": "A3", "cents": 4200}`;
```

```ts tests
const second = () => {
  const r = parseHttp(answer);
  try { JSON.parse(r.body); } catch { assert.ok(false, 'the body is not valid JSON. Leave one empty line between the headers and the body'); }
  return r;
};
test('it is still a POST to /orders', () => {
  const r = second();
  assert.equal(`${r.method} ${r.path}`, 'POST /orders');
});
test('if the first request had arrived, the user still has one order', () => {
  const server = new OrderServer();
  server.handle(parseHttp(FIRST));
  const reply = server.handle(second());
  assert.notEqual(reply.status, 422, 'the server says: this key was used for a different request');
  assert.equal(server.orders, 1, 'orders created');
  assert.deepEqual([reply.status, reply.order], [201, 1], 'the reply to the second attempt');
});
test('if the first request was lost, the order is created now', () => {
  const server = new OrderServer();
  assert.equal(server.handle(second()).status, 201);
  const body = JSON.parse(second().body);
  assert.deepEqual([body.printId, body.size, body.cents], [871, 'A3', 4200]);
});
```

```http solution
POST /orders HTTP/1.1
Host: api.photos.example
Content-Type: application/json
Idempotency-Key: 7f3a9c52-4a51-4b0e-9d1b-5f0c6a7e2b11

{"printId": 871, "size": "A3", "cents": 4200}
```

```http wrong | Creates a fresh key for the retry
POST /orders HTTP/1.1
Host: api.photos.example
Content-Type: application/json
Idempotency-Key: c0de1f44-83a7-4e0b-8d57-0a6f1f1b9e02

{"printId": 871, "size": "A3", "cents": 4200}
```

```http wrong | Keeps the key and changes the body
POST /orders HTTP/1.1
Host: api.photos.example
Content-Type: application/json
Idempotency-Key: 7f3a9c52-4a51-4b0e-9d1b-5f0c6a7e2b11

{"printId": 871, "size": "A3", "cents": 4200, "retry": true}
```

hint: The key names the operation, not the attempt. The user had one intention.
hint: The server compares a fingerprint of the body, so an extra field makes it a different request.
why: A correct retry looks exactly like the first request. That is why the key must be created when the button is pressed and passed down, and not inside the function that sends.

## code | server | Answer a repeat without repeating the work
see: keys

Now the server. The starter looks for the order's key, creates the order, and then saves the key. Repair it. `createOrder(db, userId, key, body)` returns:

- for a new key: status 201 and the new order number, which are also stored with the key;
- for a known key with the same body: the stored response, and no new order;
- for a known key with a different body: status 422 and order 0.

`db.transaction(work)` commits everything or nothing. Inside it, `tx.claim(id, print)` inserts a key and returns `false` if the key already exists, `tx.find(id)` reads a stored key, `tx.insertOrder(userId, body)` returns the order number and `tx.saveResponse(id, response)` stores the answer.

The tests stop the server at every step and let another copy of the request arrive in between. Two customers may happen to choose the same key.

```ts setup
class Crash extends Error {}
interface Reply { status: number; order: number }
interface Saved { print: string; response: Reply | null }
interface Tx {
  claim(id: string, print: string): boolean; find(id: string): Saved | undefined;
  insertOrder(userId: number, body: string): number; saveResponse(id: string, response: Reply): void;
}
class Db {
  keys = new Map<string, Saved>();
  orders: { userId: number; body: string }[] = [];
  step = 0;
  crashAt = 0;
  /** Called once, right after the next find(): another request slips in here. */
  meanwhile: (() => void) | null = null;
  private tick(what: string) { this.step += 1; if (this.step === this.crashAt) throw new Crash(what); }
  transaction<T>(work: (tx: Tx) => T): T {
    const newKeys = new Map<string, Saved>();
    const newOrders: { userId: number; body: string }[] = [];
    this.tick('before a transaction');
    const result = work({
      claim: (id, print) => { if (this.keys.has(id) || newKeys.has(id)) return false; newKeys.set(id, { print, response: null }); return true; },
      find: (id) => { const found = newKeys.get(id) ?? this.keys.get(id); const other = this.meanwhile; this.meanwhile = null; other?.(); return found; },
      insertOrder: (userId, body) => { newOrders.push({ userId, body }); return this.orders.length + newOrders.length; },
      saveResponse: (id, response) => { const row = newKeys.get(id) ?? this.keys.get(id); if (row) newKeys.set(id, { ...row, response }); },
    });
    this.tick('before a commit');
    newKeys.forEach((v, k) => this.keys.set(k, v));
    this.orders.push(...newOrders);
    this.tick('after a commit');
    return result;
  }
}
```

```ts starter
function createOrder(db: Db, userId: number, key: string, body: string): Reply {
  const prior = db.transaction((tx) => tx.find(key));
  if (prior?.response) return prior.response;
  const order = db.transaction((tx) => tx.insertOrder(userId, body));
  const response = { status: 201, order };
  db.transaction((tx) => { tx.claim(key, body); tx.saveResponse(key, response); });
  return response;
}
```

```ts tests
const A3 = '{"printId":871,"size":"A3"}';
const A4 = '{"printId":871,"size":"A4"}';
test('a repeat gets the stored answer and creates nothing', () => {
  const db = new Db();
  const first = createOrder(db, 42, '7f3a', A3);
  assert.deepEqual(first, { status: 201, order: 1 });
  assert.deepEqual(createOrder(db, 42, '7f3a', A3), first);
  assert.equal(db.orders.length, 1, 'orders');
});
test('wherever the server dies, the retry ends with exactly one order', () => {
  for (let at = 1; at <= 12; at += 1) {
    const db = new Db();
    db.crashAt = at;
    let where = 'no crash';
    try { createOrder(db, 42, '7f3a', A3); } catch (e) { if (!(e instanceof Crash)) throw e; where = `crash ${e.message} (step ${at})`; }
    db.crashAt = 0;
    const reply = createOrder(db, 42, '7f3a', A3);
    assert.equal(db.orders.length, 1, `${where}: orders after the retry`);
    assert.deepEqual(reply, { status: 201, order: 1 }, `${where}: the reply to the retry`);
  }
});
test('two copies arriving together create one order', () => {
  const db = new Db();
  db.meanwhile = () => { createOrder(db, 42, '7f3a', A3); };
  createOrder(db, 42, '7f3a', A3);
  assert.equal(db.orders.length, 1, 'the second copy arrived between looking for the key and saving it');
});
test('the same key with another body is refused', () => {
  const db = new Db();
  createOrder(db, 42, '7f3a', A3);
  assert.deepEqual(createOrder(db, 42, '7f3a', A4), { status: 422, order: 0 });
  assert.equal(db.orders.length, 1, 'orders');
});
test('another customer with the same key gets an order of their own', () => {
  const db = new Db();
  createOrder(db, 42, '7f3a', A3);
  assert.deepEqual(createOrder(db, 77, '7f3a', A3), { status: 201, order: 2 });
});
```

```ts solution
function createOrder(db: Db, userId: number, key: string, body: string): Reply {
  const id = `${userId}:${key}`;
  return db.transaction((tx) => {
    if (!tx.claim(id, body)) {
      const prior = tx.find(id)!;
      return prior.print === body ? prior.response! : { status: 422, order: 0 };
    }
    const response = { status: 201, order: tx.insertOrder(userId, body) };
    tx.saveResponse(id, response);
    return response;
  });
}
```

```ts wrong | Looks first and inserts afterward, in one transaction but without the unique check
function createOrder(db: Db, userId: number, key: string, body: string): Reply {
  const id = `${userId}:${key}`;
  return db.transaction((tx) => {
    const prior = tx.find(id);
    if (prior) return prior.print === body ? prior.response! : { status: 422, order: 0 };
    const response = { status: 201, order: tx.insertOrder(userId, body) };
    tx.claim(id, body);
    tx.saveResponse(id, response);
    return response;
  });
}
```

```ts wrong | Claims the key in its own transaction, before the order
function createOrder(db: Db, userId: number, key: string, body: string): Reply {
  const id = `${userId}:${key}`;
  const mine = db.transaction((tx) => tx.claim(id, body));
  if (!mine) {
    const prior = db.transaction((tx) => tx.find(id))!;
    return prior.print === body ? prior.response ?? { status: 409, order: 0 } : { status: 422, order: 0 };
  }
  return db.transaction((tx) => {
    const response = { status: 201, order: tx.insertOrder(userId, body) };
    tx.saveResponse(id, response);
    return response;
  });
}
```

```ts wrong | Does not keep the keys of different customers apart
function createOrder(db: Db, userId: number, key: string, body: string): Reply {
  return db.transaction((tx) => {
    if (!tx.claim(key, body)) {
      const prior = tx.find(key)!;
      return prior.print === body ? prior.response! : { status: 422, order: 0 };
    }
    const response = { status: 201, order: tx.insertOrder(userId, body) };
    tx.saveResponse(key, response);
    return response;
  });
}
```

hint: Start with `claim`. Its answer tells you who was first, and no other request can slip in between asking and saving.
hint: One transaction holds the key, the order and the response. A crash before the commit leaves none of them, so the retry starts clean.
hint: Combine the user and the key into one id, for example `42:7f3a`.
why: Both halves of the rule are visible in the failures: a key without an order makes the retry fail forever, and an order without a key makes it happen twice. The unique check does the rest, because it is the one step in which the database itself decides who came first.

## code | consumer | Survive duplicates and late messages
see: consumers

A consumer handles two kinds of messages. Write `handle(db, message, ack)`.

- `order.created` creates one shipment for the order, however often the message comes. Record the message's `id` with `tx.markProcessed(id)`, which returns `false` if the id was recorded before.
- `profile.changed` carries the user's full name and a `version`. Apply it only if the version is higher than the stored one. `tx.profile(userId)` returns the stored profile, or `undefined`.

Call `ack()` when the message is dealt with, which includes messages you skip. A message that was not acknowledged comes again.

```ts setup
class Crash extends Error {}
type Message =
  | { id: string; type: 'order.created'; orderId: number }
  | { id: string; type: 'profile.changed'; userId: number; name: string; version: number };
interface Profile { name: string; version: number }
interface Tx { markProcessed(id: string): boolean; createShipment(orderId: number): void; profile(userId: number): Profile | undefined; saveProfile(userId: number, p: Profile): void }
class Db {
  processed = new Set<string>();
  shipments: number[] = [];
  profiles = new Map<number, Profile>();
  crash: (what: string) => void = () => {};
  transaction(work: (tx: Tx) => void) {
    const ids: string[] = []; const ships: number[] = []; const profiles = new Map<number, Profile>();
    work({
      markProcessed: (id) => { if (this.processed.has(id) || ids.includes(id)) return false; ids.push(id); return true; },
      createShipment: (o) => { ships.push(o); },
      profile: (u) => profiles.get(u) ?? this.profiles.get(u),
      saveProfile: (u, p) => { profiles.set(u, p); },
    });
    this.crash('before a commit');
    ids.forEach((i) => this.processed.add(i)); this.shipments.push(...ships); profiles.forEach((p, u) => this.profiles.set(u, p));
    this.crash('after a commit');
  }
}
/** Delivers every message until it is acknowledged. The consumer dies at the given step. */
function deliver(db: Db, messages: Message[], handler: (db: Db, m: Message, ack: () => void) => void, crashAt = 0): string {
  let step = 0; let where = 'no crash';
  db.crash = (what) => { step += 1; if (step === crashAt) throw new Crash(what); };
  for (const m of messages) {
    let acked = false;
    for (let tries = 0; !acked; tries += 1) {
      if (tries > 20) throw new Error(`message ${m.id} was delivered 20 times and never acknowledged`);
      try { handler(db, m, () => { db.crash('before the acknowledgment'); acked = true; db.crash('after the acknowledgment'); }); } catch (e) {
        if (!(e instanceof Crash)) throw e;
        where = `crash ${e.message} of ${m.id}`;
      }
    }
  }
  return where;
}
```

```ts starter
function handle(db: Db, message: Message, ack: () => void) {
  ack();
  db.transaction((tx) => {
    if (message.type === 'order.created') tx.createShipment(message.orderId);
    else tx.saveProfile(message.userId, { name: message.name, version: message.version });
  });
}
```

```ts tests
const order: Message = { id: '4f1c', type: 'order.created', orderId: 5512 };
const other: Message = { id: '4f1d', type: 'order.created', orderId: 5513 };
const v6: Message = { id: 'p6', type: 'profile.changed', userId: 42, name: 'Ana B.', version: 6 };
const v7: Message = { id: 'p7', type: 'profile.changed', userId: 42, name: 'Ana Bell', version: 7 };
test('each order gets one shipment, however often its message comes', () => {
  const db = new Db();
  deliver(db, [order, order, other, order, other], handle);
  assert.deepEqual([...db.shipments].sort(), [5512, 5513]);
});
test('no shipment is lost or doubled, wherever the consumer dies', () => {
  for (let at = 1; at <= 10; at += 1) {
    const db = new Db();
    const where = deliver(db, [order, other], handle, at);
    assert.deepEqual([...db.shipments].sort(), [5512, 5513], where);
  }
});
test('an old name that arrives late does not replace the new one', () => {
  const db = new Db();
  deliver(db, [v7, v6], handle);
  assert.deepEqual(db.profiles.get(42), { name: 'Ana Bell', version: 7 });
});
test('names arriving in order are applied, and a repeat changes nothing', () => {
  const db = new Db();
  deliver(db, [v6, v6, v7, v6, v7], handle);
  assert.deepEqual(db.profiles.get(42), { name: 'Ana Bell', version: 7 });
});
```

```ts solution
function handle(db: Db, message: Message, ack: () => void) {
  db.transaction((tx) => {
    if (message.type === 'order.created') {
      if (tx.markProcessed(message.id)) tx.createShipment(message.orderId);
    } else if (message.version > (tx.profile(message.userId)?.version ?? 0)) {
      tx.saveProfile(message.userId, { name: message.name, version: message.version });
    }
  });
  ack();
}
```

```ts wrong | Records the message in one transaction and ships in another
function handle(db: Db, message: Message, ack: () => void) {
  let fresh = false;
  db.transaction((tx) => { fresh = tx.markProcessed(message.id); });
  if (fresh) db.transaction((tx) => {
    if (message.type === 'order.created') tx.createShipment(message.orderId);
    else if (message.version > (tx.profile(message.userId)?.version ?? 0)) tx.saveProfile(message.userId, { name: message.name, version: message.version });
  });
  ack();
}
```

```ts wrong | Removes duplicates by id and forgets that messages can arrive out of order
function handle(db: Db, message: Message, ack: () => void) {
  db.transaction((tx) => {
    if (!tx.markProcessed(message.id)) return;
    if (message.type === 'order.created') tx.createShipment(message.orderId);
    else tx.saveProfile(message.userId, { name: message.name, version: message.version });
  });
  ack();
}
```

```ts wrong | Skips a duplicate without acknowledging it
function handle(db: Db, message: Message, ack: () => void) {
  let done = false;
  db.transaction((tx) => {
    if (message.type === 'order.created') {
      if (!tx.markProcessed(message.id)) return;
      tx.createShipment(message.orderId);
      done = true;
    } else {
      if (message.version > (tx.profile(message.userId)?.version ?? 0)) tx.saveProfile(message.userId, { name: message.name, version: message.version });
      done = true;
    }
  });
  if (done) ack();
}
```

hint: Work first, acknowledge last. If the consumer dies in between, the message comes again and must find a record of itself.
hint: The record and the shipment belong in one transaction.
hint: The profile needs no list of ids. A duplicate has an equal version and a late message a lower one, so one comparison removes both.
why: The version check stores one number per profile. The list of ids grows with every message and has to be cleaned up some day. That is why messages that carry the full new state and a version are the better design whenever you can choose.

## code | charge | Charge a card that is outside your transaction
see: keys

The payment provider is another company, so no transaction covers both it and your database. Write `pay(db, provider, key, cents)`. It returns the provider's charge id, and it may be called again with the same key after any crash.

- `db.start(key)` and `db.finish(key, chargeId)` each commit at once. `db.read(key)` returns `{ chargeId: string | null }`, or `undefined` for a key it has never seen.
- `provider.charge(key, cents)` charges the card every time it is called. This provider stores your key as a reference and does **not** remove duplicates.
- `provider.find(key)` returns the charge id for that reference, or `null`. It is slow, so call it only when a charge may already exist.

```ts setup
class Crash extends Error {}
class World {
  step = 0;
  crashAt = 0;
  tick(what: string) { this.step += 1; if (this.step === this.crashAt) throw new Crash(what); }
}
class PaymentDb {
  private rows = new Map<string, { chargeId: string | null }>();
  constructor(private world: World) {}
  read(key: string) { const row = this.rows.get(key); return row && { ...row }; }
  start(key: string) { this.world.tick('before saving "started"'); this.rows.set(key, { chargeId: null }); this.world.tick('after saving "started"'); }
  finish(key: string, chargeId: string) { this.world.tick('before saving the outcome'); this.rows.set(key, { chargeId }); this.world.tick('after saving the outcome'); }
}
class Provider {
  charges: { id: string; key: string; cents: number }[] = [];
  finds = 0;
  constructor(private world: World) {}
  charge(key: string, cents: number): string {
    this.world.tick('before the card was charged');
    const id = `ch_${this.charges.length + 1}`;
    this.charges.push({ id, key, cents });
    this.world.tick('after the card was charged');
    return id;
  }
  find(key: string): string | null { this.finds += 1; return this.charges.find((c) => c.key === key)?.id ?? null; }
}
```

```ts starter
function pay(db: PaymentDb, provider: Provider, key: string, cents: number): string {
  const chargeId = provider.charge(key, cents);
  db.finish(key, chargeId);
  return chargeId;
}
```

```ts tests
const shop = (crashAt = 0) => {
  const world = new World();
  world.crashAt = crashAt;
  return { world, db: new PaymentDb(world), provider: new Provider(world) };
};
test('one payment is one charge, and a repeat returns the same id', () => {
  const { db, provider } = shop();
  const id = pay(db, provider, 'order-5512', 4200);
  assert.equal(pay(db, provider, 'order-5512', 4200), id);
  assert.equal(provider.charges.length, 1, 'charges');
  assert.equal(provider.charges[0].cents, 4200);
});
test('wherever it dies, the card is charged exactly once', () => {
  for (let at = 1; at <= 8; at += 1) {
    const { world, db, provider } = shop(at);
    let where = 'no crash';
    try { pay(db, provider, 'order-5512', 4200); } catch (e) { if (!(e instanceof Crash)) throw e; where = `crash ${e.message}`; }
    world.crashAt = 0;
    const id = pay(db, provider, 'order-5512', 4200);
    assert.equal(provider.charges.length, 1, `${where}: charges after the retry`);
    assert.equal(id, provider.charges[0].id, `${where}: the id that was returned`);
  }
});
test('an ordinary payment does not make the slow call', () => {
  const { db, provider } = shop();
  pay(db, provider, 'order-1', 100);
  pay(db, provider, 'order-1', 100);
  pay(db, provider, 'order-2', 100);
  assert.equal(provider.finds, 0, 'calls to find()');
});
```

```ts solution
function pay(db: PaymentDb, provider: Provider, key: string, cents: number): string {
  const row = db.read(key);
  if (row?.chargeId) return row.chargeId;
  if (!row) db.start(key);
  const earlier = row ? provider.find(key) : null;
  const chargeId = earlier ?? provider.charge(key, cents);
  db.finish(key, chargeId);
  return chargeId;
}
```

```ts wrong | Finds "started" and assumes the charge never happened
function pay(db: PaymentDb, provider: Provider, key: string, cents: number): string {
  const row = db.read(key);
  if (row?.chargeId) return row.chargeId;
  if (!row) db.start(key);
  const chargeId = provider.charge(key, cents);
  db.finish(key, chargeId);
  return chargeId;
}
```

```ts wrong | Never writes "started", so a crash leaves no trace
function pay(db: PaymentDb, provider: Provider, key: string, cents: number): string {
  const row = db.read(key);
  if (row?.chargeId) return row.chargeId;
  const chargeId = provider.charge(key, cents);
  db.finish(key, chargeId);
  return chargeId;
}
```

hint: There are three states: never seen, started without an outcome, and finished. Decide what each one means before you write code.
hint: "Started" does not say whether the charge happened. Only the provider knows, so ask it.
hint: Save "started" before the charge. Saved afterward, it would be missing exactly when you need it.
why: "Started" turns an invisible risk into a visible question. If your provider removes duplicates by key, as Stripe does, you can send the same key again and skip the search. The saved state is still what tells you that somebody has to ask.
