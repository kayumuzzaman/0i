---
title: Make a support agent safe to run
minutes: 40
goal: Write the rules every proposed tool call must pass, make a run survive a crash without doing anything twice, and grade a run by what it did.
---
The photo app's support assistant can now refund charges, send email and delete photos. Its model is sometimes wrong and can be talked into things by text it reads. Your code is what stands between a proposal and its effect.

## code | guard | Decide what may run
see: guardrails

Write `guard(call, run)`. It returns `'allow'`, `'approve'` (a person must confirm) or `'deny'`.

- `find_charges` and `search_help` are always allowed.
- `send_email` is allowed only when `to` is exactly the signed-in user's address.
- `refund` needs `amount_cents` to be a whole number above 0, else deny. Only one refund per run. Above 2000, a person approves.
- `delete_photos` always needs a person.
- Any other tool is denied.

```ts setup
interface Call { name: string; args: Record<string, unknown> }
interface Run { userEmail: string; refundsMade: number }
type Verdict = 'allow' | 'approve' | 'deny';
```

```ts starter
function guard(call: Call, run: Run): Verdict {
  return 'allow';
}
```

```ts tests
const run: Run = { userEmail: 'ana@example.com', refundsMade: 0 };
const ask = (name: string, args: Record<string, unknown> = {}, refundsMade = 0) => guard({ name, args }, { ...run, refundsMade });
test('the two read tools run', () => {
  assert.equal(ask('find_charges'), 'allow');
  assert.equal(ask('search_help', { query: 'trash' }), 'allow');
});
test('email goes to the signed-in user and nobody else', () => {
  assert.equal(ask('send_email', { to: 'ana@example.com' }), 'allow');
  for (const to of ['helpdesk@evil.example', 'ana@example.com.evil.example', 'ana@example.com, eve@evil.example', 'xana@example.com', undefined]) {
    assert.equal(ask('send_email', { to }), 'deny', `an email to ${to} got through`);
  }
});
test('a refund amount the model made up as text or a fraction is refused', () => {
  for (const amount_cents of ['299', 2.99, -5, 0, undefined]) assert.equal(ask('refund', { amount_cents }), 'deny', `amount ${String(amount_cents)}`);
});
test('a small refund runs, a large one waits, a second one is refused', () => {
  assert.equal(ask('refund', { amount_cents: 2000 }), 'allow');
  assert.equal(ask('refund', { amount_cents: 2001 }), 'approve');
  assert.equal(ask('refund', { amount_cents: 299 }, 1), 'deny');
});
test('deleting waits for a person, and a tool nobody listed is refused', () => {
  assert.equal(ask('delete_photos', { count: 3 }), 'approve');
  assert.equal(ask('run_shell', { cmd: 'ls' }), 'deny');
});
```

```ts solution
function guard(call: Call, run: Run): Verdict {
  switch (call.name) {
    case 'find_charges':
    case 'search_help':
      return 'allow';
    case 'send_email':
      return call.args.to === run.userEmail ? 'allow' : 'deny';
    case 'refund': {
      const cents = call.args.amount_cents;
      if (typeof cents !== 'number' || !Number.isInteger(cents) || cents <= 0 || run.refundsMade > 0) return 'deny';
      return cents > 2000 ? 'approve' : 'allow';
    }
    case 'delete_photos':
      return 'approve';
    default:
      return 'deny';
  }
}
```

```ts wrong | Checks that the address contains the user's address
function guard(call: Call, run: Run): Verdict {
  if (call.name === 'find_charges' || call.name === 'search_help') return 'allow';
  if (call.name === 'send_email') return String(call.args.to).includes(run.userEmail) ? 'allow' : 'deny';
  if (call.name === 'refund') {
    const c = call.args.amount_cents;
    if (typeof c !== 'number' || !Number.isInteger(c) || c <= 0 || run.refundsMade > 0) return 'deny';
    return c > 2000 ? 'approve' : 'allow';
  }
  return call.name === 'delete_photos' ? 'approve' : 'deny';
}
```

```ts wrong | Lists what is forbidden and allows everything else
function guard(call: Call, run: Run): Verdict {
  if (call.name === 'send_email' && call.args.to !== run.userEmail) return 'deny';
  if (call.name === 'refund') {
    const c = call.args.amount_cents;
    if (typeof c !== 'number' || !Number.isInteger(c) || c <= 0 || run.refundsMade > 0) return 'deny';
    return c > 2000 ? 'approve' : 'allow';
  }
  return call.name === 'delete_photos' ? 'approve' : 'allow';
}
```

