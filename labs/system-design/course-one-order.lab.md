---
title: Follow Ana's order to the seams
minutes: 35
goal: Send each email once while events arrive twice, close the gap between the saga and "My orders", choose a payment timeout from data, and pick what a small shop needs first.
---
Ana tapped Place Order once. The phone sent it twice, the relay published it twice, and the payment company lost a reply. These are the places where the patterns meet.

## code | email | One email, however often the event comes
see: step-28-one-order

The email subscriber gets each event at least once, and two copies can be in progress together. Write `emailHandler(claimed, send)`. It returns a function that handles an event id.

- Send the email once per id, even when the second copy arrives while the first send is still running.
- If `send` throws, let the error out, and leave things so that a redelivery sends it.

`claimed` stands for the processed-events table.

```ts starter
type Send = (id: string) => Promise<void>;

function emailHandler(claimed: Set<string>, send: Send) {
  return async (id: string): Promise<void> => {
    if (claimed.has(id)) return;
    await send(id);
    claimed.add(id);
  };
}
```

```ts tests
test('a later copy is turned away', async () => {
  const sent: string[] = [];
  const handle = emailHandler(new Set(), async (id) => { sent.push(id); });
  await handle('e-1');
  await handle('e-1');
  await handle('e-2');
  assert.deepEqual(sent, ['e-1', 'e-2']);
});
test('a copy that arrives during the send is turned away too', async () => {
  let sends = 0;
  const handle = emailHandler(new Set(), async () => { sends += 1; await null; await null; });
  await Promise.all([handle('e-1'), handle('e-1')]);
  assert.equal(sends, 1);
});
test('a failed send is reported and the redelivery sends it', async () => {
  let attempts = 0;
  const handle = emailHandler(new Set(), async () => { attempts += 1; if (attempts === 1) throw new Error('mail down'); });
  await assert.rejects(() => handle('e-1'));
  await handle('e-1');
  assert.equal(attempts, 2);
});
```

```ts solution
type Send = (id: string) => Promise<void>;

function emailHandler(claimed: Set<string>, send: Send) {
  return async (id: string): Promise<void> => {
    if (claimed.has(id)) return;
    claimed.add(id);
    try {
      await send(id);
    } catch (error) {
      claimed.delete(id);
      throw error;
    }
  };
}
```

```ts wrong | Claims first and never gives the claim back
type Send = (id: string) => Promise<void>;

function emailHandler(claimed: Set<string>, send: Send) {
  return async (id: string): Promise<void> => {
    if (claimed.has(id)) return;
    claimed.add(id);
    await send(id);
  };
}
```

hint: Anything you do after an `await` is too late to stop the second copy.
why: Claiming first can still lose an email if the process dies between the claim and the send. Sending first can send two. You choose which failure the customer gets.

## code | seam | Teach My orders about a voided hold
see: capture-fails

The capture failed, the hold was voided, and "My orders" still says the payment is `authorized`. Each part passed its own tests. Fix `project`, which folds events into one order's row.

A `PaymentFailed` or `PaymentVoided` event means no payment is held: set `payment` to `'none'`. A redelivered or late `PaymentAuthorized` must not bring a voided or captured payment back.

```ts setup
type Type = 'PaymentAuthorized' | 'PaymentCaptured' | 'PaymentFailed' | 'PaymentVoided' | 'OrderCanceled';
interface Row { status: 'pending' | 'canceled'; payment: 'none' | 'authorized' | 'captured'; voided: boolean }
const fresh = (): Row => ({ status: 'pending', payment: 'none', voided: false });
```

```ts starter
function project(row: Row, event: Type): Row {
  if (event === 'PaymentAuthorized') return { ...row, payment: 'authorized' };
  if (event === 'PaymentCaptured') return { ...row, payment: 'captured' };
  if (event === 'OrderCanceled') return { ...row, status: 'canceled' };
  return row;
}
```

```ts tests
const fold = (...events: Type[]) => events.reduce(project, fresh());
test('the good run ends captured', () => {
  assert.equal(fold('PaymentAuthorized', 'PaymentCaptured').payment, 'captured');
});
test('a failed capture leaves no payment and a canceled order', () => {
  const row = fold('PaymentAuthorized', 'PaymentFailed', 'OrderCanceled');
  assert.deepEqual([row.status, row.payment], ['canceled', 'none']);
});
test('a voided hold leaves no payment', () => {
  assert.equal(fold('PaymentAuthorized', 'PaymentVoided', 'OrderCanceled').payment, 'none');
});
test('a repeated authorization does not undo what came after it', () => {
  assert.equal(fold('PaymentAuthorized', 'PaymentFailed', 'PaymentAuthorized').payment, 'none');
  assert.equal(fold('PaymentAuthorized', 'PaymentCaptured', 'PaymentAuthorized').payment, 'captured');
});
```

