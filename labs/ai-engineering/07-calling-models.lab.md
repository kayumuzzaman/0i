---
title: Build the layer between your app and a model API
minutes: 40
goal: Parse a stream cut at awkward places, translate Claude's events, sort failures, and repair a request that never hits the prompt cache.
---
You own the layer between Lore and the model APIs. It has to cope with a network that splits text anywhere, an error that arrives after HTTP 200, and a bill that nobody reads until the end of the month.

The streams here are EXAMPLE recordings written in the documented wire format. No model is called and you need no key.

## code | sse | Parse a stream that is cut anywhere
see: streaming

Write `makeParser()`. It returns `push(chunk)`, which takes the next piece of text from the network and returns the events that are **now complete**.

A line ends with `\n` or `\r\n`. `event:` sets the event's name (`null` if there is none). `data:` adds a line of data; several data lines are joined with `\n`. One space after the colon is not part of the value. A line that starts with `:` is a comment. A blank line ends the event, and an event without data is not handed out.

```ts setup
interface SseEvent { event: string | null; data: string }
const WIRE = 'event: message_start\ndata: {"a":1}\n\n: keep-alive\n\nevent: content_block_delta\r\ndata: {"text":"Pin"}\r\n\r\ndata: one\ndata: two\n\ndata: [DONE]\n\n';
```

```ts starter
function makeParser(): (chunk: string) => SseEvent[] {
  // Each read from the network is surely a whole number of lines.
  return (chunk) => chunk.split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => ({ event: null, data: line.slice(5) }));
}
```

```ts tests
const EXPECTED: SseEvent[] = [
  { event: 'message_start', data: '{"a":1}' },
  { event: 'content_block_delta', data: '{"text":"Pin"}' },
  { event: null, data: 'one\ntwo' },
  { event: null, data: '[DONE]' },
];
const feed = (chunks: string[]) => { const push = makeParser(); return chunks.flatMap((c) => push(c)); };
test('the whole recording in one read', () => { assert.deepEqual(feed([WIRE]), EXPECTED); });
test('cut into two reads at every possible place', () => {
  for (let i = 1; i < WIRE.length; i += 1) assert.deepEqual(feed([WIRE.slice(0, i), WIRE.slice(i)]), EXPECTED, `cut after ${JSON.stringify(WIRE.slice(Math.max(0, i - 12), i))}`);
});
test('one character per read', () => { assert.deepEqual(feed([...WIRE]), EXPECTED); });
test('an event is not handed out before its blank line', () => {
  const push = makeParser();
  assert.deepEqual(push('data: {"text":"Pi'), []);
  assert.deepEqual(push('n"}\n'), [], 'the line is complete, the event is not');
  assert.deepEqual(push('\n'), [{ event: null, data: '{"text":"Pin"}' }]);
});
test('only one space after the colon is dropped', () => {
  assert.deepEqual(feed(['data:  two spaces \n\ndata:none\n\n']), [{ event: null, data: ' two spaces ' }, { event: null, data: 'none' }]);
});
```

```ts solution
function makeParser(): (chunk: string) => SseEvent[] {
  let buffer = '';
  let event: string | null = null;
  let data: string[] = [];
  return (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop()!; // the unfinished line waits for the next read
    const out: SseEvent[] = [];
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '');
      if (line === '') {
        if (data.length > 0) out.push({ event, data: data.join('\n') });
        event = null; data = [];
      } else if (line.startsWith('event:')) event = line.slice(6).replace(/^ /, '');
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    return out;
  };
}
```

```ts wrong | Forgets everything between two reads
function makeParser(): (chunk: string) => SseEvent[] {
  return (chunk) => {
    const out: SseEvent[] = [];
    for (const block of chunk.replace(/\r/g, '').split('\n\n')) {
      const lines = block.split('\n');
      const data = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, ''));
      const name = lines.find((l) => l.startsWith('event:'));
      if (data.length > 0) out.push({ event: name ? name.slice(6).replace(/^ /, '') : null, data: data.join('\n') });
    }
    return out;
  };
}
```

