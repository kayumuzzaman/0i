---
title: Build the harness between a model and your tools
minutes: 35
goal: Turn tool calls into safe results, send them back in the right shape, and repair a tool definition.
---
The model never runs your functions. It asks, your code decides what happens, and your code answers. Here you write that middle part for Kestrel's issue tracker.

The model's turns are recorded by hand in the Responses API shape. No model is called.

## code | execute | Every call gets an answer, even a bad one
see: tool-design

Write `execute(call)`. It returns a `function_call_output` item: `{ type: 'function_call_output', call_id, output }`, where `output` is a JSON string.

- A good call: `output` is the tool's return value.
- It must **never throw**. An unknown tool, `arguments` that are not valid JSON, a missing or non-string `issue_id`, or a tool that throws all give `output` of the form `{"error": "..."}`.
- The error message is for the model, so make it something it can act on. For an unknown tool, name the tools that do exist.

```ts setup
interface Call { type: 'function_call'; call_id: string; name: string; arguments: string }
interface Output { type: 'function_call_output'; call_id: string; output: string }
const TOOLS: Record<string, (args: { issue_id: string }) => unknown> = {
  lookup_issue: ({ issue_id }) => {
    if (issue_id !== 'KES-ISSUE-001') throw new Error(`issue ${issue_id} not found; try a keyword search`);
    return { id: issue_id, title: 'Status filter hides open workspaces', priority: 'P2' };
  },
};
const call = (args: string, name = 'lookup_issue', id = 'call_1'): Call => ({ type: 'function_call', call_id: id, name, arguments: args });
```

```ts starter
function execute(call: Call): Output {
  const args = JSON.parse(call.arguments);
  const value = TOOLS[call.name]!(args);
  return { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(value) };
}
```

```ts tests
const body = (c: Call) => JSON.parse(execute(c).output);
test('a good call returns the issue under the same call_id', () => {
  const out = execute(call('{"issue_id":"KES-ISSUE-001"}'));
  assert.equal(out.type, 'function_call_output');
  assert.equal(out.call_id, 'call_1');
  assert.equal(JSON.parse(out.output).priority, 'P2');
});
test('broken JSON becomes an error record, not a crash', () => {
  assert.ok(typeof body(call('{"issue_id":')).error === 'string');
});
test('a missing or wrongly typed argument is refused before the tool runs', () => {
  for (const bad of ['{}', '{"issue_id":7}', 'null']) {
    assert.match(body(call(bad)).error ?? '', /issue_id/, `${bad}: say which argument is wrong`);
  }
});
test('an unknown tool is answered with the tools that exist', () => {
  assert.match(body(call('{}', 'delete_issue')).error ?? '', /lookup_issue/);
});
test('what the tool complained about reaches the model', () => {
  assert.match(body(call('{"issue_id":"KES-ISSUE-999"}')).error ?? '', /not found/);
});
test('a name that every object inherits is still an unknown tool', () => {
  for (const name of ['constructor', 'toString']) assert.match(body(call('{"issue_id":"x"}', name)).error ?? '', /lookup_issue/, `${name} was treated as a tool`);
});
```

```ts solution
function execute(call: Call): Output {
  const reply = (value: unknown): Output => ({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(value) });
  const tool = Object.hasOwn(TOOLS, call.name) ? TOOLS[call.name] : undefined;
  if (!tool) return reply({ error: `no tool called ${call.name}; available: ${Object.keys(TOOLS).join(', ')}` });
  try {
    const args = JSON.parse(call.arguments);
    if (typeof args?.issue_id !== 'string') return reply({ error: 'issue_id must be a string' });
    return reply(tool(args));
  } catch (e) {
    return reply({ error: (e as Error).message });
  }
}
```

```ts wrong | Catches everything and says only that it failed
function execute(call: Call): Output {
  let value: unknown;
  try { value = TOOLS[call.name]!(JSON.parse(call.arguments)); } catch { value = { error: 'tool failed' }; }
  return { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(value) };
}
```

```ts wrong | Looks the tool up with a plain index, which also finds inherited names
function execute(call: Call): Output {
  const reply = (value: unknown): Output => ({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(value) });
  const tool = TOOLS[call.name];
  if (!tool) return reply({ error: `no tool called ${call.name}; available: ${Object.keys(TOOLS).join(', ')}` });
  try {
    const args = JSON.parse(call.arguments);
    if (typeof args?.issue_id !== 'string') return reply({ error: 'issue_id must be a string' });
    return reply(tool(args));
  } catch (e) {
    return reply({ error: (e as Error).message });
  }
}
```

hint: Check the tool name first, then parse, then check the argument, then run it. Parsing and running belong inside `try`.
hint: `JSON.parse('null')` succeeds, so reading `args.issue_id` needs `args?.issue_id`.
why: A thrown exception ends the run. An error the model can read lets it correct the ID, choose another tool or tell the user.

