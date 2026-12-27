---
title: Find the stage that broke the answer
minutes: 45
goal: Total a trace, encode an attribute the OTLP/JSON way, blame the earliest failing stage and raise a drift alert from a day of query vectors.
---
A user asked the copilot how to reset their SSO password. The server returned 200 OK, no alarm fired, and the answer was wrong. All you have is the trace.

The spans are small hand-written objects using the GenAI names from this chapter. No collector or model is involved.

## code | totals | Add up a trace
see: metrics

Write `summarise(spans)`. Return `{ durationMs, inputTokens, outputTokens, failed }`:

- `durationMs` is the duration of the root span (the one with no `parentId`)
- the token counts add up `gen_ai.usage.input_tokens` and `gen_ai.usage.output_tokens`
- `failed` lists the ids of spans with status `'ERROR'`, in order

```ts setup
interface Span {
  id: string;
  parentId?: string;
  name: string;
  durationMs: number;
  status: 'OK' | 'ERROR';
  attributes: Record<string, number>;
}
const span = (id: string, name: string, durationMs: number, attributes: Record<string, number> = {}, status: 'OK' | 'ERROR' = 'OK'): Span =>
  ({ id, parentId: id === 'root' ? undefined : 'root', name, durationMs, status, attributes });
const usage = (i: number, o: number) => ({ 'gen_ai.usage.input_tokens': i, 'gen_ai.usage.output_tokens': o });
const trace: Span[] = [
  span('root', 'POST /agent/solve', 1840),
  span('rag', 'retrieval', 160, { hits: 4 }),
  span('llm1', 'chat claude-sonnet-5-5', 980, usage(820, 140)),
  span('tool', 'execute_tool fetch_cluster_logs', 210, {}, 'ERROR'),
  span('llm2', 'chat claude-sonnet-5-5', 390, usage(1040, 280)),
];
```

```ts starter
function summarise(spans: Span[]) {
  return {
    durationMs: spans.reduce((sum, s) => sum + s.durationMs, 0),
    inputTokens: 0,
    outputTokens: 0,
    failed: [] as string[],
  };
}
```

```ts tests
test('duration comes from the root span, not from adding spans up', () => {
  assert.equal(summarise(trace).durationMs, 1840);
});
test('tokens are summed across both model calls', () => {
  const s = summarise(trace);
  assert.equal(s.inputTokens, 1860);
  assert.equal(s.outputTokens, 420);
});
test('a failed tool is reported even though the request succeeded', () => {
  assert.deepEqual(summarise(trace).failed, ['tool']);
});
test('the root is found by its missing parent, wherever it is in the list', () => {
  const late = [span('audit', 'write_audit_log', 2500), span('root', 'POST /agent/solve', 1840, {}, 'ERROR')];
  assert.equal(summarise(late).durationMs, 1840, 'spans arrive as they finish, and a background span can outlast the root');
  assert.deepEqual(summarise(late).failed, ['root'], 'the root can fail too');
});
test('every span with usage counts, not only the chat spans', () => {
  const s = summarise([...trace, span('emb', 'embeddings text-embedding-3-small', 40, { 'gen_ai.usage.input_tokens': 12 })]);
  assert.equal(s.inputTokens, 1872);
  assert.equal(s.outputTokens, 420);
});
```

```ts solution
function summarise(spans: Span[]) {
  const sum = (key: string) => spans.reduce((total, s) => total + (s.attributes[key] ?? 0), 0);
  return {
    durationMs: spans.find((s) => s.parentId === undefined)?.durationMs ?? 0,
    inputTokens: sum('gen_ai.usage.input_tokens'),
    outputTokens: sum('gen_ai.usage.output_tokens'),
    failed: spans.filter((s) => s.status === 'ERROR').map((s) => s.id),
  };
}
```

```ts wrong | Adds the durations of nested spans, counting the same time twice
function summarise(spans: Span[]) {
  const sum = (key: string) => spans.reduce((total, s) => total + (s.attributes[key] ?? 0), 0);
  return {
    durationMs: spans.reduce((total, s) => total + s.durationMs, 0),
    inputTokens: sum('gen_ai.usage.input_tokens'),
    outputTokens: sum('gen_ai.usage.output_tokens'),
    failed: spans.filter((s) => s.status === 'ERROR').map((s) => s.id),
  };
}
```

```ts wrong | Takes the first span in the list for the root
function summarise(spans: Span[]) {
  const sum = (key: string) => spans.reduce((total, s) => total + (s.attributes[key] ?? 0), 0);
  return {
    durationMs: spans[0]?.durationMs ?? 0,
    inputTokens: sum('gen_ai.usage.input_tokens'),
    outputTokens: sum('gen_ai.usage.output_tokens'),
    failed: spans.filter((s) => s.status === 'ERROR').map((s) => s.id),
  };
}
```