```ts wrong | Hands out every data line as soon as it arrives
function makeParser(): (chunk: string) => SseEvent[] {
  let buffer = '';
  let event: string | null = null;
  return (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    const out: SseEvent[] = [];
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '');
      if (line === '') event = null;
      else if (line.startsWith('event:')) event = line.slice(6).replace(/^ /, '');
      else if (line.startsWith('data:')) out.push({ event, data: line.slice(5).replace(/^ /, '') });
    }
    return out;
  };
}
```

```ts wrong | Trims the value and eats spaces that belong to it
function makeParser(): (chunk: string) => SseEvent[] {
  let buffer = '';
  let event: string | null = null;
  let data: string[] = [];
  return (chunk) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop()!; // the unfinished line waits for the next read
    const out: SseEvent[] = [];
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '');
      if (line === '') {
        if (data.length > 0) out.push({ event, data: data.join('\n') });
        event = null; data = [];
      } else if (line.startsWith('event:')) event = line.slice(6).replace(/^ /, '');
      else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    return out;
  };
}
```

hint: Keep three things outside `push`: the text of the unfinished line, the event name and the data lines.
hint: `buffer.split('\n')` gives the complete lines plus one last piece that is not complete yet. `pop()` it back into the buffer.
why: A parser that works on your laptop, where each read happens to hold whole events, drops words on a slow mobile network. Those reports are very hard to reproduce.

## code | translate | Turn Claude's events into one result
see: layer

Write `translate(events)` for the parsed `data` objects of one Claude stream.

- `text`: all `text_delta` pieces, joined.
- `inputTokens`: **all** input, which is `input_tokens` plus both cache fields of `message_start`. `outputTokens`: from `message_delta`, where the count is a running total.
- `toolCalls`: one entry per `tool_use` block that was **closed** by `content_block_stop`. Its arguments are the joined `partial_json` text.
- `stopReason`: `end_turn` and `stop_sequence` → `'stop'`; `max_tokens` and `model_context_window_exceeded` → `'length'`; `tool_use` → `'tool_calls'`; anything else, or nothing, → `'error'`.
- An `error` event throws an `Error` with the server's message. Ignore every type you do not know.

```ts setup
type Ev =
  | { type: 'message_start'; message: { usage: { input_tokens: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } } }
  | { type: 'content_block_start'; index: number; content_block: { type: string; name?: string } }
  | { type: 'content_block_delta'; index: number; delta: { type: string; text?: string; partial_json?: string; thinking?: string } }
  | { type: 'content_block_stop'; index: number }
  | { type: 'message_delta'; delta: { stop_reason: string | null }; usage: { output_tokens: number } }
  | { type: 'message_stop' }
  | { type: 'ping' }
  | { type: 'error'; error: { type: string; message: string } };
interface Result { text: string; stopReason: 'stop' | 'length' | 'tool_calls' | 'error'; inputTokens: number; outputTokens: number; toolCalls: { name: string; arguments: string }[] }

const start: Ev = { type: 'message_start', message: { usage: { input_tokens: 60, cache_creation_input_tokens: 0, cache_read_input_tokens: 8500 } } };
const open = (index: number, type: string, name?: string): Ev => ({ type: 'content_block_start', index, content_block: { type, name } });
const say = (index: number, text: string): Ev => ({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } });
const args = (index: number, partial_json: string): Ev => ({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json } });
const close = (index: number): Ev => ({ type: 'content_block_stop', index });
const end = (stop_reason: string, output_tokens: number): Ev => ({ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens } });
```

