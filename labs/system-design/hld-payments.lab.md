---
title: Capture once, even when answers get lost
minutes: 40
goal: Repair a capture request, retry it safely without ever calling a timeout a failure, survive unruly webhooks, and split an order to the cent.
---
Order o-5521 has shipped and its 100.00 euros is waiting to be captured. Everything between your service and the provider can lose a message.

## text | request | Repair the capture request
see: api

An order service wrote this request. Fix it so that any retry, from any process, after any crash, is recognized as the same capture. Amounts in this API are integers in cents, and the key for a step is made from the step's short name (`cap`) and the order.

```http starter
POST /v1/payments/pmt_8c1f/capture HTTP/1.1
Idempotency-Key: 9b2e41d0-attempt-1
Content-Type: application/json

{ "amount": 100.00, "currency": "EUR" }
```

```ts tests
const key = () => /^Idempotency-Key:[ \t]*(.*?)[ \t]*$/mi.exec(answer)?.[1];
const bodyText = () => answer.slice(answer.indexOf('{'));
test('it is still the capture of this payment', () => {
  assert.match(answer, /^POST \/v1\/payments\/pmt_8c1f\/capture\b/);
});
test('the key comes from the intent: the step and the order', () => {
  assert.equal(key(), 'cap-o-5521', 'nothing about the attempt, the time or a random number belongs in it');
});
test('the amount is 100 euros as a whole number of cents', () => {
  assert.match(bodyText(), /"amount"\s*:\s*10000\s*[,}]/);
  assert.equal(JSON.parse(bodyText()).currency, 'EUR');
});
```

```http solution
POST /v1/payments/pmt_8c1f/capture HTTP/1.1
Idempotency-Key: cap-o-5521
Content-Type: application/json

{ "amount": 10000, "currency": "EUR" }
```

```http wrong | A new random key for each request
POST /v1/payments/pmt_8c1f/capture HTTP/1.1
Idempotency-Key: 3f0c9a52-77d1-4a43-9d0e-1b6a2c9e5f10
Content-Type: application/json

{ "amount": 10000, "currency": "EUR" }
```

```http wrong | Sends euros as a decimal
POST /v1/payments/pmt_8c1f/capture HTTP/1.1
Idempotency-Key: cap-o-5521
Content-Type: application/json

{ "amount": 100.00, "currency": "EUR" }
```

hint: What stays the same when the order service restarts and tries again?
why: A key made per attempt never matches, so it protects nothing. Floats drift: a million payments of 0.10 summed to 100,000.00000133 in the chapter's test.

## code | capture | Retry without guessing
see: idempotency

Write `capture(provider, order, amount)`. Try the provider up to 3 times. It either answers `'captured'` or `'declined'`, or throws a `Timeout`, which says nothing about what happened. Return `'captured'`, `'failed'` (only when the provider said it declined) or `'unknown'`.

```ts setup
class Timeout extends Error {}
type Provider = { capture(key: string, amount: number): 'captured' | 'declined' };
// Each script entry is what happens to one call: the answer arrives, the request is lost, or the answer is lost.
function makeProvider(script: ('ok' | 'lost-request' | 'lost-answer')[], answer: 'captured' | 'declined' = 'captured') {
  const saved = new Map<string, 'captured' | 'declined'>();
  let charges = 0;
  return {
    charges: () => charges,
    capture(key: string, amount: number) {
      const fate = script.shift() ?? 'ok';
      if (fate === 'lost-request') throw new Timeout();
      if (!saved.has(key)) { saved.set(key, answer); if (answer === 'captured') charges += 1; }
      if (fate === 'lost-answer') throw new Timeout();
      return saved.get(key) as 'captured' | 'declined';
    },
  };
}
```

```ts starter
function capture(provider: Provider, order: string, amount: number): 'captured' | 'failed' | 'unknown' {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const result = provider.capture(`cap-${order}-${attempt}`, amount);
      return result === 'captured' ? 'captured' : 'failed';
    } catch {
      // try again
    }
  }
  return 'failed';
}
```

```ts tests
test('a lost answer charges the card once', () => {
  const p = makeProvider(['lost-answer', 'ok']);
  assert.equal(capture(p, 'o-5521', 10000), 'captured');
  assert.equal(p.charges(), 1, 'each extra charge is a customer charged twice');
});
test('three timeouts mean unknown, not failed', () => {
  const p = makeProvider(['lost-answer', 'lost-answer', 'lost-answer']);
  assert.equal(capture(p, 'o-5521', 10000), 'unknown', 'the card was charged here: saying "failed" invites the customer to pay again');
});
test('a decline is a failure', () => {
  assert.equal(capture(makeProvider(['ok'], 'declined'), 'o-1', 10000), 'failed');
});
test('two orders are two captures', () => {
  const p = makeProvider([]);
  capture(p, 'o-1', 10000);
  capture(p, 'o-2', 10000);
  assert.equal(p.charges(), 2);
});
test('it stops after three tries', () => {
  const p = makeProvider(['lost-request', 'lost-request', 'lost-request', 'ok']);
  assert.equal(capture(p, 'o-5521', 10000), 'unknown');
  assert.equal(p.charges(), 0);
});
```