hint: The root span already covers everything inside it.
why: The downstream agent may recover from a dead tool and still answer 200. Only the span list shows that something failed.

## code | otlp | Put an attribute on the wire
see: exporting

OTLP/JSON wraps every attribute value in a typed object, and it does not follow the generic JSON rules for integers. Write `anyValue(v)`:

| Value | Encoded as |
|---|---|
| a string | `{ stringValue: v }` |
| a boolean | `{ boolValue: v }` |
| an integer | `{ intValue: "<decimal digits>" }`, a string, because 64-bit integers are decimal strings in OTLP/JSON |
| an array | `{ arrayValue: { values: [...] } }`, each element encoded the same way |

```ts setup
type Value = string | number | boolean | Value[];
```

```ts starter
function anyValue(v: Value): unknown {
  return { value: v };
}
```

```ts tests
test('a port number becomes a decimal string', () => {
  assert.deepEqual(anyValue(11434), { intValue: '11434' });
});
test('strings and booleans keep their type', () => {
  assert.deepEqual(anyValue('chat'), { stringValue: 'chat' });
  assert.deepEqual(anyValue(false), { boolValue: false });
});
test('finish reasons are an array of strings', () => {
  assert.deepEqual(anyValue(['tool_calls']), { arrayValue: { values: [{ stringValue: 'tool_calls' }] } });
});
test('a nanosecond time too big for a float stays exact', () => {
  assert.deepEqual(anyValue(1798362000092000000n as unknown as number), { intValue: '1798362000092000000' });
});
```

```ts solution
function anyValue(v: Value): unknown {
  if (typeof v === 'boolean') return { boolValue: v };
  if (typeof v === 'number' || typeof v === 'bigint') return { intValue: String(v) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(anyValue) } };
  return { stringValue: v };
}
```

```ts wrong | Leaves integers as JSON numbers
function anyValue(v: Value): unknown {
  if (typeof v === 'boolean') return { boolValue: v };
  if (typeof v === 'number' || typeof v === 'bigint') return { intValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(anyValue) } };
  return { stringValue: v };
}
```

```ts wrong | Checks for a number before a boolean, then forgets arrays
function anyValue(v: Value): unknown {
  if (typeof v === 'number') return { intValue: String(v) };
  if (typeof v === 'boolean') return { boolValue: v };
  return { stringValue: String(v) };
}
```

hint: Test `typeof` for boolean, number (and bigint), and `Array.isArray` before you fall back to a string.
why: A nanosecond timestamp has 19 digits and a float holds about 16, so a receiver that reads numbers as floats would round it. That is why OTLP/JSON writes 64-bit integers as strings.

## code | blame | Blame the earliest broken stage
see: root-cause

Write `diagnose(spans)`. Walk the playbook **from upstream to downstream** and return the number of the first stage that shows a fault, or `0` if none does:

| Stage | Fault in the span |
|---|---|
| 2 Retrieval | a `retrieval` span with `hits` equal to 0, or status `ERROR` |
| 4 Model | a `chat …` span with status `ERROR` |
| 5 Tool | an `execute_tool …` span with status `ERROR` |
| 7 Guardrail | a `guardrail …` span with status `ERROR` |

The order of the spans in the array tells you nothing: they arrive as they finish.

```ts setup
interface Span { name: string; status: 'OK' | 'ERROR'; attributes: { hits?: number } }
const s = (name: string, status: 'OK' | 'ERROR' = 'OK', hits?: number): Span => ({ name, status, attributes: { hits } });
```

```ts starter
function diagnose(spans: Span[]): number {
  return spans.some((x) => x.status === 'ERROR') ? 4 : 0;
}
```

