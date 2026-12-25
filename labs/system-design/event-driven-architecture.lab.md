---
title: Run a wallet and an order flow on events
minutes: 40
goal: Write an event a consumer can use without calling back, build the check a schema registry makes, stop two withdrawals from overdrawing a wallet, and find the order that was paid and never shipped.
---
The photo app is moving to events. Each task is a point where such a system goes wrong without an error: a consumer that dies with its publisher, a schema change that breaks someone else's service, two commands decided on the same balance, and a step that never happens.

## text | envelope | Write an event nobody has to call back about
see: envelope

The search indexer receives the thin event below, calls the photo service for the details, and stops working whenever that service is down. Replace the event with one that carries its state. Write JSON in the CloudEvents envelope, with the business content in `data`.

These are the facts. Ana (user 42, ana@example.com) changed her own photo 871 at 09:14:03 UTC on 10 October 2026. The broker received the event 40 seconds later. The caption is now "Sunrise" and the tags are `sea` and `dawn`. It is the seventh version of this photo. The publisher is `/photo-service`. In `data`, use the names of the chapter's example: `photoId`, `ownerId`, `caption` and `version`, and add `tags`.

Put a schema version at the end of `type`. Events live for years, so refer to a person by ID only.

```json starter
{ "type": "photo.updated", "photoId": 871 }
```

```ts tests
const event = JSON.parse(answer);
test('the envelope names the event: specversion, id, source and type', () => {
  assert.equal(event.specversion, '1.0', 'specversion');
  assert.ok(typeof event.id === 'string' && event.id.length > 0, 'id is missing: consumers remove duplicates by it');
  assert.equal(event.source, '/photo-service', 'source');
});
test('the type is a fact in the past tense and ends with a schema version', () => {
  assert.match(event.type ?? '', /updated\.v\d+$/i);
});
test('time is when it happened, not when the broker got it', () => {
  assert.equal(new Date(event.time ?? 'missing').getTime(), Date.UTC(2026, 9, 10, 9, 14, 3), 'time, as milliseconds');
});
test('data holds all that the indexer needs, so it never calls back', () => {
  const d = event.data ?? {};
  assert.equal(d.photoId, 871, 'data.photoId');
  assert.equal(d.caption, 'Sunrise', 'data.caption');
  assert.deepEqual([...(d.tags ?? [])].sort(), ['dawn', 'sea'], 'data.tags');
  assert.equal(d.ownerId, 42, 'data.ownerId');
});
test('data carries the version of the photo, so a late event can be ignored', () => {
  assert.equal(event.data?.version, 7, 'data.version');
});
test('no personal data is stored in a log that never forgets', () => {
  assert.ok(!/\bana\b|@/i.test(answer), 'a name or an email address is in the event');
});
```

```json solution
{
  "specversion": "1.0",
  "id": "0199c2f4-7a10-7c3e-9d2b-5f1e8a4b6c70",
  "source": "/photo-service",
  "type": "com.example.photo.updated.v1",
  "subject": "photos/871",
  "time": "2026-10-10T09:14:03Z",
  "datacontenttype": "application/json",
  "data": { "photoId": 871, "ownerId": 42, "caption": "Sunrise", "tags": ["sea", "dawn"], "version": 7 }
}
```

```json wrong | Puts an envelope around the thin event, so the indexer still has to call back
{
  "specversion": "1.0", "id": "a1", "source": "/photo-service", "type": "com.example.photo.updated.v1",
  "time": "2026-10-10T09:14:03Z", "data": { "photoId": 871, "version": 7 }
}
```

```json wrong | Uses the time at which the broker received the event
{
  "specversion": "1.0", "id": "a1", "source": "/photo-service", "type": "com.example.photo.updated.v1",
  "time": "2026-10-10T09:14:43Z", "data": { "photoId": 871, "ownerId": 42, "caption": "Sunrise", "tags": ["sea", "dawn"], "version": 7 }
}
```

hint: The envelope holds `specversion`, `id`, `source`, `type` and `time`. Everything about the photo goes in `data`.
hint: Two different versions appear: the version of the schema, in `type`, and the version of the photo, in `data`.
why: The indexer now survives an outage of the photo service, because every field it needs has already arrived. The price is a copy that lags, and the photo's version is what lets the copy ignore anything older than it already has.