```ts solution
function project(row: Row, event: Type): Row {
  switch (event) {
    case 'PaymentAuthorized':
      return row.voided || row.payment === 'captured' ? row : { ...row, payment: 'authorized' };
    case 'PaymentCaptured':
      return { ...row, payment: 'captured' };
    case 'PaymentFailed':
    case 'PaymentVoided':
      return { ...row, payment: 'none', voided: true };
    case 'OrderCanceled':
      return { ...row, status: 'canceled' };
  }
}
```

```ts wrong | Adds the two cases but lets a redelivery restore the hold
function project(row: Row, event: Type): Row {
  if (event === 'PaymentAuthorized') return { ...row, payment: 'authorized' };
  if (event === 'PaymentCaptured') return { ...row, payment: 'captured' };
  if (event === 'PaymentFailed' || event === 'PaymentVoided') return { ...row, payment: 'none' };
  return { ...row, status: 'canceled' };
}
```

hint: The row has a `voided` field to remember that the hold is gone.
why: A new event type is a change to every projection that reads its topic. Compensations are events that the happy path never produces, so they are the ones most often missed.

## text | timeout | Choose the payment timeout
see: step-28-one-order

In the run, one lost reply cost Ana 2,830 ms, the 2,000 ms timeout and an 830 ms wait, and the second hold then took 300 ms more: 3,130 ms until she had an answer. Choose a better timeout from a sample of 1,000 card holds:

| Holds | Answer |
|---|---|
| 870 | after 300 ms |
| 100 | after 900 ms |
| 10 | after 1,800 ms |
| 20 | never: the reply is lost |

When the timeout passes, the service waits 830 ms and asks again under the same key, and that answer takes 300 ms. Set the timeout so that a lost reply costs at most 2,500 ms in all, counted up to the second hold's answer, and no more than 1% of holds are retried although their answer was coming.

```json starter
{ "paymentTimeoutMs": 2000 }
```

```ts tests
const timeout = (): number => {
  const value = (JSON.parse(answer) as { paymentTimeoutMs?: unknown }).paymentTimeoutMs;
  assert.equal(typeof value, 'number', 'paymentTimeoutMs must be a number');
  return value as number;
};
const sample: [number, number][] = [[870, 300], [100, 900], [10, 1800]];
test('a lost reply costs at most 2,500 ms', () => {
  const total = timeout() + 830 + 300;
  assert.ok(total <= 2500, `a lost reply costs ${total} ms`);
});
test('no more than 1% of holds are retried while their answer is on the way', () => {
  const wasted = sample.filter(([, ms]) => ms > timeout()).reduce((sum, [n]) => sum + n, 0);
  assert.ok(wasted <= 10, `${wasted} of 1,000 holds are retried for nothing`);
});
```

```json solution
{ "paymentTimeoutMs": 1200 }
```

```json wrong | Cuts the timeout to 500 ms
{ "paymentTimeoutMs": 500 }
```

```json wrong | Leaves the generous limit
{ "paymentTimeoutMs": 2000 }
```

hint: One limit comes from the lost replies and pushes down. The other comes from the slow answers and pushes up.
why: A timeout is chosen between two costs: how long a lost reply holds the customer, and how much extra load a slow day creates. Measure the latencies before choosing.

## sort | first | What a small shop needs now
see: recap

One team, one application, one database and a few orders a minute. It calls a payment company and publishes events.

item: A timeout on every call to another process || Early || A call with no limit can wait forever.
item: An idempotency key on anything sent twice || Early || Retries happen from the first day.
item: A correlation id in every log line || Early || One field turns a search into a story.
item: An outbox for published events || Early || Without it a crash makes the save and the publish disagree.
item: Splitting into microservices || Wait || Wait until one deploy for everyone is the bottleneck.
item: A saga || Wait || With one database, a transaction does its job.
item: A read model for a screen || Wait || A join still answers it.

hint: Ask which failures already exist as soon as anything crosses a network.
why: Each pattern has a standing cost in parts to run and watch, so it should arrive with its problem.