```ts starter
function translate(events: Ev[]): Result {
  const out: Result = { text: '', stopReason: 'stop', inputTokens: 0, outputTokens: 0, toolCalls: [] };
  for (const e of events) {
    if (e.type === 'message_start') out.inputTokens = e.message.usage.input_tokens;
    if (e.type === 'content_block_delta') out.text += e.delta.text ?? '';
  }
  return out;
}
```

```ts tests
test('text, stop reason and the whole input', () => {
  const r = translate([start, open(0, 'text'), say(0, 'Pinning '), { type: 'ping' }, say(0, 'helps.'), close(0), end('end_turn', 41), { type: 'message_stop' }]);
  assert.deepEqual(r, { text: 'Pinning helps.', stopReason: 'stop', inputTokens: 8560, outputTokens: 41, toolCalls: [] });
});
test('thinking blocks and unknown events leave no trace', () => {
  const thinking: Ev = { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'secret' } };
  const fromTheFuture = { type: 'brand_new_event' } as unknown as Ev;
  assert.equal(translate([start, open(0, 'thinking'), thinking, close(0), open(1, 'text'), say(1, 'Yes.'), fromTheFuture, close(1), end('end_turn', 9)]).text, 'Yes.');
});
test('a cut-off answer is length, and an unfamiliar ending is an error', () => {
  assert.equal(translate([start, open(0, 'text'), say(0, 'Pin'), end('max_tokens', 1)]).stopReason, 'length');
  assert.equal(translate([start, end('model_context_window_exceeded', 1)]).stopReason, 'length');
  assert.equal(translate([start, end('pause_turn', 1)]).stopReason, 'error', 'pause_turn is not a finished answer');
  assert.equal(translate([start, open(0, 'text'), say(0, 'Pin')]).stopReason, 'error', 'the stream just stopped: no reason at all');
});
test('a tool call is handed over only when its block is closed', () => {
  const whole = translate([start, open(0, 'tool_use', 'refund'), args(0, '{"order":'), args(0, '"A-17"}'), close(0), end('tool_use', 20)]);
  assert.deepEqual(whole.toolCalls, [{ name: 'refund', arguments: '{"order":"A-17"}' }]);
  assert.equal(whole.stopReason, 'tool_calls');
  const cut = translate([start, open(0, 'tool_use', 'refund'), args(0, '{"order":"A-1'), end('max_tokens', 20)]);
  assert.deepEqual(cut.toolCalls, [], 'half an order number must never reach the refund tool');
});
test('an error after HTTP 200 is a failure, not a short answer', () => {
  assert.throws(() => translate([start, open(0, 'text'), say(0, 'Pin'), { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]), /Overloaded/);
});
test('the other natural end, and a count that is a running total', () => {
  const r = translate([start, open(0, 'text'), say(0, 'Yes'), close(0), end('stop_sequence', 5), end('stop_sequence', 12)]);
  assert.equal(r.stopReason, 'stop');
  assert.equal(r.outputTokens, 12, 'each message_delta reports the total so far, so do not add them');
});
```

```ts solution
const STOPS: Record<string, Result['stopReason']> = { end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', model_context_window_exceeded: 'length', tool_use: 'tool_calls' };

function translate(events: Ev[]): Result {
  const out: Result = { text: '', stopReason: 'error', inputTokens: 0, outputTokens: 0, toolCalls: [] };
  const open = new Map<number, { name: string; arguments: string }>();
  for (const e of events) {
    if (e.type === 'message_start') {
      const u = e.message.usage;
      out.inputTokens = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    } else if (e.type === 'content_block_start' && e.content_block.type === 'tool_use') {
      open.set(e.index, { name: e.content_block.name!, arguments: '' });
    } else if (e.type === 'content_block_delta') {
      if (e.delta.type === 'text_delta') out.text += e.delta.text;
      const tool = open.get(e.index);
      if (tool && e.delta.type === 'input_json_delta') tool.arguments += e.delta.partial_json;
    } else if (e.type === 'content_block_stop') {
      const tool = open.get(e.index);
      if (tool) out.toolCalls.push(tool);
    } else if (e.type === 'message_delta') {
      out.stopReason = STOPS[e.delta.stop_reason ?? ''] ?? 'error';
      out.outputTokens = e.usage.output_tokens;
    } else if (e.type === 'error') throw new Error(e.error.message);
  }
  return out;
}
```