```ts solution
function capture(provider: Provider, order: string, amount: number): 'captured' | 'failed' | 'unknown' {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return provider.capture(`cap-${order}`, amount) === 'captured' ? 'captured' : 'failed';
    } catch (error) {
      if (!(error instanceof Timeout)) throw error;
    }
  }
  return 'unknown';
}
```

```ts wrong | One key, but a timeout still becomes a failure
function capture(provider: Provider, order: string, amount: number): 'captured' | 'failed' | 'unknown' {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return provider.capture(`cap-${order}`, amount) === 'captured' ? 'captured' : 'failed';
    } catch {}
  }
  return 'failed';
}
```

hint: The key must not change between attempts.
hint: After the loop, what do you actually know?
why: An unknown payment is settled later by the webhook or a status query with the same key. A wrong "failed" cannot be taken back once the customer has paid twice.

## code | webhooks | Take webhooks in any order, any number of times
see: failures

Write `receive(state, event)` for the payment inbox. A payment only moves forward: `created` → `authorized` → `captured`. Rules:

- An event id seen before changes nothing.
- An event for a payment not stored yet is kept: add it to `state.waiting`.
- An event that would move a payment backward or nowhere is recorded as seen and changes nothing.
- `create(state, id)` stores a new payment and then applies everything that was waiting for it. Write it too.

```ts setup
type Status = 'created' | 'authorized' | 'captured';
type Evt = { id: string; payment: string; type: 'authorized' | 'captured' };
type State = { payments: Map<string, Status>; seen: Set<string>; waiting: Evt[] };
const empty = (): State => ({ payments: new Map(), seen: new Set(), waiting: [] });
```

```ts starter
function receive(state: State, event: Evt): void {
  state.payments.set(event.payment, event.type);
}

function create(state: State, id: string): void {
  state.payments.set(id, 'created');
}
```

```ts tests
test('events move a stored payment forward', () => {
  const s = empty();
  create(s, 'p');
  receive(s, { id: 'e1', payment: 'p', type: 'authorized' });
  assert.equal(s.payments.get('p'), 'authorized');
});
test('a late "authorized" does not undo "captured"', () => {
  const s = empty();
  create(s, 'p');
  receive(s, { id: 'e2', payment: 'p', type: 'captured' });
  receive(s, { id: 'e1', payment: 'p', type: 'authorized' });
  assert.equal(s.payments.get('p'), 'captured');
});
test('an early event is kept, not dropped, and applied on create', () => {
  const s = empty();
  receive(s, { id: 'e1', payment: 'p', type: 'authorized' });
  assert.equal(s.payments.has('p'), false, 'a webhook must not invent a payment');
  assert.equal(s.waiting.length, 1);
  create(s, 'p');
  assert.equal(s.payments.get('p'), 'authorized');
  assert.equal(s.waiting.length, 0);
});
test('a repeated early event waits only once', () => {
  const s = empty();
  receive(s, { id: 'e1', payment: 'p', type: 'authorized' });
  receive(s, { id: 'e1', payment: 'p', type: 'authorized' });
  assert.equal(s.waiting.length, 1);
});
test('early events in the wrong order do not move the payment back', () => {
  const state = empty();
  receive(state, { id: 'e2', payment: 'p9', type: 'captured' });
  receive(state, { id: 'e1', payment: 'p9', type: 'authorized' });
  create(state, 'p9');
  assert.equal(state.payments.get('p9'), 'captured', 'the waiting events follow the same forward-only rule');
  assert.equal(state.waiting.length, 0);
});
test('creating one payment does not touch the events of another', () => {
  const s = empty();
  receive(s, { id: 'e1', payment: 'p1', type: 'authorized' });
  receive(s, { id: 'e2', payment: 'p2', type: 'captured' });
  create(s, 'p1');
  assert.equal(s.payments.has('p2'), false, 'p2 was never created');
  assert.deepEqual(s.waiting.map((e) => e.id), ['e2']);
});
```

