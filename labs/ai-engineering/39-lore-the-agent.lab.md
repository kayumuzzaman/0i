---
title: Restart the service exactly once
minutes: 45
goal: Gate a dangerous tool, make retries harmless with an idempotency store and unwind a half-finished plan.
---
`auth-service` is slow. Lore plans a restart. The on-call engineer clicks Approve on a train, the response is lost, and their phone sends the request again.

The tools are functions that count how often they ran. No model or cluster is involved.

## code | gate | Ask before you change anything
see: mental-model

Write `next(state, event)` for one turn. States are `'running'`, `'waiting'`, `'executed'` and `'aborted'`. Events:

- `{ type: 'plan', risk: 'read' | 'write' }` in `running`: a read gives `executed`, a write gives `waiting`
- `{ type: 'resolve', approved, callId }` in `waiting`: approved gives `executed`, denied gives `aborted`, but **only if `callId` matches the one that is pending**

Anything else leaves the state as it was. A state is `{ name, callId }`, and a write plan sets `callId` to the plan's `callId`.

```ts setup
type Name = 'running' | 'waiting' | 'executed' | 'aborted';
interface State { name: Name; callId: string }
type Event = { type: 'plan'; risk: 'read' | 'write'; callId: string } | { type: 'resolve'; approved: boolean; callId: string };
const start: State = { name: 'running', callId: '' };
```

```ts starter
function next(state: State, event: Event): State {
  if (event.type === 'plan') return { name: 'executed', callId: event.callId };
  return { name: 'executed', callId: state.callId };
}
```

```ts tests
const waiting = () => next(start, { type: 'plan', risk: 'write', callId: 'c1' });
test('a read runs at once and a write waits', () => {
  assert.equal(next(start, { type: 'plan', risk: 'read', callId: 'c0' }).name, 'executed');
  assert.equal(waiting().name, 'waiting');
});
test('approval executes and denial aborts', () => {
  assert.equal(next(waiting(), { type: 'resolve', approved: true, callId: 'c1' }).name, 'executed');
  assert.equal(next(waiting(), { type: 'resolve', approved: false, callId: 'c1' }).name, 'aborted');
});
test('an old approval button cannot approve a new call', () => {
  assert.equal(next(waiting(), { type: 'resolve', approved: true, callId: 'c0' }).name, 'waiting');
});
test('approving after a denial changes nothing', () => {
  const no = next(waiting(), { type: 'resolve', approved: false, callId: 'c1' });
  assert.equal(next(no, { type: 'resolve', approved: true, callId: 'c1' }).name, 'aborted');
});
test('a denial must name the pending call too', () => {
  assert.equal(next(waiting(), { type: 'resolve', approved: false, callId: 'c0' }).name, 'waiting');
});
test('a new plan cannot replace one that is waiting', () => {
  assert.deepEqual(next(waiting(), { type: 'plan', risk: 'read', callId: 'c2' }), waiting());
});
```

```ts solution
function next(state: State, event: Event): State {
  if (event.type === 'plan') {
    if (state.name !== 'running') return state;
    return { name: event.risk === 'read' ? 'executed' : 'waiting', callId: event.callId };
  }
  if (state.name !== 'waiting' || event.callId !== state.callId) return state;
  return { name: event.approved ? 'executed' : 'aborted', callId: state.callId };
}
```

```ts wrong | Never compares the call id
function next(state: State, event: Event): State {
  if (event.type === 'plan') {
    if (state.name !== 'running') return state;
    return { name: event.risk === 'read' ? 'executed' : 'waiting', callId: event.callId };
  }
  if (state.name !== 'waiting') return state;
  return { name: event.approved ? 'executed' : 'aborted', callId: state.callId };
}
```
```ts wrong | Lets any denial through, whichever call it names
function next(state: State, event: Event): State {
  if (state.name === 'running' && event.type === 'plan') return event.risk === 'read' ? { name: 'executed', callId: state.callId } : { name: 'waiting', callId: event.callId };
  if (state.name === 'waiting' && event.type === 'resolve' && (event.approved === false || event.callId === state.callId)) return { name: event.approved ? 'executed' : 'aborted', callId: state.callId };
  return state;
}
```

hint: Each event type is valid in exactly one state. Return `state` for everything else.
why: An approval is for one call with one set of arguments, not a mood the session is in.

## code | idem | The retry that must not restart twice
see: mental-model

Write `idempotent()`. It returns `call(key, payload, action)` which gives `{ status, result }`:

- a new key: run `action`, status `200`
- same key and payload after it finished: the stored result, status `200`, without running again
- same key with a **different** payload: status `422`
- same key and payload while the first call is **still running**: status `409`

`action` may call `call` again before it returns, which is how the tests imitate an overlapping retry.

```ts setup
type Call = (key: string, payload: object, action: () => string) => { status: number; result?: string };
```

```ts starter
function idempotent(): Call {
  return (key, payload, action) => ({ status: 200, result: action() });
}
```