## code | registry | Build the check a schema registry makes
see: versioning

Five teams consume `photo.uploaded`. Write `check(before, after)`, which compares two versions of its schema and returns `{ backward, forward }`.

- `backward` is true when new consumers can read old events.
- `forward` is true when old consumers can read new events.

A schema maps a field name to `{ type, required }`. A reader fails when a field it requires may be absent, or when a field that it knows has another type. It ignores fields it does not know. A field with `required: false` may be absent from an event.

```ts setup
type Field = { type: 'string' | 'number' | 'list'; required: boolean };
type Schema = Record<string, Field>;
```

```ts starter
function check(before: Schema, after: Schema): { backward: boolean; forward: boolean } {
  // Allows everything, which is what having no registry means.
  return { backward: true, forward: true };
}
```

```ts tests
const id: Field = { type: 'number', required: true };
const v1: Schema = { photoId: id, caption: { type: 'string', required: false } };
test('no change is compatible both ways', () => {
  assert.deepEqual(check(v1, v1), { backward: true, forward: true });
});
test('adding an optional field is safe both ways', () => {
  assert.deepEqual(check(v1, { ...v1, tags: { type: 'list', required: false } }), { backward: true, forward: true });
});
test('adding a required field breaks new consumers, which cannot read the old events', () => {
  assert.deepEqual(check(v1, { ...v1, ownerId: id }), { backward: false, forward: true });
});
test('removing a required field breaks old consumers, which still need it', () => {
  assert.deepEqual(check({ ...v1, ownerId: id }, v1), { backward: true, forward: false });
});
test('making an optional field required is not safe: old events may lack it', () => {
  assert.deepEqual(check(v1, { ...v1, caption: { type: 'string', required: true } }), { backward: false, forward: true });
});
test('changing a type breaks both directions, even for an optional field', () => {
  assert.deepEqual(check(v1, { ...v1, caption: { type: 'list', required: false } }), { backward: false, forward: false });
});
test('a rename is a removal and an addition', () => {
  assert.deepEqual(check({ photoId: id }, { id }), { backward: false, forward: false });
});
```

```ts solution
function canRead(reader: Schema, writer: Schema): boolean {
  return Object.entries(reader).every(([name, field]) => {
    const written = writer[name];
    if (field.required && !written?.required) return false;
    return !written || written.type === field.type;
  });
}
function check(before: Schema, after: Schema): { backward: boolean; forward: boolean } {
  return { backward: canRead(after, before), forward: canRead(before, after) };
}
```

```ts wrong | Mixes up the two directions
function canRead(reader: Schema, writer: Schema): boolean {
  return Object.entries(reader).every(([name, f]) => (!f.required || !!writer[name]?.required) && (!writer[name] || writer[name].type === f.type));
}
function check(before: Schema, after: Schema): { backward: boolean; forward: boolean } {
  return { backward: canRead(before, after), forward: canRead(after, before) };
}
```

```ts wrong | Looks only at added and removed fields, so a change of type or of required slips through
function check(before: Schema, after: Schema): { backward: boolean; forward: boolean } {
  const added = Object.keys(after).filter((k) => !(k in before) && after[k].required);
  const removed = Object.keys(before).filter((k) => !(k in after) && before[k].required);
  return { backward: added.length === 0, forward: removed.length === 0 };
}
```

hint: Both answers come from one question asked twice: can a consumer that knows schema R read an event written with schema W?
hint: Backward compatibility means that the consumer has the new schema and the event has the old one.
why: The registry runs this check before an event is published. Without it, the first sign of the mistake is a consumer owned by another team failing in production, and the events that broke it stay in the log.

## code | withdraw | Stop two withdrawals from overdrawing a wallet
see: event-sourcing

The wallet stores events and nothing else. Finish `withdraw(store, walletId, amount)`. It replays the stream, decides, and appends one `Withdrawn` event on condition that the stream has not grown. If the balance is too low, it throws `insufficient funds`.

