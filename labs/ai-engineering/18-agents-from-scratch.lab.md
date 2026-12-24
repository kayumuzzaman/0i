---
title: Give your agent its brakes
minutes: 45
goal: Write the agent loop, catch it going round in circles, stop it on budget and hold a refund until a person approves.
---
An agent is a loop around a model: it asks, runs the tool the model chose, records the observation and asks again. The loop is short. Most of the work is deciding when it must not continue.

The model here is a script of replies with EXAMPLE token counts. No model is called.

## code | loop | The loop, with a step limit
see: mental-model

Write `runAgent(model, tools, task, maxSteps)`.

- `history` starts as `[{ role: 'user', content: task }]`.
- Each step calls `model(history)` once. A reply with `answer` ends the run: return `{ status: 'done', answer, history }`.
- A reply with `call` must be appended as `{ role: 'assistant', content: <the call as JSON> }`, then the tool's result as `{ role: 'tool', content: <result as JSON> }`. An unknown tool is an observation `{"error": "..."}`, not a crash.
- After `maxSteps` model calls without an answer, return `{ status: 'step_limit', answer: null, history }`.

```ts setup
interface Call { name: string; args: Record<string, unknown> }
type Reply = { answer: string } | { call: Call };
interface Message { role: 'user' | 'assistant' | 'tool'; content: string }
type Model = (history: Message[]) => Reply;
type Tools = Record<string, (args: Record<string, unknown>) => unknown>;
const TOOLS: Tools = { check_service: () => ({ status: 'degraded', p99_ms: 4200 }) };
const script = (...replies: Reply[]): Model => {
  let i = 0;
  return () => {
    if (i > 20) throw new Error('the loop never stops');
    return replies[Math.min(i++, replies.length - 1)]!;
  };
};
const CHECK: Reply = { call: { name: 'check_service', args: { service: 'relay' } } };
```

```ts starter
function runAgent(model: Model, tools: Tools, task: string, maxSteps: number) {
  const history: Message[] = [{ role: 'user', content: task }];
  const reply = model(history);
  return { status: 'done', answer: 'answer' in reply ? reply.answer : null, history };
}
```

```ts tests
test('it acts, observes and then answers', () => {
  const r = runAgent(script(CHECK, { answer: 'relay is degraded' }), TOOLS, 'Why are webhooks late?', 5);
  assert.equal(r.status, 'done');
  assert.equal(r.answer, 'relay is degraded');
  assert.deepEqual(r.history.map((m) => m.role), ['user', 'assistant', 'tool']);
  assert.match(r.history[2]!.content, /4200/);
});
test('a model that never answers is stopped at the limit', () => {
  const r = runAgent(script(CHECK), TOOLS, 'x', 4);
  assert.equal(r.status, 'step_limit');
  assert.equal(r.answer, null);
  assert.equal(r.history.length, 9, 'four calls and four observations after the task');
});
test('an unknown tool becomes something the model can read', () => {
  const r = runAgent(script({ call: { name: 'reboot', args: {} } }, { answer: 'ok' }), TOOLS, 'x', 3);
  assert.equal(r.status, 'done');
  assert.match(r.history[2]!.content, /error/);
});
test('a name every object inherits is not a tool', () => {
  const r = runAgent(script({ call: { name: 'constructor', args: {} } }, { answer: 'ok' }), TOOLS, 'x', 3);
  assert.match(r.history[2]!.content, /error/, 'the model chooses the name, so look only at your own tools');
});
```

```ts solution
function runAgent(model: Model, tools: Tools, task: string, maxSteps: number) {
  const history: Message[] = [{ role: 'user', content: task }];
  for (let step = 0; step < maxSteps; step++) {
    const reply = model(history);
    if ('answer' in reply) return { status: 'done', answer: reply.answer, history };
    const tool = Object.hasOwn(tools, reply.call.name) ? tools[reply.call.name] : undefined;
    const result = tool ? tool(reply.call.args) : { error: `no tool called ${reply.call.name}` };
    history.push({ role: 'assistant', content: JSON.stringify(reply.call) });
    history.push({ role: 'tool', content: JSON.stringify(result) });
  }
  return { status: 'step_limit', answer: null, history };
}
```