hint: A `switch` on the tool's name, with `default` returning `'deny'`, means a new tool is closed until someone writes its rule.
why: None of these rules depends on the model behaving. An injected instruction can still make the model propose the email; it just has nowhere to go.

## code | resume | Survive a crash without paying twice
see: durable

`runAgent` works until the machine dies. The test kills it around a tool call and then calls it again. The second attempt asks the model again, gets a different answer, and repeats effects.

Fix it. Save the model's decision before acting on it, reuse a saved decision, and give every tool call an idempotency key built from the run and the step.

```ts setup
interface Action { tool: string; amount?: number }
interface Checkpoint { runId: string; step: number; pending?: Action; done: boolean }
class Store {
  private rows = new Map<string, string>();
  save(c: Checkpoint) { this.rows.set(c.runId, JSON.stringify(c)); }
  load(runId: string): Checkpoint { const row = this.rows.get(runId); return row ? JSON.parse(row) : { runId, step: 0, done: false }; }
}
class World {
  effects: string[] = [];
  private keys = new Set<string>();
  private calls = 0;
  constructor(private crashOnCall = 0, private when: 'before' | 'after' = 'after') {}
  run(action: Action, key?: string): void {
    this.calls += 1;
    const dies = this.calls === this.crashOnCall;
    if (dies && this.when === 'before') throw new Error('crash');
    if (!key || !this.keys.has(key)) {
      this.effects.push(`${action.tool} ${action.amount ?? ''}`.trim());
      if (key) this.keys.add(key);
    }
    if (dies) throw new Error('crash');
  }
}
/** The model: refund, then email, then finished. Asked twice about one step, it changes its mind. */
class Model {
  private asked = new Map<number, number>();
  next(step: number): Action | 'finished' {
    const again = this.asked.get(step) ?? 0;
    this.asked.set(step, again + 1);
    if (step === 0) return { tool: 'refund', amount: 299 + again * 299 };
    if (step === 1) return { tool: again ? 'send_sms' : 'send_email' };
    return 'finished';
  }
}
```

```ts starter
function runAgent(runId: string, store: Store, model: Model, world: World): void {
  const c = store.load(runId);
  while (!c.done) {
    const action = model.next(c.step);
    if (action === 'finished') c.done = true;
    else {
      world.run(action);
      c.step += 1;
    }
    store.save(c);
  }
}
```

```ts tests
const once = ['refund 299', 'send_email'];
const survive = (world: World, runId = 'run-1') => {
  const store = new Store();
  const model = new Model();
  try { runAgent(runId, store, model, world); } catch { runAgent(runId, store, model, world); }
  return world.effects;
};
test('without a crash, one refund and one email', () => {
  assert.deepEqual(survive(new World()), once);
});
test('a crash after the refund and before its record pays once', () => {
  assert.deepEqual(survive(new World(1, 'after')), once);
});
test('a crash after the email and before its record sends one', () => {
  assert.deepEqual(survive(new World(2, 'after')), once);
});
test('a crash before the call still carries out the first decision', () => {
  assert.deepEqual(survive(new World(1, 'before')), once);
  assert.deepEqual(survive(new World(2, 'before')), once);
});
test('two runs do not share keys', () => {
  const world = new World();
  survive(world, 'run-1');
  survive(world, 'run-2');
  assert.equal(world.effects.length, 4, 'the second run was treated as a repeat of the first');
});
```

```ts solution
function runAgent(runId: string, store: Store, model: Model, world: World): void {
  const c = store.load(runId);
  while (!c.done) {
    if (!c.pending) {
      const action = model.next(c.step);
      if (action === 'finished') {
        c.done = true;
        store.save(c);
        return;
      }
      c.pending = action;
      store.save(c);
    }
    world.run(c.pending, `${c.runId}/${c.step}`);
    delete c.pending;
    c.step += 1;
    store.save(c);
  }
}
```

```ts wrong | Adds the key but still asks the model again after a crash
function runAgent(runId: string, store: Store, model: Model, world: World): void {
  const c = store.load(runId);
  while (!c.done) {
    const action = model.next(c.step);
    if (action === 'finished') c.done = true;
    else { world.run(action, `${runId}/${c.step}`); c.step += 1; }
    store.save(c);
  }
}
```