When `append` throws `concurrent update`, another command got in first. Make a fresh decision and try again. After five failed attempts, let the error out. In the tests, a rival withdrawal lands between your read and your append.

```ts setup
type WalletEvent = { type: 'Deposited' | 'Withdrawn'; amount: number };
class EventStore {
  private streams = new Map<string, WalletEvent[]>();
  rivals: (() => void)[] = [];                 // each one runs just before one append
  read(id: string): WalletEvent[] { return [...(this.streams.get(id) ?? [])]; }
  append(id: string, expectedVersion: number, events: WalletEvent[]): void {
    this.rivals.shift()?.();
    if (this.read(id).length !== expectedVersion) throw new Error('concurrent update: reload and retry');
    this.push(id, ...events);
  }
  push(id: string, ...events: WalletEvent[]): void { this.streams.set(id, [...this.read(id), ...events]); }
}
function balanceOf(events: WalletEvent[]): number {
  return events.reduce((sum, e) => sum + (e.type === 'Deposited' ? e.amount : -e.amount), 0);
}
```

```ts starter
function withdraw(store: EventStore, walletId: string, amount: number): void {
  const history = store.read(walletId);
  if (amount > balanceOf(history)) throw new Error('insufficient funds');
  store.append(walletId, history.length, [{ type: 'Withdrawn', amount }]);
}
```

```ts tests
function wallet(...rivalAmounts: number[]) {
  const store = new EventStore();
  store.push('w42', { type: 'Deposited', amount: 100 });
  store.rivals = rivalAmounts.map((amount) => () => store.push('w42', { type: 'Withdrawn', amount }));
  return store;
}
const balance = (s: EventStore) => balanceOf(s.read('w42'));
test('a withdrawal with no rival is one new event', () => {
  const s = wallet();
  withdraw(s, 'w42', 30);
  assert.deepEqual(s.read('w42'), [{ type: 'Deposited', amount: 100 }, { type: 'Withdrawn', amount: 30 }]);
});
test('the whole balance can be withdrawn', () => {
  const s = wallet();
  withdraw(s, 'w42', 100);
  assert.equal(balance(s), 0);
});
test('more than the balance is refused, and nothing is stored', () => {
  const s = wallet();
  assert.throws(() => withdraw(s, 'w42', 101), /insufficient funds/);
  assert.equal(s.read('w42').length, 1);
});
test('a small rival withdrawal does not make yours fail', () => {
  const s = wallet(10);
  withdraw(s, 'w42', 30);
  assert.equal(balance(s), 60);
});
test('two withdrawals of 60 from 100: the second is refused, not overdrawn', () => {
  const s = wallet(60);
  assert.throws(() => withdraw(s, 'w42', 60), /insufficient funds/, 'the wallet was overdrawn, or the wrong error came out');
  assert.equal(balance(s), 40);
});
test('three rivals in a row are survived', () => {
  const s = wallet(1, 1, 1);
  withdraw(s, 'w42', 30);
  assert.equal(balance(s), 67);
});
test('after five failed attempts the error is passed on', () => {
  const s = wallet(1, 1, 1, 1, 1, 1, 1, 1);
  assert.throws(() => withdraw(s, 'w42', 30), /concurrent update/);
  assert.equal(balance(s), 95, 'balance after five rivals and no withdrawal of yours');
});
```

```ts solution
function withdraw(store: EventStore, walletId: string, amount: number): void {
  for (let attempt = 1; ; attempt += 1) {
    const history = store.read(walletId);
    if (amount > balanceOf(history)) throw new Error('insufficient funds');
    try {
      store.append(walletId, history.length, [{ type: 'Withdrawn', amount }]);
      return;
    } catch (error) {
      if (attempt === 5) throw error;
    }
  }
}
```

```ts wrong | Repeats the append and not the decision, so the wallet goes below zero
function withdraw(store: EventStore, walletId: string, amount: number): void {
  if (amount > balanceOf(store.read(walletId))) throw new Error('insufficient funds');
  for (let attempt = 1; ; attempt += 1) {
    const version = store.read(walletId).length;
    try { store.append(walletId, version, [{ type: 'Withdrawn', amount }]); return; } catch (e) { if (attempt === 5) throw e; }
  }
}
```