```ts tests
const restart = { deployment: 'auth' };
test('a retry gets the first result and nothing runs again', () => {
  const call = idempotent();
  let runs = 0;
  const act = () => 'restart #' + ++runs;
  call('k1', restart, act);
  assert.deepEqual(call('k1', restart, act), { status: 200, result: 'restart #1' });
  assert.equal(runs, 1);
});
test('the same key for a different action is refused', () => {
  const call = idempotent();
  call('k1', restart, () => 'ok');
  let ran = false;
  assert.equal(call('k1', { deployment: 'billing' }, () => ((ran = true), 'x')).status, 422);
  assert.equal(ran, false);
});
test('a retry that overlaps the first call gets 409', () => {
  const call = idempotent();
  let inner = 0;
  let runs = 0;
  call('k1', restart, () => {
    runs++;
    inner = call('k1', restart, () => (runs++, 'again')).status;
    return 'ok';
  });
  assert.equal(inner, 409);
  assert.equal(runs, 1);
});
test('a running call does not block other keys', () => {
  const call = idempotent();
  let other = 0;
  call('k1', restart, () => {
    other = call('k2', { deployment: 'billing' }, () => 'ok').status;
    return 'ok';
  });
  assert.equal(other, 200);
});
```

```ts solution
function idempotent(): Call {
  const seen = new Map<string, { hash: string; done: boolean; result?: string }>();
  return (key, payload, action) => {
    const hash = JSON.stringify(payload);
    const old = seen.get(key);
    if (old) {
      if (old.hash !== hash) return { status: 422 };
      return old.done ? { status: 200, result: old.result } : { status: 409 };
    }
    const record: { hash: string; done: boolean; result?: string } = { hash, done: false };
    seen.set(key, record);
    record.result = action();
    record.done = true;
    return { status: 200, result: record.result };
  };
}
```

```ts wrong | Stores the key only after the action has finished
function idempotent(): Call {
  const seen = new Map<string, { hash: string; result: string }>();
  return (key, payload, action) => {
    const hash = JSON.stringify(payload);
    const old = seen.get(key);
    if (old) return old.hash === hash ? { status: 200, result: old.result } : { status: 422 };
    const result = action();
    seen.set(key, { hash, result });
    return { status: 200, result };
  };
}
```
```ts wrong | One busy flag for all keys
function idempotent(): Call {
  let busy = false;
  const m = new Map<string, { p: string; done: boolean; r?: string }>();
  return (key, payload, action) => {
    const p = JSON.stringify(payload);
    const e = m.get(key);
    if (busy) return { status: 409 };
    if (e) {
      if (e.p !== p) return { status: 422 };
      if (!e.done) return { status: 409 };
      return { status: 200, result: e.r };
    }
    const n: { p: string; done: boolean; r?: string } = { p, done: false };
    m.set(key, n);
    busy = true;
    n.r = action();
    busy = false;
    n.done = true;
    return { status: 200, result: n.r };
  };
}
```

hint: Put a record in the map **before** you run the action, with a flag that says it is not finished.
why: A retry usually arrives while the slow first call is still running, which is exactly when a store written afterwards is empty.

## code | saga | Undo in reverse
see: check-yourself

A plan has steps, each with `run()` and `undo()`. Write `execute(steps)`: run them in order. If one throws, undo the steps that **completed**, newest first, and return `false`. Return `true` when all succeed.

```ts setup
interface Step { run(): void; undo(): void }
const plan = (log: string[], failAt: number, n = 3): Step[] =>
  Array.from({ length: n }, (_, i) => ({
    run: () => {
      if (i === failAt) throw new Error('unreachable');
      log.push('do' + i);
    },
    undo: () => void log.push('undo' + i),
  }));
```

```ts starter
function execute(steps: Step[]): boolean {
  steps.forEach((s) => s.run());
  return true;
}
```

```ts tests
test('a failure at step 3 undoes 2 and then 1', () => {
  const log: string[] = [];
  assert.equal(execute(plan(log, 2)), false);
  assert.deepEqual(log, ['do0', 'do1', 'undo1', 'undo0']);
});
test('success undoes nothing', () => {
  const log: string[] = [];
  assert.equal(execute(plan(log, -1)), true);
  assert.deepEqual(log, ['do0', 'do1', 'do2']);
});
```

```ts solution
function execute(steps: Step[]): boolean {
  const done: Step[] = [];
  for (const step of steps) {
    try {
      step.run();
      done.push(step);
    } catch {
      for (const s of done.reverse()) s.undo();
      return false;
    }
  }
  return true;
}
```

```ts wrong | Undoes every step in the plan, in the order they were written
function execute(steps: Step[]): boolean {
  try {
    steps.forEach((s) => s.run());
    return true;
  } catch {
    steps.forEach((s) => s.undo());
    return false;
  }
}
```

hint: Push a step on a stack only after it has succeeded.
why: The VM depends on the account, so it has to go first. Undoing a step that never ran can delete something that was there before.
