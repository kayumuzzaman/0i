---
title: Batch, cache, budget and resume a model call
minutes: 45
goal: Schedule a server's batch at every pass, order a prompt so its beginning can be reused, hold two token budgets at once, and keep an answer alive through a dropped connection.
---
The photo app's help assistant is going live. You will write four of the pieces around the model call.

## code | continuous | Refill a slot as soon as it frees
see: batching

`finishTimes(lengths, slots)`: request `i` needs `lengths[i]` output tokens (at least 1) and all are waiting at the start, in order. Each pass, every running request produces one token. Return the pass number (from 1) in which each request produces its last token, under **continuous** batching: a slot freed by one pass is refilled for the next.

```ts starter
// static batching: each group waits for its longest
function finishTimes(lengths: number[], slots: number): number[] {
  const done: number[] = [];
  let start = 0;
  for (let i = 0; i < lengths.length; i += slots) {
    const group = lengths.slice(i, i + slots);
    for (const n of group) done.push(start + n);
    start += Math.max(...group);
  }
  return done;
}
```

```ts tests
test('the chapter’s eight requests on four slots finish in 9 passes', () => {
  assert.equal(Math.max(...finishTimes([6, 2, 4, 3, 5, 2, 3, 4], 4)), 9);
});
test('the fifth request takes the first slot that frees', () => {
  assert.equal(finishTimes([6, 2, 4, 3, 5], 4)[4], 7);
});
test('one slot is a plain queue', () => {
  assert.deepEqual(finishTimes([3, 1, 2], 1), [3, 4, 6]);
});
test('a short request behind a long one does not wait for it', () => {
  assert.deepEqual(finishTimes([100, 1, 1], 2), [100, 1, 2]);
});
```

```ts solution
function finishTimes(lengths: number[], slots: number): number[] {
  const free = new Array<number>(slots).fill(0); // the pass after which each slot is empty
  return lengths.map((n) => {
    const slot = free.indexOf(Math.min(...free));
    free[slot] = (free[slot] as number) + n;
    return free[slot] as number;
  });
}
```

```ts wrong | Deals requests to slots in turn, whichever is free
function finishTimes(lengths: number[], slots: number): number[] {
  const free = new Array<number>(slots).fill(0);
  return lengths.map((n, i) => {
    free[i % slots] = (free[i % slots] as number) + n;
    return free[i % slots] as number;
  });
}
```

hint: You do not need to simulate passes. Remember, for each slot, when it next becomes empty.
why: A new request waits for one slot, not for a whole batch. In the chapter's simulation that took the median first token from seconds to tens of milliseconds.

## code | prompt | Put the prompt in an order that caches
see: prefix-cache

Write `layout(parts)`: it returns the texts of the parts in the order to send them. Each part says who it is shared by: `'everyone'` (instructions), `'conversation'` (earlier turns, already in order), or `'request'` (the time, the new question). The order among parts with the same sharing must not change.

```ts setup
type Part = { text: string; shared: 'everyone' | 'conversation' | 'request' };
```

```ts starter
function layout(parts: Part[]): string[] {
  return parts.map((p) => p.text);
}
```

```ts tests
const turn = (time: string, history: string[], question: string): Part[] => [
  { text: time, shared: 'request' },
  ...history.map((text): Part => ({ text, shared: 'conversation' })),
  { text: 'You are the help assistant.', shared: 'everyone' },
  { text: 'Answer from the articles.', shared: 'everyone' },
  { text: question, shared: 'request' },
];
function samePrefix(a: string[], b: string[]) {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n += 1;
  return n;
}
test('two users share the instructions', () => {
  assert.equal(samePrefix(layout(turn('14:03:07', [], 'How do I restore?')), layout(turn('14:03:08', [], 'How do I share?'))), 2);
});
test('a second turn also reuses the first question', () => {
  const first = layout(turn('14:03:07', ['Q1'], 'Q2'));
  const second = layout(turn('14:05:00', ['Q1', 'Q2', 'A2'], 'Q3'));
  assert.equal(samePrefix(first, second), 3);
});
test('nothing is lost', () => {
  assert.equal(layout(turn('t', ['Q1', 'A1'], 'Q2')).length, 6);
});
test('parts with the same sharing keep their order', () => {
  assert.deepEqual(layout(turn('t', ['Q1', 'A1'], 'Q2')), ['You are the help assistant.', 'Answer from the articles.', 'Q1', 'A1', 't', 'Q2']);
});
```

```ts solution
function layout(parts: Part[]): string[] {
  const rank = { everyone: 0, conversation: 1, request: 2 };
  return [...parts].sort((a, b) => rank[a.shared] - rank[b.shared]).map((p) => p.text);
}
```

```ts wrong | Puts what belongs to the request first
function layout(parts: Part[]): string[] {
  const rank = { request: 0, everyone: 1, conversation: 2 };
  return [...parts].sort((a, b) => rank[a.shared] - rank[b.shared]).map((p) => p.text);
}
```

hint: What is shared most widely goes first. Array sort keeps the order of equal elements.
why: A cached block matches only if everything before it matches, so one changing timestamp at the start loses the whole cache.

## code | budgets | Reserve from the user and the tenant together
see: budgets

Each call now counts against two budgets: the user's and their tenant's. `reserve(b, tokens)` takes `tokens` from **both** or from neither, and returns whether it did. `settle(b, reserved, used)` gives back what was reserved and not used.

```ts setup
type Budgets = { user: number; tenant: number };
```

```ts starter
function reserve(b: Budgets, tokens: number): boolean {
  return b.user > 0 && b.tenant > 0;
}

function settle(b: Budgets, reserved: number, used: number): void {
  b.user -= used;
  b.tenant -= used;
}
```