```ts wrong | Swallows the conflict, so the money never leaves and nobody is told
function withdraw(store: EventStore, walletId: string, amount: number): void {
  const history = store.read(walletId);
  if (amount > balanceOf(history)) throw new Error('insufficient funds');
  try { store.append(walletId, history.length, [{ type: 'Withdrawn', amount }]); } catch { /* someone else was first */ }
}
```

```ts wrong | Refuses to empty the wallet
function withdraw(store: EventStore, walletId: string, amount: number): void {
  for (let attempt = 1; ; attempt++) {
    const history = store.read(walletId);
    if (amount >= balanceOf(history)) throw new Error('insufficient funds');
    try { store.append(walletId, history.length, [{ type: 'Withdrawn', amount }]); return; }
    catch (e) { if (attempt === 5) throw e; }
  }
}
```

hint: Put the read, the balance check and the append inside one loop.
hint: The event was decided from an old stream. After a conflict it may be wrong, so throw it away and decide again.
why: The expected version turns "nobody has changed this since I looked" into a condition that the store checks. It only protects the rule if the retry repeats the whole decision. Retrying just the append is a common bug, and it passes every test that has a single user.

## code | trace | Find the order that was paid and never shipped
see: tracing

No service owns the order flow, so nothing notices a missing step. Write two functions over the event log. Events arrive in any order, and some arrive twice.

- `flow(events, correlationId)` returns the events of one flow, each once, with every event after the event that caused it.
- `stuck(events, now)` returns the correlation IDs that have a `payment.captured` at least one hour old and no `shipment.created` caused by it.

```ts setup
interface Event { id: string; type: string; correlationId: string; causationId: string | null; at: number }
const HOUR = 3_600_000;
```

```ts starter
function flow(events: Event[], correlationId: string): Event[] {
  return events.filter((e) => e.correlationId === correlationId);
}
function stuck(events: Event[], now: number): string[] {
  return [];
}
```

```ts tests
const ev = (id: string, type: string, correlationId: string, causationId: string | null, at = 0): Event => ({ id, type, correlationId, causationId, at });
const log = [
  ev('e3', 'shipment.created', '4bf9', 'e2', 900), ev('e2', 'payment.captured', '4bf9', 'e1', 500), ev('e4', 'receipt.sent', '4bf9', 'e2', 100),
  ev('e1', 'order.placed', '4bf9', null, 700), ev('e2', 'payment.captured', '4bf9', 'e1', 500),
  ev('f1', 'order.placed', '77aa', null, 0), ev('f2', 'payment.captured', '77aa', 'f1', 1000),
];
test('flow keeps one flow and drops the duplicate delivery', () => {
  assert.deepEqual(flow(log, '4bf9').map((e) => e.id).sort(), ['e1', 'e2', 'e3', 'e4']);
});
test('flow puts every cause before its effect, whatever the clocks say', () => {
  const ids = flow(log, '4bf9').map((e) => e.id);
  assert.equal(ids[0], 'e1', 'the first event of the flow');
  assert.ok(ids.indexOf('e2') < ids.indexOf('e3') && ids.indexOf('e2') < ids.indexOf('e4'), `order was ${ids.join(', ')}`);
});
test('the first event may name a cause that is not in the log, such as the HTTP request', () => {
  const fromRequest = [ev('h2', 'payment.captured', '99cc', 'h1'), ev('h1', 'order.placed', '99cc', 'request-7')];
  assert.deepEqual(flow(fromRequest, '99cc').map((e) => e.id), ['h1', 'h2']);
});
test('stuck finds the order that was paid an hour ago and not shipped', () => {
  assert.deepEqual(stuck(log, 1000 + HOUR), ['77aa']);
});
test('a payment that is not yet an hour old is not stuck', () => {
  assert.deepEqual(stuck(log, 999 + HOUR), []);
});
test('an order with two payments is stuck if one of them led to nothing', () => {
  const two = [...log, ev('e9', 'payment.captured', '4bf9', 'e1', 600)];
  assert.deepEqual(stuck(two, 5 * HOUR).sort(), ['4bf9', '77aa']);
});
test('each stuck order is named once, even if its payment was delivered twice', () => {
  assert.deepEqual(stuck([...log, log[6]], 5 * HOUR), ['77aa']);
});
test('another effect of the payment, such as a receipt, is not a shipment', () => {
  const paid = [ev('g1', 'order.placed', '88bb', null, 0), ev('g2', 'payment.captured', '88bb', 'g1', 0), ev('g3', 'receipt.sent', '88bb', 'g2', 10)];
  assert.deepEqual(stuck(paid, 2 * HOUR), ['88bb']);
});
```