```ts tests
test('nothing wrong gives 0', () => {
  assert.equal(diagnose([s('retrieval', 'OK', 3), s('chat m'), s('execute_tool t')]), 0);
});
test('an empty search returns 200 and is still the fault', () => {
  assert.equal(diagnose([s('chat m'), s('retrieval', 'OK', 0)]), 2);
});
test('empty retrieval outranks the guardrail that blocked the invented answer', () => {
  assert.equal(diagnose([s('guardrail egress', 'ERROR'), s('chat m'), s('retrieval', 'OK', 0)]), 2);
});
test('a failing second tool call is found too', () => {
  assert.equal(diagnose([s('retrieval', 'OK', 2), s('execute_tool a'), s('execute_tool b', 'ERROR')]), 5);
});
test('a model error comes before a later tool error', () => {
  assert.equal(diagnose([s('execute_tool a', 'ERROR'), s('chat m', 'ERROR')]), 4);
});
test('a guardrail alone is stage 7, and a search that fails is stage 2', () => {
  assert.equal(diagnose([s('retrieval', 'OK', 3), s('chat m'), s('guardrail egress', 'ERROR')]), 7);
  assert.equal(diagnose([s('retrieval', 'ERROR'), s('chat m', 'ERROR')]), 2);
});
test('a search that did not record its hits is not an empty search', () => {
  assert.equal(diagnose([s('retrieval'), s('execute_tool a', 'ERROR')]), 5, 'missing is not 0');
});
```

```ts solution
function diagnose(spans: Span[]): number {
  const has = (prefix: string, bad: (x: Span) => boolean) => spans.some((x) => x.name.startsWith(prefix) && bad(x));
  const failed = (x: Span) => x.status === 'ERROR';
  if (has('retrieval', (x) => failed(x) || x.attributes.hits === 0)) return 2;
  if (has('chat ', failed)) return 4;
  if (has('execute_tool', failed)) return 5;
  if (has('guardrail', failed)) return 7;
  return 0;
}
```

```ts wrong | Starts at the loudest, most downstream error
function diagnose(spans: Span[]): number {
  const has = (prefix: string, bad: (x: Span) => boolean) => spans.some((x) => x.name.startsWith(prefix) && bad(x));
  const failed = (x: Span) => x.status === 'ERROR';
  if (has('guardrail', failed)) return 7;
  if (has('execute_tool', failed)) return 5;
  if (has('chat ', failed)) return 4;
  if (has('retrieval', (x) => failed(x) || x.attributes.hits === 0)) return 2;
  return 0;
}
```

```ts wrong | Looks for status ERROR only, so an empty search passes as healthy
function diagnose(spans: Span[]): number {
  const has = (prefix: string) => spans.some((x) => x.name.startsWith(prefix) && x.status === 'ERROR');
  if (has('retrieval')) return 2;
  if (has('chat ')) return 4;
  if (has('execute_tool')) return 5;
  if (has('guardrail')) return 7;
  return 0;
}
```

hint: One `if` per stage, in stage order, and each looks at every span with that name.
why: Tuning temperature when retrieval returned nothing wastes a day. The fix belongs where the fault entered.

## code | drift | Notice that the questions changed
see: drift

Write `drift(baseline, window)`. `baseline` is a centroid vector and `window` is a list of query vectors. Return the cosine distance (1 minus cosine similarity) between `baseline` and the centroid (mean) of the window. An empty window has distance 0.

```ts starter
function drift(baseline: number[], window: number[][]): number {
  return 0;
}
```

```ts tests
test('the same questions give almost no distance', () => {
  assert.close(drift([1, 0], [[2, 0], [3, 0]]), 0, 1e-9);
});
test('a new topic moves the centroid away', () => {
  assert.close(drift([1, 0], [[1, 0], [0, 1]]), 1 - Math.SQRT1_2, 1e-9);
});
test('take the centroid first, then one distance', () => {
  assert.close(drift([1, 0], [[1, 1], [1, -1]]), 0, 1e-9);
});
test('an empty window raises no alarm', () => {
  assert.equal(drift([1, 0], []), 0);
});
test('the length of the baseline does not matter', () => {
  assert.close(drift([3, 4], [[3, 4], [6, 8]]), 0, 1e-9);
  assert.close(drift([0, 5], [[1, 0]]), 1, 1e-9);
});
```

```ts solution
function drift(baseline: number[], window: number[][]): number {
  if (window.length === 0) return 0;
  const centre = baseline.map((_, i) => window.reduce((sum, v) => sum + v[i]!, 0) / window.length);
  const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);
  return 1 - dot(baseline, centre) / Math.sqrt(dot(baseline, baseline) * dot(centre, centre));
}
```

```ts wrong | Averages the distance of each query instead of measuring the centroid
function drift(baseline: number[], window: number[][]): number {
  if (window.length === 0) return 0;
  const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);
  return window.reduce((sum, v) => sum + 1 - dot(baseline, v) / Math.sqrt(dot(baseline, baseline) * dot(v, v)), 0) / window.length;
}
```

hint: Average each dimension across the window, then compare that one vector with the baseline.
why: The chapter's alert compares a day's centroid with the launch baseline. It catches a new topic before the complaints do, though a shift that cancels out, as in the third test, stays hidden.