```ts solution
const order: Status[] = ['created', 'authorized', 'captured'];

function apply(state: State, event: Evt): void {
  const now = state.payments.get(event.payment) as Status;
  if (order.indexOf(event.type) > order.indexOf(now)) state.payments.set(event.payment, event.type);
}

function receive(state: State, event: Evt): void {
  if (state.seen.has(event.id)) return;
  state.seen.add(event.id);
  if (state.payments.has(event.payment)) apply(state, event);
  else state.waiting.push(event);
}

function create(state: State, id: string): void {
  state.payments.set(id, 'created');
  for (const e of state.waiting.filter((w) => w.payment === id)) apply(state, e);
  state.waiting = state.waiting.filter((w) => w.payment !== id);
}
```

```ts wrong | Lets the last event to arrive win
function receive(state: State, event: Evt): void {
  if (state.seen.has(event.id)) return;
  state.seen.add(event.id);
  if (state.payments.has(event.payment)) state.payments.set(event.payment, event.type);
  else state.waiting.push(event);
}
function create(state: State, id: string): void {
  state.payments.set(id, 'created');
  for (const e of state.waiting.filter((w) => w.payment === id)) state.payments.set(id, e.type);
  state.waiting = state.waiting.filter((w) => w.payment !== id);
}
```

```ts wrong | Applies waiting events in arrival order, even backward
const rank = { created: 0, authorized: 1, captured: 2 } as const;

function receive(state: State, event: Evt): void {
  if (state.seen.has(event.id)) return;
  state.seen.add(event.id);
  const now = state.payments.get(event.payment);
  if (now === undefined) state.waiting.push(event);
  else if (rank[event.type] > rank[now]) state.payments.set(event.payment, event.type);
}

function create(state: State, id: string): void {
  state.payments.set(id, 'created');
  for (const event of state.waiting) if (event.payment === id) state.payments.set(id, event.type);
  state.waiting = state.waiting.filter((event) => event.payment !== id);
}
```

hint: Give each status a position in a list and compare positions.
why: The provider repeats webhooks until it is acknowledged and promises no helpful order. Storing first and applying only forward makes both harmless.

## code | split | Divide one capture between sellers
see: ledger

One cart holds goods from several sellers. Write `captureLines(items)`: the ledger lines of the capture. `provider` gets the total as a positive amount (it owes us), each seller a negative amount of their price less commission, and `commission` the rest, negative. Commission is 10% of each seller's price, **rounded down** to a whole cent. All amounts are integers and the lines add up to zero.

```ts setup
type Item = { seller: string; cents: number };
type Line = { account: string; amount: number };
```

```ts starter
function captureLines(items: Item[]): Line[] {
  const total = items.reduce((s, i) => s + i.cents, 0);
  return [
    { account: 'provider', amount: total },
    ...items.map((i) => ({ account: i.seller, amount: -(i.cents * 0.9) })),
    { account: 'commission', amount: -(total * 0.1) },
  ];
}
```

```ts tests
const amount = (lines: Line[], a: string) => lines.filter((l) => l.account === a).reduce((s, l) => s + l.amount, 0);
test('the chapter’s 100.00 order', () => {
  const lines = captureLines([{ seller: 's1', cents: 10000 }]);
  assert.equal(amount(lines, 'provider'), 10000);
  assert.equal(amount(lines, 's1'), -9000);
  assert.equal(amount(lines, 'commission'), -1000);
});
test('odd cents stay whole and nothing is lost', () => {
  const lines = captureLines([{ seller: 's1', cents: 999 }, { seller: 's2', cents: 1005 }]);
  assert.ok(lines.every((l) => Number.isInteger(l.amount)), 'a ledger refuses fractions of a cent');
  assert.equal(lines.reduce((s, l) => s + l.amount, 0), 0);
  assert.equal(amount(lines, 's1'), -900);
  assert.equal(amount(lines, 's2'), -905);
  assert.equal(amount(lines, 'commission'), -199);
});
```

```ts solution
function captureLines(items: Item[]): Line[] {
  const total = items.reduce((s, i) => s + i.cents, 0);
  const sellers = items.map((i) => ({ account: i.seller, amount: -(i.cents - Math.floor(i.cents / 10)) }));
  const commission = -total - sellers.reduce((s, l) => s + l.amount, 0);
  return [{ account: 'provider', amount: total }, ...sellers, { account: 'commission', amount: commission }];
}
```

```ts wrong | Computes commission on the total, so the lines do not balance
function captureLines(items: Item[]): Line[] {
  const total = items.reduce((s, i) => s + i.cents, 0);
  return [
    { account: 'provider', amount: total },
    ...items.map((i) => ({ account: i.seller, amount: -(i.cents - Math.floor(i.cents / 10)) })),
    { account: 'commission', amount: -Math.floor(total / 10) },
  ];
}
```

hint: Round once per seller, then give commission whatever is left.
why: Rounding two parts separately creates or destroys a cent. Deriving the last line from the others makes the transaction balance by construction.
