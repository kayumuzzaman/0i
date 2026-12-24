---
title: Build the three ideas inside a graph runtime
minutes: 40
goal: Merge state with reducers, fork a run from an old checkpoint and write an approval node that survives being run twice.
---
The chapter uses the real LangGraph. Here you build small versions of three things it does for you, so that none of them is a surprise in production.

This is a model of the behaviour, not LangGraph's API. No model is called.

## code | reducers | Merge parallel updates
see: mental-model

Nodes return partial updates. Write `merge(state, updates)`, where `updates` come from nodes that ran in the same step, and return the new state.

- `messages` **appends**: the old ones, then each update's messages in order.
- `tokens` **adds up**.
- `status` is replaced by the last update that has one.
- A key an update does not mention is left alone. Do not change `state`: an old checkpoint may still point at it.

```ts setup
interface State { messages: string[]; tokens: number; status: string }
type Update = Partial<State>;
const START: State = { messages: ['user: why is it slow?'], tokens: 40, status: 'running' };
```

```ts starter
function merge(state: State, updates: Update[]): State {
  return Object.assign(state, ...updates);
}
```

```ts tests
const two: Update[] = [{ messages: ['logs: timeout'], tokens: 10 }, { messages: ['db: deadlock'], tokens: 5 }];
test('two parallel nodes both keep their messages', () => {
  assert.deepEqual(merge(structuredClone(START), two).messages, ['user: why is it slow?', 'logs: timeout', 'db: deadlock']);
});
test('tokens add up and an unmentioned status stays', () => {
  const s = merge(structuredClone(START), two);
  assert.equal(s.tokens, 55);
  assert.equal(s.status, 'running');
});
test('status is replaced', () => {
  assert.equal(merge(structuredClone(START), [{ status: 'done' }]).status, 'done');
});
test('the old state is untouched', () => {
  const before = structuredClone(START);
  merge(before, two);
  assert.deepEqual(before, START);
});
test('of two new statuses, the last one wins', () => {
  assert.equal(merge(structuredClone(START), [{ status: 'waiting' }, { status: 'done' }]).status, 'done');
});
```

```ts solution
function merge(state: State, updates: Update[]): State {
  return updates.reduce<State>((s, u) => ({
    messages: [...s.messages, ...(u.messages ?? [])],
    tokens: s.tokens + (u.tokens ?? 0),
    status: u.status ?? s.status,
  }), state);
}
```

```ts wrong | Has no append reducer, so the last writer wins
function merge(state: State, updates: Update[]): State {
  return updates.reduce<State>((s, u) => ({ ...s, ...u, tokens: s.tokens + (u.tokens ?? 0) }), state);
}
```

```ts wrong | Keeps the first new status it meets
function merge(state: State, updates: Update[]): State {
  return updates.reduce<State>((s, u) => ({
    messages: [...s.messages, ...(u.messages ?? [])],
    tokens: s.tokens + (u.tokens ?? 0),
    status: s.status === state.status ? u.status ?? s.status : s.status,
  }), state);
}
```

hint: Fold over the updates with `reduce`, and build a new object each time.
why: Without an append reducer, one node's history silently replaces another's, and nothing raises an error.

## code | fork | Time travel without rewriting the past
see: mental-model

A thread is a list of checkpoints, each with an `id`, the `parent` it came from and its `state`. Write:

- `fork(log, fromId, patch, newId)`: return a **new** log with one more checkpoint: id `newId`, parent `fromId`, state equal to that checkpoint's state with `patch` applied.
- `lineage(log, id)`: the ids from the root to `id`.

Nothing already in the log may change.

```ts setup
interface Checkpoint { id: string; parent: string | null; state: { step: string; approved: boolean | null } }
const LOG: Checkpoint[] = [
  { id: 'cp-1', parent: null, state: { step: 'plan', approved: null } },
  { id: 'cp-2', parent: 'cp-1', state: { step: 'approval', approved: null } },
  { id: 'cp-3a', parent: 'cp-2', state: { step: 'refunded', approved: true } },
];
```

```ts starter
function fork(log: Checkpoint[], fromId: string, patch: Partial<Checkpoint['state']>, newId: string): Checkpoint[] {
  const at = log.find((c) => c.id === fromId)!;
  Object.assign(at.state, patch);
  return log.slice(0, log.indexOf(at) + 1);
}
function lineage(log: Checkpoint[], id: string): string[] {
  return log.map((c) => c.id);
}
```

```ts tests
const forked = () => {
  const log = structuredClone(LOG);
  return { log, next: fork(log, 'cp-2', { step: 'refused', approved: false }, 'cp-3b') };
};
test('the fork is a new child of the old checkpoint', () => {
  assert.deepEqual(forked().next.at(-1), { id: 'cp-3b', parent: 'cp-2', state: { step: 'refused', approved: false } });
});
test('the original branch and the old log are still there, unchanged', () => {
  const { log, next } = forked();
  assert.deepEqual(log, LOG);
  assert.deepEqual(next.slice(0, 3), LOG);
});
test('each branch has its own lineage', () => {
  const { next } = forked();
  assert.deepEqual(lineage(next, 'cp-3a'), ['cp-1', 'cp-2', 'cp-3a']);
  assert.deepEqual(lineage(next, 'cp-3b'), ['cp-1', 'cp-2', 'cp-3b']);
});
```