## code | round-trip | Send the whole turn back, with every result
see: thinking-blocks

One model turn can hold a `reasoning` item and several calls. Write `nextInput(history, turn, run)`, which returns the input for the next request:

1. the old `history`,
2. then **every** item of `turn`, unchanged and in order,
3. then one `function_call_output` per call, in the order of the calls.

`run(call)` is asynchronous and may reject. Run the calls **in parallel**. A rejected call gets `{"error": "..."}` as its output, and its siblings keep their results. Do not change `history`.

```ts setup
type Item =
  | { type: 'message'; role: 'user' | 'assistant'; content: string }
  | { type: 'reasoning'; id: string }
  | { type: 'function_call'; call_id: string; name: string; arguments: string }
  | { type: 'function_call_output'; call_id: string; output: string };
type Call = Extract<Item, { type: 'function_call' }>;
const HISTORY: Item[] = [{ type: 'message', role: 'user', content: 'Compare KES-ISSUE-001 with the latest incident.' }];
const TURN: Item[] = [
  { type: 'reasoning', id: 'rs_1' },
  { type: 'function_call', call_id: 'call_a', name: 'lookup_issue', arguments: '{}' },
  { type: 'function_call', call_id: 'call_b', name: 'latest_incident', arguments: '{}' },
];
```

```ts starter
async function nextInput(history: Item[], turn: Item[], run: (call: Call) => Promise<unknown>): Promise<Item[]> {
  const calls = turn.filter((i): i is Call => i.type === 'function_call');
  const outputs: Item[] = [];
  for (const c of calls) {
    outputs.push({ type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(await run(c)) });
  }
  return [...history, ...calls, ...outputs];
}
```

```ts tests
const ok = async (c: Call) => ({ from: c.name });
test('the reasoning item goes back with the calls, unchanged and in order', async () => {
  const input = await nextInput(HISTORY, TURN, ok);
  assert.deepEqual(input.slice(0, 4), [...HISTORY, ...TURN], 'history first, then the whole turn');
  assert.equal(input.length, 6);
  assert.equal(HISTORY.length, 1, 'do not change the history you were given');
});
test('the calls run in parallel and the outputs keep the order of the calls', async () => {
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const input = await nextInput(HISTORY, TURN, async (c) => {
    if (c.call_id === 'call_a') {
      await Promise.race([gate, (async () => { for (let i = 0; i < 100; i++) await null; throw new Error('call_b never started'); })()]);
    } else release();
    return c.call_id;
  });
  assert.deepEqual(input.slice(4).map((i) => i.type === 'function_call_output' && [i.call_id, i.output]),
    [['call_a', '"call_a"'], ['call_b', '"call_b"']]);
});
test('one failing call does not lose its sibling', async () => {
  const input = await nextInput(HISTORY, TURN, async (c) => {
    if (c.call_id === 'call_a') throw new Error('network down');
    return { id: 'KES-INC-1' };
  });
  const out = input.flatMap((i) => (i.type === 'function_call_output' ? [JSON.parse(i.output)] : []));
  assert.equal(out.length, 2, 'every call needs an output');
  assert.match(out[0].error, /network down/);
  assert.equal(out[1].id, 'KES-INC-1');
});
```

```ts solution
async function nextInput(history: Item[], turn: Item[], run: (call: Call) => Promise<unknown>): Promise<Item[]> {
  const calls = turn.filter((i): i is Call => i.type === 'function_call');
  const outputs = await Promise.all(calls.map(async (c): Promise<Item> => {
    let value: unknown;
    try { value = await run(c); } catch (e) { value = { error: (e as Error).message }; }
    return { type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(value) };
  }));
  return [...history, ...turn, ...outputs];
}
```

```ts wrong | Runs in parallel, but drops the reasoning item
async function nextInput(history: Item[], turn: Item[], run: (call: Call) => Promise<unknown>): Promise<Item[]> {
  const calls = turn.filter((i): i is Call => i.type === 'function_call');
  const outputs = await Promise.all(calls.map(async (c): Promise<Item> => {
    let value: unknown;
    try { value = await run(c); } catch (e) { value = { error: (e as Error).message }; }
    return { type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(value) };
  }));
  return [...history, ...calls, ...outputs];
}
```

hint: `Promise.all` keeps the order of the array you give it, whichever call finishes first.
hint: Catch inside the function you map over the calls, so that one rejection cannot reject the whole group.
why: Reasoning items are part of the model's own history, and a call without an output leaves a request the provider cannot continue.

## text | definition | Repair the tool definition
see: wire-shapes

This is a Responses API function tool with `strict: true`. The API rejects it, and a model reading it would have to guess what it does. Fix it.