```ts wrong | Runs the tool but never shows the model the result
function runAgent(model: Model, tools: Tools, task: string, maxSteps: number) {
  const history: Message[] = [{ role: 'user', content: task }];
  for (let step = 0; step < maxSteps; step++) {
    const reply = model(history);
    if ('answer' in reply) return { status: 'done', answer: reply.answer, history };
    tools[reply.call.name]?.(reply.call.args);
  }
  return { status: 'step_limit', answer: null, history };
}
```

```ts wrong | Looks the tool up with a plain index, which also finds inherited names
function runAgent(model: Model, tools: Tools, task: string, maxSteps: number) {
  const history: Message[] = [{ role: 'user', content: task }];
  for (let step = 0; step < maxSteps; step++) {
    const reply = model(history);
    if ('answer' in reply) return { status: 'done', answer: reply.answer, history };
    const tool = tools[reply.call.name];
    const result = tool ? tool(reply.call.args) : { error: `no tool called ${reply.call.name}` };
    history.push({ role: 'assistant', content: JSON.stringify(reply.call) });
    history.push({ role: 'tool', content: JSON.stringify(result) });
  }
  return { status: 'step_limit', answer: null, history };
}
```

hint: A `for` loop up to `maxSteps` gives you the limit for free.
why: The observation is the only way the model learns what happened. Without it, it guesses or asks for the same thing again.

## code | cycle | Catch the agent going in circles
see: exercises

Write `cycleLength(calls)`. It returns the shortest period `L` such that the last `L` calls repeat the `L` calls before them, or `0` if there is none.

Two calls are the same when the name and the arguments are the same. **The order of the keys in the arguments does not matter**, at any depth.

```ts setup
interface Call { name: string; args: unknown }
const a: Call = { name: 'search', args: { q: 'timeout', filter: { service: 'relay', since: 1 } } };
const aAgain: Call = { name: 'search', args: { filter: { since: 1, service: 'relay' }, q: 'timeout' } };
const b: Call = { name: 'check_service', args: { service: 'relay' } };
const c: Call = { name: 'check_service', args: { service: 'billing' } };
```

```ts starter
function cycleLength(calls: Call[]): number {
  const last = JSON.stringify(calls.at(-1));
  return JSON.stringify(calls.at(-2)) === last ? 1 : 0;
}
```

```ts tests
test('the same call twice in a row is a period of 1, whatever the key order', () => {
  assert.equal(cycleLength([b, a, aAgain]), 1);
});
test('ping-pong is a period of 2', () => {
  assert.equal(cycleLength([c, a, b, aAgain, b]), 2);
});
test('a loop of three is found', () => {
  assert.equal(cycleLength([a, b, c, a, b, c]), 3);
});
test('different arguments, or one repeat of an older call, are not a cycle', () => {
  assert.equal(cycleLength([b, c]), 0);
  assert.equal(cycleLength([a, b, c, a]), 0);
  assert.equal(cycleLength([a]), 0);
  assert.equal(cycleLength([]), 0);
});
test('the name, the order of a list and a nested value all count', () => {
  assert.equal(cycleLength([b, { name: 'restart_service', args: b.args }]), 0, 'another tool');
  assert.equal(cycleLength([{ name: 'page', args: { to: ['ana', 'ben'] } }, { name: 'page', args: { to: ['ben', 'ana'] } }]), 0, 'only keys may move, not list items');
  const since = (n: number): Call => ({ name: 'search', args: { filter: { since: n } } });
  assert.equal(cycleLength([since(1), since(2)]), 0, 'a nested value changed');
});
```

```ts solution
function cycleLength(calls: Call[]): number {
  const canon = (v: unknown): string => {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
  };
  const keys = calls.map((c) => `${c.name}:${canon(c.args)}`);
  for (let L = 1; 2 * L <= keys.length; L++) {
    if (keys.slice(-L).every((k, i) => k === keys[keys.length - 2 * L + i])) return L;
  }
  return 0;
}
```