```ts wrong | Counts only input_tokens, so a cached request looks almost free
function translate(events: Ev[]): Result {
  const out: Result = { text: '', stopReason: 'error', inputTokens: 0, outputTokens: 0, toolCalls: [] };
  const open = new Map<number, { name: string; arguments: string }>();
  for (const e of events) {
    if (e.type === 'message_start') out.inputTokens = e.message.usage.input_tokens;
    else if (e.type === 'content_block_start' && e.content_block.type === 'tool_use') open.set(e.index, { name: e.content_block.name!, arguments: '' });
    else if (e.type === 'content_block_delta') {
      out.text += e.delta.text ?? '';
      const tool = open.get(e.index);
      if (tool) tool.arguments += e.delta.partial_json ?? '';
    } else if (e.type === 'content_block_stop') { const t = open.get(e.index); if (t) out.toolCalls.push(t); }
    else if (e.type === 'message_delta') {
      const r = e.delta.stop_reason;
      out.stopReason = r === 'end_turn' ? 'stop' : r === 'tool_use' ? 'tool_calls' : r === 'max_tokens' || r === 'model_context_window_exceeded' ? 'length' : 'error';
      out.outputTokens = e.usage.output_tokens;
    } else if (e.type === 'error') throw new Error(e.error.message);
  }
  return out;
}
```

```ts wrong | Returns every tool call it saw start, closed or not
function translate(events: Ev[]): Result {
  const out: Result = { text: '', stopReason: 'error', inputTokens: 0, outputTokens: 0, toolCalls: [] };
  const open = new Map<number, { name: string; arguments: string }>();
  for (const e of events) {
    if (e.type === 'message_start') {
      const u = e.message.usage;
      out.inputTokens = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    } else if (e.type === 'content_block_start' && e.content_block.type === 'tool_use') {
      const tool = { name: e.content_block.name!, arguments: '' };
      open.set(e.index, tool);
      out.toolCalls.push(tool);
    } else if (e.type === 'content_block_delta') {
      out.text += e.delta.text ?? '';
      const tool = open.get(e.index);
      if (tool) tool.arguments += e.delta.partial_json ?? '';
    } else if (e.type === 'message_delta') {
      const r = e.delta.stop_reason;
      out.stopReason = r === 'end_turn' ? 'stop' : r === 'tool_use' ? 'tool_calls' : r === 'max_tokens' || r === 'model_context_window_exceeded' ? 'length' : 'error';
      out.outputTokens = e.usage.output_tokens;
    } else if (e.type === 'error') throw new Error(e.error.message);
  }
  return out;
}
```

```ts wrong | Adds up the output counts, which are already running totals
const STOPS: Record<string, Result['stopReason']> = { end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', model_context_window_exceeded: 'length', tool_use: 'tool_calls' };

function translate(events: Ev[]): Result {
  const out: Result = { text: '', stopReason: 'error', inputTokens: 0, outputTokens: 0, toolCalls: [] };
  const open = new Map<number, { name: string; arguments: string }>();
  for (const e of events) {
    if (e.type === 'message_start') {
      const u = e.message.usage;
      out.inputTokens = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    } else if (e.type === 'content_block_start' && e.content_block.type === 'tool_use') {
      open.set(e.index, { name: e.content_block.name!, arguments: '' });
    } else if (e.type === 'content_block_delta') {
      if (e.delta.type === 'text_delta') out.text += e.delta.text;
      const tool = open.get(e.index);
      if (tool && e.delta.type === 'input_json_delta') tool.arguments += e.delta.partial_json;
    } else if (e.type === 'content_block_stop') {
      const tool = open.get(e.index);
      if (tool) out.toolCalls.push(tool);
    } else if (e.type === 'message_delta') {
      out.stopReason = STOPS[e.delta.stop_reason ?? ''] ?? 'error';
      out.outputTokens += e.usage.output_tokens;
    } else if (e.type === 'error') throw new Error(e.error.message);
  }
  return out;
}
```