- Name it with a verb and the thing it works on.
- Describe when to use it, when not to (`lookup_issue` handles a known ID) and what comes back.
- Strict mode needs `additionalProperties: false` and every property listed in `required`. An optional value is written as a type that also allows `"null"`; an `enum` must then include `null`.
- `status` is one of `open`, `in_progress`, `closed`, or nothing. `query` is required text.

```json starter
{
  "type": "function",
  "function": {
    "name": "issues",
    "description": "Issues",
    "parameters": {
      "type": "object",
      "properties": {
        "query": { "type": "string" },
        "status": { "type": "string" }
      },
      "required": ["query"]
    }
  },
  "strict": true
}
```

```ts tests
const tool = () => JSON.parse(answer);
test('it is flat: name and parameters sit at the top level', () => {
  const t = tool();
  assert.equal(t.type, 'function');
  assert.equal(t.function, undefined, 'the nested "function" object is the Chat Completions shape');
  assert.equal(t.strict, true);
  assert.ok(t.parameters?.properties, 'parameters belongs at the top level');
});
test('the name says what the tool does', () => {
  assert.match(tool().name, /^(search|find|list|query)_\w*issue/);
});
test('the description says what it does, where its boundary is and what returns', () => {
  const d = String(tool().description);
  assert.ok(d.length >= 60, 'one or two real sentences');
  assert.match(d, /lookup_issue/, 'say when to use the other tool instead');
  assert.match(d, /return/i, 'say what comes back');
});
test('the schema meets the two strict-mode rules', () => {
  const p = tool().parameters;
  assert.equal(p.additionalProperties, false);
  assert.deepEqual([...p.required].sort(), ['query', 'status']);
});
test('status can be left empty and cannot be invented', () => {
  const s = tool().parameters.properties.status;
  assert.deepEqual([...s.type].sort(), ['null', 'string']);
  assert.equal(s.enum?.length, 4, 'three statuses and null');
  for (const v of ['open', 'in_progress', 'closed', null]) assert.ok(s.enum.includes(v), `enum is missing ${v}`);
});
test('query is required text, not an optional value', () => {
  assert.equal(tool().parameters.properties.query.type, 'string');
});
```

```json solution
{
  "type": "function",
  "name": "search_issues",
  "description": "Search Kestrel issues by keyword, optionally by status. Use it when you do not know the issue ID; for a known ID call lookup_issue. Returns a short list of id, title and status.",
  "parameters": {
    "type": "object",
    "properties": {
      "query": { "type": "string", "description": "Words to look for in title and body" },
      "status": { "type": ["string", "null"], "enum": ["open", "in_progress", "closed", null], "description": "null for any status" }
    },
    "required": ["query", "status"],
    "additionalProperties": false
  },
  "strict": true
}
```

```json wrong | Makes status optional by leaving it out of required
{
  "type": "function",
  "name": "search_issues",
  "description": "Search Kestrel issues by keyword, optionally by status. Use it when you do not know the issue ID; for a known ID call lookup_issue. Returns a short list of id, title and status.",
  "parameters": {
    "type": "object",
    "properties": {
      "query": { "type": "string" },
      "status": { "type": "string", "enum": ["open", "in_progress", "closed"] }
    },
    "required": ["query"],
    "additionalProperties": false
  },
  "strict": true
}
```

```json wrong | Makes every property nullable, also the one that is required text
{
  "type": "function",
  "name": "search_issues",
  "description": "Search Kestrel issues by keyword, optionally by status. Use it when you do not know the issue ID; for a known ID call lookup_issue. Returns a short list of id, title and status.",
  "parameters": {
    "type": "object",
    "properties": {
      "query": { "type": ["string", "null"], "description": "Words to look for in title and body" },
      "status": { "type": ["string", "null"], "enum": ["open", "in_progress", "closed", null], "description": "null for any status" }
    },
    "required": ["query", "status"],
    "additionalProperties": false
  },
  "strict": true
}
```

hint: Optional in strict mode does not mean "not required". It means "required, and may be null".
why: The name, description and schema are all the model has to choose a tool and fill it in. An enum stops it inventing a status that matches no row.

## sort | which-test | Which check would catch it?
see: evals
Which kind of test catches each of these failures?
item: The tool returns closed issues when asked for open ones || Unit test || Call the function with fixed arguments and check the rows; no model is needed.
item: The model answers from memory and never calls search_issues || Tool-choice eval || Only a recorded prompt with an expected call can show which tool was chosen.
item: A bad ID produces a stack trace and not an error record || Unit test || Error records are part of the tool's own contract.
item: The model passes a title as issue_id || Tool-choice eval || The function is fine; the arguments the model picked are not.
item: A new description makes the model prefer search over lookup for a known ID || Tool-choice eval || Wording changes selection, and only the model's choice reveals it.
why: A correct tool that is never chosen is as useless as a chosen tool that returns rubbish, so you keep both kinds of check.