```ts solution
function fork(log: Checkpoint[], fromId: string, patch: Partial<Checkpoint['state']>, newId: string): Checkpoint[] {
  const at = log.find((c) => c.id === fromId);
  if (!at) throw new Error(`no checkpoint ${fromId}`);
  return [...log, { id: newId, parent: fromId, state: { ...at.state, ...patch } }];
}
function lineage(log: Checkpoint[], id: string): string[] {
  const at = log.find((c) => c.id === id);
  if (!at) return [];
  return [...(at.parent ? lineage(log, at.parent) : []), at.id];
}
```

```ts wrong | Appends the fork but edits the checkpoint it came from
function fork(log: Checkpoint[], fromId: string, patch: Partial<Checkpoint['state']>, newId: string): Checkpoint[] {
  const at = log.find((c) => c.id === fromId)!;
  Object.assign(at.state, patch);
  return [...log, { id: newId, parent: fromId, state: { ...at.state } }];
}
function lineage(log: Checkpoint[], id: string): string[] {
  const at = log.find((c) => c.id === id);
  if (!at) return [];
  return [...(at.parent ? lineage(log, at.parent) : []), at.id];
}
```

hint: Follow `parent` links backwards to build the lineage.
why: Because the old branch survives, you can compare what happened with what would have happened, and still audit the original.

## code | approval | A node that is run twice
see: lab

`interrupt(question)` pauses the run by throwing. When the decision arrives, the runtime **runs the node again from its first line**, and this time `interrupt` returns the decision.

This node emails the customer twice. Fix it. It must still:

- ask before refunding,
- on approval, send exactly one email and make exactly one refund,
- on rejection, make no refund and send one email saying the refund was declined,
- return `{ status: 'refunded' }` or `{ status: 'declined' }`.

```ts setup
interface World { emails: string[]; refunds: number[] }
type Interrupt = (question: string) => boolean;
class Paused extends Error {}
function runWithApproval(node: (w: World, i: Interrupt) => { status: string }, decision: boolean) {
  const world: World = { emails: [], refunds: [] };
  let paused: { emails: number; refunds: number } | null = null;
  try {
    node(world, () => { throw new Paused(); });
  } catch (e) {
    if (!(e instanceof Paused)) throw e;
    paused = { emails: world.emails.length, refunds: world.refunds.length };
  }
  const result = node(world, () => decision);
  return { world, paused, result };
}
```

```ts starter
function refundNode(world: World, interrupt: Interrupt): { status: string } {
  world.emails.push('We are reviewing your refund of 120.');
  const approved = interrupt('Refund 120?');
  if (approved) {
    world.refunds.push(120);
    return { status: 'refunded' };
  }
  world.emails.push('Your refund was declined.');
  return { status: 'declined' };
}
```

```ts tests
test('nothing irreversible happens before the person answers', () => {
  const r = runWithApproval(refundNode, true);
  assert.ok(r.paused, 'the node must call interrupt');
  assert.deepEqual(r.paused, { emails: 0, refunds: 0 }, 'whatever runs before interrupt() runs twice');
});
test('approval: one refund, one email', () => {
  const r = runWithApproval(refundNode, true);
  assert.deepEqual(r.world.refunds, [120]);
  assert.equal(r.world.emails.length, 1);
  assert.deepEqual(r.result, { status: 'refunded' });
});
test('rejection: no refund, one email that says so', () => {
  const r = runWithApproval(refundNode, false);
  assert.deepEqual(r.world.refunds, []);
  assert.equal(r.world.emails.length, 1);
  assert.match(r.world.emails[0]!, /declined/i);
  assert.deepEqual(r.result, { status: 'declined' });
});
```

```ts solution
function refundNode(world: World, interrupt: Interrupt): { status: string } {
  const approved = interrupt('Refund 120?');
  if (approved) {
    world.refunds.push(120);
    world.emails.push('Your refund of 120 is on its way.');
    return { status: 'refunded' };
  }
  world.emails.push('Your refund was declined.');
  return { status: 'declined' };
}
```

```ts wrong | Removes the duplicate email but keeps the first one before the pause
function refundNode(world: World, interrupt: Interrupt): { status: string } {
  if (world.emails.length === 0) world.emails.push('We are reviewing your refund of 120.');
  const approved = interrupt('Refund 120?');
  if (approved) {
    world.refunds.push(120);
    return { status: 'refunded' };
  }
  world.emails.push('Your refund was declined.');
  return { status: 'declined' };
}
```

hint: What runs before the pause runs again after it. Move side effects below `interrupt`.
why: The same rule holds in real LangGraph. Code above `interrupt()` that charges a card or sends a message does it again on every resume.