```ts solution
function flow(events: Event[], correlationId: string): Event[] {
  const left = new Map(events.filter((e) => e.correlationId === correlationId).map((e) => [e.id, e]));
  const out: Event[] = [];
  while (left.size > 0) {
    const ready = [...left.values()].filter((e) => !e.causationId || !left.has(e.causationId));
    if (ready.length === 0) throw new Error('the causation IDs form a loop');
    for (const e of ready) { out.push(e); left.delete(e.id); }
  }
  return out;
}
function stuck(events: Event[], now: number): string[] {
  const shipped = new Set(events.filter((e) => e.type === 'shipment.created').map((e) => e.causationId));
  const waiting = events.filter((e) => e.type === 'payment.captured' && now - e.at >= HOUR && !shipped.has(e.id));
  return [...new Set(waiting.map((e) => e.correlationId))];
}
```

```ts wrong | Sorts by time, although the clocks of different services disagree
function flow(events: Event[], correlationId: string): Event[] {
  const once = new Map(events.filter((e) => e.correlationId === correlationId).map((e) => [e.id, e]));
  return [...once.values()].sort((a, b) => a.at - b.at);
}
function stuck(events: Event[], now: number): string[] {
  const shipped = new Set(events.filter((e) => e.type === 'shipment.created').map((e) => e.causationId));
  return [...new Set(events.filter((e) => e.type === 'payment.captured' && now - e.at >= HOUR && !shipped.has(e.id)).map((e) => e.correlationId))];
}
```

```ts wrong | Accepts any shipment in the same flow, so a second payment that led nowhere stays hidden
function flow(events: Event[], correlationId: string): Event[] {
  const mine = new Map(events.filter((e) => e.correlationId === correlationId).map((e) => [e.id, e]));
  const out: Event[] = [];
  const visit = (e: Event) => { if (out.includes(e)) return; const c = e.causationId && mine.get(e.causationId); if (c) visit(c); out.push(e); };
  mine.forEach(visit);
  return out;
}
function stuck(events: Event[], now: number): string[] {
  const shipped = new Set(events.filter((e) => e.type === 'shipment.created').map((e) => e.correlationId));
  return [...new Set(events.filter((e) => e.type === 'payment.captured' && now - e.at >= HOUR && !shipped.has(e.correlationId)).map((e) => e.correlationId))];
}
```

```ts wrong | Starts only from events without a cause, so a flow that began with a request comes out empty
function flow(events: Event[], correlationId: string): Event[] {
  const mine = [...new Map(events.filter((e) => e.correlationId === correlationId).map((e) => [e.id, e])).values()]; const out: Event[] = [];
  const add = (id: string | null) => { for (const e of mine) if (e.causationId === id) { out.push(e); add(e.id); } };
  add(null); return out;
}
function stuck(events: Event[], now: number): string[] {
  const shipped = new Set(events.filter((e) => e.type === 'shipment.created').map((e) => e.causationId));
  return [...new Set(events.filter((e) => e.type === 'payment.captured' && now - e.at >= HOUR && !shipped.has(e.id)).map((e) => e.correlationId))];
}
```

hint: A `Map` keyed by event ID removes the duplicates.
hint: For the order, repeat this step: take out every event whose cause is not among the events that are still left.
hint: For `stuck`, collect the causation IDs of all shipments first. A payment is fine if its own ID is in that set.
why: You have written the watcher that choreography lacks. It works only because every event carried both IDs. It also shows the limit of the design: something outside the flow must know that a shipment was expected. When a process has to complete, give it an owner, such as a workflow engine, that knows this from the start.