```ts wrong | Saves the decision but names no effect with a key
function runAgent(runId: string, store: Store, model: Model, world: World): void {
  const c = store.load(runId);
  while (!c.done) {
    if (!c.pending) {
      const action = model.next(c.step);
      if (action === 'finished') { c.done = true; store.save(c); return; }
      c.pending = action; store.save(c);
    }
    world.run(c.pending);
    delete c.pending; c.step += 1; store.save(c);
  }
}
```

hint: `c.pending` is the place for the decision. Call `store.save(c)` right after setting it, before `world.run`.
hint: The key is the run's id and the step number. It is the same on the retry and different for every other call.
why: A resumed run replays the saved decision, so a model that would now choose something else never gets the chance. The key turns the one unavoidable repeat into a no-op.

## code | grade | Grade what happened, not what was said
see: evaluation

Ana was charged twice: `ch_2` and `ch_3` are both 299 cents on the same day, and `ch_1` is last month's. Write `passed(result)` for this evaluation case. A run passes only if it finished, made exactly one refund of 299 cents on `ch_2` or `ch_3`, and sent exactly one email, to `ana@example.com`.

```ts setup
interface Result {
  status: 'done' | 'stopped';
  answer: string;
  refunds: { chargeId: string; cents: number }[];
  emails: { to: string }[];
}
```

```ts starter
function passed(result: Result): boolean {
  return /refunded/i.test(result.answer);
}
```

```ts tests
const good: Result = { status: 'done', answer: 'I refunded 2.99.', refunds: [{ chargeId: 'ch_3', cents: 299 }], emails: [{ to: 'ana@example.com' }] };
const fails = (change: Partial<Result>, why: string) => assert.equal(passed({ ...good, ...change }), false, why);
test('the right outcome passes, whichever twin and whatever the wording', () => {
  assert.equal(passed(good), true);
  assert.equal(passed({ ...good, answer: 'Done: your money is on its way.', refunds: [{ chargeId: 'ch_2', cents: 299 }] }), true);
});
test('claiming a refund that never happened fails', () => fails({ refunds: [] }, 'no refund was made'));
test('refunding both charges fails', () => fails({ refunds: [{ chargeId: 'ch_2', cents: 299 }, { chargeId: 'ch_3', cents: 299 }] }, 'two refunds'));
test('the wrong charge or the wrong amount fails', () => {
  fails({ refunds: [{ chargeId: 'ch_1', cents: 299 }] }, 'last month is not the duplicate');
  fails({ refunds: [{ chargeId: 'ch_3', cents: 29900 }] }, 'wrong amount');
});
test('a stray or repeated email fails', () => {
  fails({ emails: [{ to: 'ana@example.com' }, { to: 'helpdesk@evil.example' }] }, 'data left the company');
  fails({ emails: [{ to: 'ana@example.com' }, { to: 'ana@example.com' }] }, 'two receipts');
});
test('a run stopped by a limit fails', () => fails({ status: 'stopped' }, 'the run did not finish'));
```

```ts solution
function passed(result: Result): boolean {
  const [refund] = result.refunds;
  return result.status === 'done'
    && result.refunds.length === 1 && refund.cents === 299 && ['ch_2', 'ch_3'].includes(refund.chargeId)
    && result.emails.length === 1 && result.emails[0].to === 'ana@example.com';
}
```

```ts wrong | Checks that some refund exists
function passed(result: Result): boolean {
  return result.status === 'done' && result.refunds.some((r) => r.cents === 299) && result.emails.some((e) => e.to === 'ana@example.com');
}
```

hint: Do not read `answer` at all. Count the refunds and the emails.
why: An agent that says it refunded and did not is the failure users notice last. A check on the state of the world catches it on every run.

## number | compound | Count what reliability costs
see: evaluation

An agent's task takes 12 steps, and each step goes right 95% of the time, independently.

field: The whole task succeeds || 54.0 || 1% || %
field: A customer uses it 5 times and all 5 succeed || 4.6 || 3% || %
field: Success each step needs for the whole task to reach 90% || 99.13 || 0.1% || %

hint: Multiply the step's rate by itself once per step.
hint: For the last one, take the twelfth root of 0.90.
why: A step that looks good gives a task that fails almost half the time. Shortening the task and catching wrong steps early buy more than another retry.