hint: Start `stopReason` at `'error'`. Only a reason you know may change it.
hint: Keep open tool blocks in a `Map` keyed by `index`, and move one to the result when its block stops.
why: Callers of this function never see an event name. If Claude adds an event or a stop value next month, the layer must neither crash nor report a success that did not happen.

## sort | failures | Sort six failures before you write a retry
see: reliability

Each of these comes back from a provider. Put it where your code should send it.

item: HTTP 400: `temperature` is not supported by this model || Fix the request || Sending the same body again gets the same answer. Drop the setting in the layer and report it.
item: HTTP 429 with `retry-after: 12` || Wait and retry || You are too fast. The server says how long to wait.
item: HTTP 529 `overloaded_error` || Wait and retry || The service is struggling. Back off with jitter and limit the attempts.
item: HTTP 429 for a reached monthly spend cap, with no `retry-after` || Tell a person || It looks like a rate limit, but no amount of waiting fixes it until access resumes.
item: HTTP 429 `credit_balance_exhausted` || Tell a person || A billing problem in rate-limit clothing: someone has to add credit.
item: HTTP 413: the request is too large || Fix the request || The size is yours to change. Trim the history or the document, then send a different request.

why: A retry loop that treats every 429 alike keeps a dead job busy for hours and hides the one message a human needed to see.

## text | cache | Repair a request that never hits the cache
see: caching

Lore sends this to Claude for every question. The bill shows cache writes and no reads. Change the JSON so that **tomorrow's** request, with another date, request ID and question, reads the tool, the instructions and the document from the cache.

Everything must still be sent. Imagine the document is long enough to pass the minimum cacheable size. You mark a block with `"cache_control": {"type": "ephemeral"}`; the prefix is built from `tools`, then `system`, then `messages`, and at most 4 breakpoints are allowed.

```json starter
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 1024,
  "cache_control": { "type": "ephemeral" },
  "tools": [
    { "name": "search_docs", "description": "Search the team wiki", "input_schema": { "type": "object", "properties": {} } }
  ],
  "system": [
    { "type": "text", "text": "Today is 2026-12-23. Request ID 7f3a." },
    { "type": "text", "text": "You are Lore. Answer only from the document and name the section." }
  ],
  "messages": [
    { "role": "user", "content": [
      { "type": "text", "text": "<document>Release policy, sections 1 to 40</document>" },
      { "type": "text", "text": "Why do we pin a model version?" }
    ] }
  ]
}
```