```ts tests
test('a burst cannot pass the budget: four of ten calls fit', () => {
  const b = { user: 10_000, tenant: 1_000_000 };
  const passed = Array.from({ length: 10 }, () => reserve(b, 2_500)).filter(Boolean).length;
  assert.equal(passed, 4);
});
test('the unused part comes back to both', () => {
  const b = { user: 10_000, tenant: 20_000 };
  reserve(b, 2_500);
  settle(b, 2_500, 1_900);
  assert.deepEqual(b, { user: 8_100, tenant: 18_100 });
});
test('a refusal by the tenant leaves the user untouched', () => {
  const b = { user: 10_000, tenant: 1_000 };
  assert.equal(reserve(b, 2_500), false);
  assert.deepEqual(b, { user: 10_000, tenant: 1_000 });
});
test('a refusal by the user leaves the tenant untouched', () => {
  const b = { user: 1_000, tenant: 10_000 };
  assert.equal(reserve(b, 2_500), false);
  assert.deepEqual(b, { user: 1_000, tenant: 10_000 }, 'one user in a loop would drain the budget of everyone in the tenant');
});
```

```ts solution
function reserve(b: Budgets, tokens: number): boolean {
  if (b.user < tokens || b.tenant < tokens) return false;
  b.user -= tokens;
  b.tenant -= tokens;
  return true;
}

function settle(b: Budgets, reserved: number, used: number): void {
  b.user += reserved - used;
  b.tenant += reserved - used;
}
```

```ts wrong | Takes from the user before asking the tenant
function reserve(b: Budgets, tokens: number): boolean {
  if (b.user < tokens) return false;
  b.user -= tokens;
  if (b.tenant < tokens) return false;
  b.tenant -= tokens;
  return true;
}
function settle(b: Budgets, reserved: number, used: number): void {
  b.user += reserved - used;
  b.tenant += reserved - used;
}
```

```ts wrong | Takes from the tenant before asking the user
function reserve(b: Budgets, tokens: number): boolean {
  if (b.tenant < tokens) return false;
  b.tenant -= tokens;
  if (b.user < tokens) return false;
  b.user -= tokens;
  return true;
}
function settle(b: Budgets, reserved: number, used: number): void {
  b.user += reserved - used;
  b.tenant += reserved - used;
}
```

hint: Reserve the largest the call could use before it starts. Check both before changing either.
why: The answer's length is unknown until it ends, so charging afterwards lets a burst through, all seeing a full budget.

## code | resume | Survive a dropped connection, obey Stop
see: streaming

An `Answer` belongs to the response, not to a connection. Events are numbered from 1.

- `push(token)`: the model produced a token. Store it. Ignore it after a stop.
- `since(lastId)`: the events after `lastId`, as `{ id, token }`.
- `disconnect()`: the browser's connection dropped. The model must keep going.
- `stop()`: the user pressed Stop. Abort the model call.

```ts setup
type Ev = { id: number; token: string };
```

```ts starter
class Answer {
  constructor(private model: AbortController) {}
  push(token: string): void {}
  since(lastId: number): Ev[] { return []; }
  disconnect(): void { this.model.abort(); }
  stop(): void {}
}
```

```ts tests
test('a reconnecting browser gets what it missed, once', () => {
  const a = new Answer(new AbortController());
  ['You', ' can', ' restore'].forEach((t) => a.push(t));
  assert.deepEqual(a.since(1), [{ id: 2, token: ' can' }, { id: 3, token: ' restore' }]);
  assert.deepEqual(a.since(3), []);
});
test('a dropped connection does not cancel the model', () => {
  const model = new AbortController();
  const a = new Answer(model);
  a.disconnect();
  a.push('still here');
  assert.equal(model.signal.aborted, false, 'a phone changing networks would lose its answer');
  assert.equal(a.since(0).length, 1);
});
test('Stop aborts the call and ends the answer', () => {
  const model = new AbortController();
  const a = new Answer(model);
  a.push('one');
  a.stop();
  a.push('late');
  assert.equal(model.signal.aborted, true, 'the model is still producing, and billing');
  assert.equal(a.since(0).length, 1);
});
```

```ts solution
class Answer {
  private events: Ev[] = [];
  constructor(private model: AbortController) {}
  push(token: string): void {
    if (this.model.signal.aborted) return;
    this.events.push({ id: this.events.length + 1, token });
  }
  since(lastId: number): Ev[] { return this.events.slice(lastId); }
  disconnect(): void {}
  stop(): void { this.model.abort(); }
}
```

```ts wrong | Never passes Stop on to the model
class Answer {
  private events: Ev[] = [];
  private stopped = false;
  constructor(private model: AbortController) {}
  push(token: string): void { if (!this.stopped) this.events.push({ id: this.events.length + 1, token }); }
  since(lastId: number): Ev[] { return this.events.slice(lastId); }
  disconnect(): void {}
  stop(): void { this.stopped = true; }
}
```

hint: Only one of `disconnect` and `stop` should touch the model.
why: A lost connection is not a decision. Stop is, and until the abort reaches the model you pay for tokens nobody will read.

## number | kv | Memory for the KV cache
see: generation

Llama 3 70B has 80 layers and 8 key-value heads of 128 numbers, 16 bits each. Each token stores a key and a value in every layer. You want 64 sequences of 4,000 tokens each in one batch (1 GB = 10^9 bytes).

field: KV cache per token, in bytes || 327680 || 0 || bytes
field: KV cache for the whole batch, in GB || 83.9 || 1% || GB

hint: 2 × layers × heads × numbers per head × bytes per number.
why: That is more than one 80 GB GPU holds before any weights, which is why memory, not arithmetic, often limits the batch.