```ts wrong | Compares the arguments as they were written
function cycleLength(calls: Call[]): number {
  const keys = calls.map((c) => JSON.stringify(c));
  for (let L = 1; 2 * L <= keys.length; L++) {
    if (keys.slice(-L).every((k, i) => k === keys[keys.length - 2 * L + i])) return L;
  }
  return 0;
}
```

```ts wrong | Sorts keys with a JSON.stringify key list, which silently drops nested ones
function cycleLength(calls: Call[]): number {
  const keys = calls.map((c) => c.name + JSON.stringify(c.args, Object.keys(c.args as object).sort()));
  for (let L = 1; 2 * L <= keys.length; L++) {
    if (keys.slice(-L).every((k, i) => k === keys[keys.length - 2 * L + i])) return L;
  }
  return 0;
}
```

hint: First turn each call into one string that does not depend on key order: sort the keys, recursively.
hint: For each `L`, compare `keys.slice(-L)` with the `L` entries before it.
why: A model that gets an empty search result often tries the very same search again, or swaps between two. This costs a few lines and saves the whole budget.

## code | gate | Hold the refund until a person says yes
see: exercises

Write `gate(call, decision, execute)`, where `decision` is `'approve'`, `'reject'` or `null` (nobody has decided yet).

- A call to any tool not in `PROTECTED` runs: return `{ status: 'ran', observation }`, where `observation` is what `execute(call)` returned.
- A protected call with `null` returns `{ status: 'paused_for_approval', observation: null }` and runs nothing.
- `'approve'` runs it. `'reject'` runs nothing and returns status `'rejected'` with an observation `{ error: ... }` that says the operator rejected it, so the model can respond.

```ts setup
interface Call { name: string; args: Record<string, unknown> }
type Decision = 'approve' | 'reject' | null;
const PROTECTED = new Set(['issue_refund', 'drop_table', 'send_email']);
const REFUND: Call = { name: 'issue_refund', args: { amount: 120 } };
```

```ts starter
function gate(call: Call, decision: Decision, execute: (call: Call) => unknown): { status: string; observation: unknown } {
  const observation = execute(call);
  if (PROTECTED.has(call.name) && decision !== 'approve') return { status: 'paused_for_approval', observation };
  return { status: 'ran', observation };
}
```

```ts tests
const trial = (call: Call, decision: Decision) => {
  let ran = 0;
  const result = gate(call, decision, () => { ran++; return { ok: true }; });
  return { ran, ...result };
};
test('reading runs without asking', () => {
  assert.deepEqual(trial({ name: 'lookup_invoice', args: {} }, null), { ran: 1, status: 'ran', observation: { ok: true } });
});
test('an undecided refund does not run', () => {
  assert.deepEqual(trial(REFUND, null), { ran: 0, status: 'paused_for_approval', observation: null });
});
test('an approved refund runs once', () => {
  assert.equal(trial(REFUND, 'approve').ran, 1);
});
test('a rejected refund does not run, and the model is told', () => {
  const r = trial(REFUND, 'reject');
  assert.equal(r.ran, 0);
  assert.equal(r.status, 'rejected');
  assert.match(String((r.observation as { error?: string }).error), /reject/i);
});
```

```ts solution
function gate(call: Call, decision: Decision, execute: (call: Call) => unknown): { status: string; observation: unknown } {
  if (PROTECTED.has(call.name)) {
    if (decision === null) return { status: 'paused_for_approval', observation: null };
    if (decision === 'reject') return { status: 'rejected', observation: { error: `the operator rejected ${call.name}` } };
  }
  return { status: 'ran', observation: execute(call) };
}
```

```ts wrong | Treats a rejection as one more pause
function gate(call: Call, decision: Decision, execute: (call: Call) => unknown): { status: string; observation: unknown } {
  if (PROTECTED.has(call.name) && decision !== 'approve') return { status: 'paused_for_approval', observation: null };
  return { status: 'ran', observation: execute(call) };
}
```

hint: Decide before you call `execute`. A check after the side effect protects nothing.
why: A pause keeps the money where it is, and a rejection the model can read lets the run finish with an explanation instead of hanging.