```ts tests
type Block = { key: string; marked: boolean };
const PARTS = ['search_docs', 'You are Lore', '<document>', '2026-12-23', '7f3a', 'Why do we pin'];
function blocks(json: string): Block[] {
  let body: any;
  try { body = JSON.parse(json); } catch (e) { throw new Error(`this is not valid JSON: ${(e as Error).message}`); }
  const list = (v: any): any[] => (v === undefined ? [] : typeof v === 'string' ? [{ type: 'text', text: v }] : v);
  const all: { part: any; where: string }[] = [
    ...list(body.tools).map((part) => ({ part, where: 'tools' })),
    ...list(body.system).map((part) => ({ part, where: 'system' })),
    ...(body.messages ?? []).flatMap((m: any) => list(m.content).map((part) => ({ part, where: String(m.role) }))),
  ];
  const out = all.map(({ part, where }) => { const { cache_control, ...rest } = part; return { key: `${where} ${JSON.stringify(rest)}`, marked: cache_control !== undefined }; });
  if (body.cache_control && out.length > 0) out[out.length - 1].marked = true;
  return out;
}
const tomorrow = (json: string) => json.replaceAll('2026-12-23', '2026-12-24').replaceAll('7f3a', 'c04b').replaceAll('Why do we pin a model version?', 'Who approves a release?');
/** Text that the second request can read back: the longest marked prefix that is identical in both. */
function cachedText(): string {
  const first = blocks(answer);
  const second = blocks(tomorrow(answer));
  let read = 0;
  for (let i = 0; i < first.length && first[i].key === second[i]?.key; i += 1) if (first[i].marked) read = i + 1;
  return first.slice(0, read).map((b) => b.key).join('\n');
}
test('everything is still sent', () => {
  const sent = blocks(answer).map((b) => b.key).join('\n');
  assert.deepEqual(PARTS.filter((p) => !sent.includes(p)), [], 'parts that went missing');
});
test('no more than 4 breakpoints', () => { assert.ok(blocks(answer).filter((b) => b.marked).length <= 4, 'too many cache_control marks'); });
test('tomorrow reads the tool and the instructions', () => {
  const read = cachedText();
  assert.ok(read.includes('search_docs') && read.includes('You are Lore'), 'nothing useful is read back. What changes before the first marked block that the two requests share?');
});
test('tomorrow reads the document too', () => { assert.ok(cachedText().includes('<document>'), 'the document is processed again at full price. It needs a breakpoint after it, with nothing that changes before it'); });
```

```json solution
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 1024,
  "tools": [
    { "name": "search_docs", "description": "Search the team wiki", "input_schema": { "type": "object", "properties": {} } }
  ],
  "system": [
    { "type": "text", "text": "You are Lore. Answer only from the document and name the section." }
  ],
  "messages": [
    { "role": "user", "content": [
      { "type": "text", "text": "<document>Release policy, sections 1 to 40</document>", "cache_control": { "type": "ephemeral" } },
      { "type": "text", "text": "Today is 2026-12-23. Request ID 7f3a." },
      { "type": "text", "text": "Why do we pin a model version?" }
    ] }
  ]
}
```

```json wrong | Moves the date but keeps only the automatic breakpoint, which lands on the question
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 1024,
  "cache_control": { "type": "ephemeral" },
  "tools": [
    { "name": "search_docs", "description": "Search the team wiki", "input_schema": { "type": "object", "properties": {} } }
  ],
  "system": [
    { "type": "text", "text": "You are Lore. Answer only from the document and name the section." }
  ],
  "messages": [
    { "role": "user", "content": [
      { "type": "text", "text": "<document>Release policy, sections 1 to 40</document>" },
      { "type": "text", "text": "Today is 2026-12-23. Request ID 7f3a." },
      { "type": "text", "text": "Why do we pin a model version?" }
    ] }
  ]
}
```

```json wrong | Marks the document and leaves the date at the top of the system prompt
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 1024,
  "tools": [
    { "name": "search_docs", "description": "Search the team wiki", "input_schema": { "type": "object", "properties": {} } }
  ],
  "system": [
    { "type": "text", "text": "Today is 2026-12-23. Request ID 7f3a." },
    { "type": "text", "text": "You are Lore. Answer only from the document and name the section." }
  ],
  "messages": [
    { "role": "user", "content": [
      { "type": "text", "text": "<document>Release policy, sections 1 to 40</document>", "cache_control": { "type": "ephemeral" } },
      { "type": "text", "text": "Why do we pin a model version?" }
    ] }
  ]
}
```

hint: The cache matches from the very first byte. Anything that changes spoils everything after it.
hint: Move the date and the ID behind the document, and put `cache_control` on the document block. The top-level marker sits on the last block, which is the question.
why: With Claude Sonnet 5.5's rates and the chapter's counts, 1,000 questions cost $0.97 of input on a hit, $17.12 with no caching and $21.37 when every request writes and nothing reads.
