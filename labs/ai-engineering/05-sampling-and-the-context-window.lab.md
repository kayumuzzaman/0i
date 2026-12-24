---
title: Control what a model may say and know when it stopped early
minutes: 50
goal: Filter a distribution, repair a request the server refuses, read three providers' stop signals, fit a chat into its window, and force a valid shape.
---
You own the small layer between Lore, the team knowledge copilot, and the model providers. Everything that goes wrong here goes wrong quietly: a cut-off answer that still parses, a history that eats the reply, a setting that no server reads.

All scores and token counts are EXAMPLE values from the chapter, and no model is called.

## code | min-p | Cut the tail with min-p
see: filters

Write `minP(probs, fraction)`. It keeps every token whose probability is at least `fraction` times the **highest** probability in the list. The others become 0. Then it divides by what is left, so that the result sums to 1. The list keeps its length and order, because a position is a token ID.

```ts setup
// Softmax of the chapter's scores 3, 2, 1, 0 and -1 at temperature 1.
const DRINKS = [0.6364, 0.2341, 0.0861, 0.0317, 0.0117]; // tea, coffee, water, juice, moon
```

```ts starter
function minP(probs: number[], fraction: number): number[] {
  return probs.filter((p) => p >= fraction);
}
```

```ts tests
const kept = (row: number[]) => row.map((p, i) => (p > 0 ? i : -1)).filter((i) => i >= 0);
const sum = (row: number[]) => row.reduce((a, b) => a + b, 0);
test('the chapter\'s example: highest 0.9, fraction 0.05, cutoff 0.045', () => {
  assert.deepEqual(kept(minP([0.9, 0.046, 0.044, 0.01], 0.05)), [0, 1], 'positions that survive');
});
test('removed tokens are 0 and the rest sums to 1', () => {
  const row = minP(DRINKS, 0.1);
  assert.equal(row.length, 5, 'a position is a token ID, so the list keeps its length');
  assert.deepEqual(kept(row), [0, 1, 2], 'cutoff 0.0636: tea, coffee and water stay');
  assert.close(sum(row), 1, 1e-9, 'sum of the result');
  assert.close(row[0], 0.6652, 0.0005, 'tea after dividing by the mass that is left');
});
test('it adapts to a flat distribution', () => {
  assert.deepEqual(kept(minP([0.26, 0.25, 0.25, 0.24], 0.5)), [0, 1, 2, 3], 'every token is at least half as likely as the best one');
});
test('a fraction of 0 switches the filter off', () => { minP(DRINKS, 0).forEach((p, i) => assert.close(p, DRINKS[i], 1e-3)); });
test('a token exactly on the cutoff stays', () => {
  assert.deepEqual(kept(minP([0.5, 0.25, 0.25], 0.5)), [0, 1, 2], 'at least fraction times the highest');
});
```

```ts solution
function minP(probs: number[], fraction: number): number[] {
  const cutoff = fraction * Math.max(...probs);
  const kept = probs.map((p) => (p >= cutoff ? p : 0));
  const mass = kept.reduce((a, b) => a + b, 0);
  return kept.map((p) => p / mass);
}
```

```ts wrong | Uses the fraction as a fixed limit instead of a share of the best token
function minP(probs: number[], fraction: number): number[] {
  const kept = probs.map((p) => (p >= fraction ? p : 0));
  const mass = kept.reduce((a, b) => a + b, 0);
  return kept.map((p) => p / mass);
}
```

```ts wrong | Removes the tail and forgets to normalise again
function minP(probs: number[], fraction: number): number[] {
  const cutoff = fraction * Math.max(...probs);
  return probs.map((p) => (p >= cutoff ? p : 0));
}
```

```ts wrong | Drops the token that sits exactly on the cutoff
function minP(probs: number[], fraction: number): number[] {
  const cutoff = fraction * Math.max(...probs);
  const kept = probs.map((p) => (p > cutoff ? p : 0));
  const mass = kept.reduce((a, b) => a + b, 0);
  return kept.map((p) => p / mass);
}
```

hint: Work out the cutoff first: `fraction * Math.max(...probs)`.
hint: Use `map` and put 0 where a token is removed. `filter` would move every later token to a new ID.
why: When the model is sure, min-p leaves almost nothing but the best token. When it is unsure, many tokens stay in play. Top-p measures the total instead, so the two filters can disagree about the same tail.

## text | request | Repair a request that the server refuses
see: capabilities

This Chat Completions request worked for years with an older model. With `gpt-6.2-sol` it fails, or it comes back empty with `finish_reason: "length"`. Repair the JSON:

- Leave out the sampling settings that the GPT-6.2 guide tells you to omit: `temperature`, `top_p`, `logprobs` and `top_logprobs`.
- Replace the deprecated `max_tokens`. Its successor, `max_completion_tokens`, caps the visible text **plus** the reasoning.
- Give it room. The answer needs up to 300 tokens. On this prompt you have seen up to 1,500 reasoning tokens. Add a margin of at least 200, and stay at or below 4,000 so that a runaway reply stays cheap.

```json starter
{
  "model": "gpt-6.2-sol",
  "messages": [
    { "role": "user", "content": "Summarise the incident in three sentences." }
  ],
  "temperature": 0,
  "top_p": 1,
  "max_tokens": 300
}
```

```ts tests
type Body = { model?: string; messages?: { role: string; content: string }[]; [key: string]: unknown };
const parse = (): Body => { try { return JSON.parse(answer); } catch (e) { throw new Error(`this is not valid JSON: ${(e as Error).message}`); } };
test('it is valid JSON for the same model and the same task', () => {
  const body = parse();
  assert.equal(body.model, 'gpt-6.2-sol');
  assert.match(body.messages?.[0]?.content ?? '(no message)', /three sentences/, 'the length you want belongs in the instructions');
});
test('no sampling setting is sent, not even at its default', () => {
  const body = parse();
  assert.deepEqual(['temperature', 'top_p', 'logprobs', 'top_logprobs'].filter((k) => k in body), [], 'settings to leave out');
});
test('the output cap uses the current field', () => {
  const body = parse();
  assert.ok(!('max_tokens' in body), 'max_tokens is deprecated');
  assert.equal(typeof body.max_completion_tokens, 'number', 'max_completion_tokens');
});
test('the cap has room for reasoning, answer and margin', () => {
  const cap = Number(parse().max_completion_tokens);
  assert.ok(cap >= 2000, `${cap} tokens: 1,500 of reasoning + 300 of answer + 200 of margin do not fit`);
  assert.ok(cap <= 4000, `${cap} tokens is more than the 4,000 you wanted to risk`);
});
```

```json solution
{
  "model": "gpt-6.2-sol",
  "messages": [
    { "role": "user", "content": "Summarise the incident in three sentences." }
  ],
  "max_completion_tokens": 2000
}
```

```json wrong | Renames the field and leaves no room for the reasoning
{
  "model": "gpt-6.2-sol",
  "messages": [
    { "role": "user", "content": "Summarise the incident in three sentences." }
  ],
  "max_completion_tokens": 300
}
```

```json wrong | Sends the default temperature because "it changes nothing"
{
  "model": "gpt-6.2-sol",
  "messages": [
    { "role": "user", "content": "Summarise the incident in three sentences." }
  ],
  "temperature": 1,
  "max_completion_tokens": 2500
}
```

hint: Remove the lines, do not set them to a neutral value. After the last field there is no comma in JSON.
hint: 1,500 + 300 + 200 = 2,000 is the smallest cap that works.
why: A cap that was generous for a model without reasoning can now be used up before the first visible word. You pay for all of those tokens and get an empty string.

## code | stop | Read the stop signal before the text
see: stopping

Three providers tell you in three ways why they stopped. Write `outcome(provider, body)`, following the table in section 5.5. It returns one of:

- `{ kind: 'complete', text }`: the model ended its turn, or a stop sequence matched.
- `{ kind: 'truncated' }`: a limit cut it off. No `text`, so that nobody can use it by accident.
- `{ kind: 'other', reason }`: everything else, with the provider's own word. A reason you have never seen belongs here too. For Ollama with `done: false`, the reason is `'not done'`.

```ts setup
type Outcome = { kind: 'complete'; text: string } | { kind: 'truncated' } | { kind: 'other'; reason: string };
type OpenAI = { choices: { finish_reason: string; message: { content: string | null } }[] };
type Anthropic = { stop_reason: string; content: { type: string; text?: string }[] };
type Ollama = { done: boolean; done_reason?: string; response: string };
```

```ts starter
function outcome(provider: 'openai' | 'anthropic' | 'ollama', body: unknown): Outcome {
  // If there is text, it must be the answer.
  const b = body as any;
  const text = b.response ?? b.choices?.[0].message.content ?? b.content?.[0]?.text ?? '';
  return { kind: 'complete', text };
}
```

```ts tests
const openai = (finish_reason: string, content: string | null): OpenAI => ({ choices: [{ finish_reason, message: { content } }] });
const anthropic = (stop_reason: string, text: string): Anthropic => ({ stop_reason, content: [{ type: 'text', text }] });
const ollama = (done: boolean, done_reason: string | undefined, response: string): Ollama => ({ done, done_reason, response });
test('a natural end is complete, under each of its names', () => {
  assert.deepEqual(outcome('openai', openai('stop', '1967')), { kind: 'complete', text: '1967' });
  assert.deepEqual(outcome('anthropic', anthropic('end_turn', '1967')), { kind: 'complete', text: '1967' });
  assert.deepEqual(outcome('anthropic', anthropic('stop_sequence', '1967')), { kind: 'complete', text: '1967' });
  assert.deepEqual(outcome('ollama', ollama(true, 'stop', '1967')), { kind: 'complete', text: '1967' });
});
test('196 is valid JSON and half an answer', () => {
  assert.deepEqual(outcome('openai', openai('length', '196')), { kind: 'truncated' });
  assert.deepEqual(outcome('anthropic', anthropic('max_tokens', '196')), { kind: 'truncated' });
  assert.deepEqual(outcome('ollama', ollama(true, 'length', '196')), { kind: 'truncated' });
});
test('running out of context window is truncation as well', () => {
  assert.deepEqual(outcome('anthropic', anthropic('model_context_window_exceeded', '{"answer": "19')), { kind: 'truncated' });
});
test('a refusal, a tool call and a pause are not answers', () => {
  assert.deepEqual(outcome('anthropic', anthropic('refusal', 'I cannot help with that.')), { kind: 'other', reason: 'refusal' });
  assert.deepEqual(outcome('anthropic', anthropic('pause_turn', 'Let me look')), { kind: 'other', reason: 'pause_turn' });
  assert.deepEqual(outcome('openai', openai('tool_calls', null)), { kind: 'other', reason: 'tool_calls' });
  assert.deepEqual(outcome('openai', openai('content_filter', 'The')), { kind: 'other', reason: 'content_filter' });
});
test('an unknown reason stays unknown', () => {
  assert.deepEqual(outcome('ollama', ollama(true, 'unload', '')), { kind: 'other', reason: 'unload' });
  assert.deepEqual(outcome('openai', openai('brand_new_reason', 'Hello')), { kind: 'other', reason: 'brand_new_reason' }, 'do not guess that it is complete');
});
test('Ollama has to say that it is done', () => { assert.deepEqual(outcome('ollama', ollama(false, undefined, 'The')), { kind: 'other', reason: 'not done' }); });
test('the answer is not always the first content block', () => {
  const thought: Anthropic = { stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text: '1967' }] };
  assert.deepEqual(outcome('anthropic', thought), { kind: 'complete', text: '1967' });
});
```

```ts solution
const COMPLETE = { openai: ['stop'], anthropic: ['end_turn', 'stop_sequence'], ollama: ['stop'] };
const TRUNCATED = { openai: ['length'], anthropic: ['max_tokens', 'model_context_window_exceeded'], ollama: ['length'] };

function outcome(provider: 'openai' | 'anthropic' | 'ollama', body: unknown): Outcome {
  let reason: string;
  let text: string;
  if (provider === 'openai') {
    const choice = (body as OpenAI).choices[0];
    reason = choice.finish_reason; text = choice.message.content ?? '';
  } else if (provider === 'anthropic') {
    const message = body as Anthropic;
    reason = message.stop_reason; text = message.content.map((part) => part.text ?? '').join('');
  } else {
    const reply = body as Ollama;
    reason = reply.done ? reply.done_reason ?? 'unknown' : 'not done'; text = reply.response;
  }
  if (TRUNCATED[provider].includes(reason)) return { kind: 'truncated' };
  if (COMPLETE[provider].includes(reason)) return { kind: 'complete', text };
  return { kind: 'other', reason };
}
```

```ts wrong | Treats every reason that is not a limit as a good answer
function outcome(provider: 'openai' | 'anthropic' | 'ollama', body: unknown): Outcome {
  const b = body as any;
  const reason: string = b.stop_reason ?? b.done_reason ?? b.choices?.[0].finish_reason ?? 'not done';
  const text: string = b.response ?? b.choices?.[0].message.content ?? b.content?.[0]?.text ?? '';
  if (['length', 'max_tokens', 'model_context_window_exceeded'].includes(reason)) return { kind: 'truncated' };
  return { kind: 'complete', text };
}
```

```ts wrong | Knows max_tokens and forgets the full context window
function outcome(provider: 'openai' | 'anthropic' | 'ollama', body: unknown): Outcome {
  const b = body as any;
  const reason: string = provider === 'ollama' && !b.done ? 'not done' : b.stop_reason ?? b.done_reason ?? b.choices?.[0].finish_reason;
  const text: string = b.response ?? b.choices?.[0].message.content ?? b.content?.[0]?.text ?? '';
  if (['length', 'max_tokens'].includes(reason)) return { kind: 'truncated' };
  if (['stop', 'end_turn', 'stop_sequence'].includes(reason)) return { kind: 'complete', text };
  return { kind: 'other', reason };
}
```

```ts wrong | Reads only the first content block, which can be thinking
const COMPLETE = { openai: ['stop'], anthropic: ['end_turn', 'stop_sequence'], ollama: ['stop'] };
const TRUNCATED = { openai: ['length'], anthropic: ['max_tokens', 'model_context_window_exceeded'], ollama: ['length'] };

function outcome(provider: 'openai' | 'anthropic' | 'ollama', body: unknown): Outcome {
  let reason: string;
  let text: string;
  if (provider === 'openai') {
    const choice = (body as OpenAI).choices[0];
    reason = choice.finish_reason; text = choice.message.content ?? '';
  } else if (provider === 'anthropic') {
    const message = body as Anthropic;
    reason = message.stop_reason; text = message.content[0]?.text ?? '';
  } else {
    const reply = body as Ollama;
    reason = reply.done ? reply.done_reason ?? 'unknown' : 'not done'; text = reply.response;
  }
  if (TRUNCATED[provider].includes(reason)) return { kind: 'truncated' };
  if (COMPLETE[provider].includes(reason)) return { kind: 'complete', text };
  return { kind: 'other', reason };
}
```

hint: Get two things out of each envelope first: the reason and the text. Then use one set of rules for all three.
hint: List the reasons that mean complete. Do not list the ones that mean failure, because providers add new ones.
why: Every branch here has a different next step: use it, try again with more room, or follow another protocol. Code that sees only the text retries refusals, runs half a tool call and stores the year 196.

## code | fit | Fit a chat into its window
see: window

The chapter's chat sends all earlier turns again. At turn six it does not fit any more. Write `fit(system, turns, limits)`:

- `system` is the token count of the instructions. `turns` are oldest first. The **last** turn is the current question.
- The rule is: system + turns + `reserve` + `margin` must not be more than `window`.
- While it does not fit, drop the **oldest** turn. The instructions and the last turn always stay, and the reserve and the margin are never touched.
- Return `{ kept, removed, headroom }` with the ids of the turns and the tokens still free.
- If the instructions and the last turn alone do not fit, throw a `RangeError` whose message contains the number of tokens that are missing.

```ts setup
interface Turn { id: string; tokens: number }
interface Limits { window: number; reserve: number; margin: number }
// The chapter's six turns: with 600 tokens of instructions the inputs are 1500, 2800, 3900, 5500, 7000 and 8400.
const CHAT: Turn[] = [900, 1300, 1100, 1600, 1500, 1400].map((tokens, i) => ({ id: `t${i + 1}`, tokens }));
```

```ts starter
function fit(system: number, turns: Turn[], limits: Limits): { kept: string[]; removed: string[]; headroom: number } {
  const used = system + turns.reduce((n, t) => n + t.tokens, 0) + limits.reserve + limits.margin;
  // Looks tidy on a dashboard.
  return { kept: turns.map((t) => t.id), removed: [], headroom: Math.max(0, limits.window - used) };
}
```

```ts tests
const limits: Limits = { window: 8192, reserve: 1024, margin: 200 };
test('four turns fit, and nothing is removed', () => {
  assert.deepEqual(fit(600, CHAT.slice(0, 4), limits), { kept: ['t1', 't2', 't3', 't4'], removed: [], headroom: 1468 });
});
test('turn five fits only as long as nobody counts the margin', () => {
  assert.deepEqual(fit(600, CHAT.slice(0, 5), { ...limits, margin: 0 }), { kept: ['t1', 't2', 't3', 't4', 't5'], removed: [], headroom: 168 });
  assert.deepEqual(fit(600, CHAT.slice(0, 5), limits), { kept: ['t2', 't3', 't4', 't5'], removed: ['t1'], headroom: 868 });
});
test('at turn six the two oldest turns go, and you are told which', () => {
  assert.deepEqual(fit(600, CHAT, limits), { kept: ['t3', 't4', 't5', 't6'], removed: ['t1', 't2'], headroom: 768 });
});
test('exactly full is still a fit', () => {
  assert.deepEqual(fit(100, [{ id: 'a', tokens: 50 }, { id: 'q', tokens: 50 }], { window: 300, reserve: 80, margin: 20 }), { kept: ['a', 'q'], removed: [], headroom: 0 });
});
test('a question that is too large on its own is an error with a number', () => {
  assert.throws(() => fit(600, [CHAT[0], { id: 'paste', tokens: 7000 }], limits), /\b632\b/, '600 + 7000 + 1024 + 200 is 632 more than 8192');
});
test('your input is not changed', () => { const before = CHAT.length; fit(600, CHAT, limits); assert.equal(CHAT.length, before, 'turns left in the caller\'s list'); });
```

```ts solution
function fit(system: number, turns: Turn[], limits: Limits): { kept: string[]; removed: string[]; headroom: number } {
  const kept = [...turns];
  const removed: string[] = [];
  const headroom = () => limits.window - limits.reserve - limits.margin - system - kept.reduce((n, t) => n + t.tokens, 0);
  while (headroom() < 0 && kept.length > 1) removed.push(kept.shift()!.id);
  if (headroom() < 0) throw new RangeError(`${-headroom()} tokens too many, even without any history`);
  return { kept: kept.map((t) => t.id), removed, headroom: headroom() };
}
```

```ts wrong | Leaves out the margin and lives on the last 168 tokens
function fit(system: number, turns: Turn[], limits: Limits): { kept: string[]; removed: string[]; headroom: number } {
  const kept = [...turns];
  const removed: string[] = [];
  const headroom = () => limits.window - limits.reserve - system - kept.reduce((n, t) => n + t.tokens, 0);
  while (headroom() < 0 && kept.length > 1) removed.push(kept.shift()!.id);
  if (headroom() < 0) throw new RangeError(`${-headroom()} tokens too many`);
  return { kept: kept.map((t) => t.id), removed, headroom: headroom() };
}
```

```ts wrong | Drops every turn, and then sends the instructions without the question
function fit(system: number, turns: Turn[], limits: Limits): { kept: string[]; removed: string[]; headroom: number } {
  const kept = [...turns];
  const removed: string[] = [];
  const headroom = () => limits.window - limits.reserve - limits.margin - system - kept.reduce((n, t) => n + t.tokens, 0);
  while (headroom() < 0 && kept.length > 0) removed.push(kept.shift()!.id);
  return { kept: kept.map((t) => t.id), removed, headroom: headroom() };
}
```

hint: Write one small function for the headroom and call it again after each turn you remove.
hint: Work on a copy: `const kept = [...turns]`. `shift` takes the first element out.
hint: Stop the loop when one turn is left. If the headroom is still negative then, throw.
why: A negative number is information, and a clamp to zero throws it away. Reporting the removed turns matters just as much: when a user says "I told you that already", you can see that the turn was dropped. Chapter 11 replaces dropping with summaries.

## code | constrain | Force the shape, not the truth
see: structure

The model should return a JSON array of one or more labels, such as `["bug","billing"]`. It prefers to chat. Write a constrained decoder in two parts.

`legal(written)` returns the tokens that may come next: `[` first, then a label. After a label comes `,` or `]`. After `,` comes a label. After `]` comes only `<end>`.

`decode(model, maxNew)` runs the next-token loop. In each round it takes the token with the highest score **among the legal ones**. `<end>` is not added to the text. Return `{ text, stopped }`, with `'end'` or, after `maxNew` tokens without `<end>`, `'limit'`.

```ts setup
const LABELS = ['"billing"', '"bug"', '"feature"', '"other"'];
const VOCAB = ['[', ']', ',', ...LABELS, '"refund"', 'Sure!', ' I think', '<end>'];
type Scorer = (written: string[]) => number[]; // one score per VOCAB entry
/** Builds a model from its wishes: tokens in the order it likes them, best first. */
const wants = (...order: string[]): Scorer => () => VOCAB.map((t) => (order.includes(t) ? 10 - order.indexOf(t) : -5));
```

```ts starter
function legal(written: string[]): string[] {
  return VOCAB;
}

function decode(model: Scorer, maxNew: number): { text: string; stopped: 'end' | 'limit' } {
  const written: string[] = [];
  for (let i = 0; i < maxNew; i += 1) {
    const scores = model(written);
    const next = VOCAB[scores.indexOf(Math.max(...scores))];
    if (next === '<end>') return { text: written.join(''), stopped: 'end' };
    written.push(next);
  }
  return { text: written.join(''), stopped: 'limit' };
}
```

```ts tests
const set = (list: string[]) => [...list].sort();
test('the grammar knows what may follow what', () => {
  assert.deepEqual(legal([]), ['['], 'at the start');
  assert.deepEqual(set(legal(['['])), set(LABELS), 'after [');
  assert.deepEqual(set(legal(['[', '"bug"'])), [',', ']'], 'after a label');
  assert.deepEqual(set(legal(['[', '"bug"', ','])), set(LABELS), 'after a comma');
  assert.deepEqual(legal(['[', '"bug"', ']']), ['<end>'], 'after ]');
});
test('a chatty model is made to answer in JSON', () => {
  const r = decode(wants('Sure!', ' I think', '"bug"', ']'), 20);
  assert.deepEqual(r, { text: '["bug"]', stopped: 'end' });
});
test('a label outside the schema cannot be written', () => {
  assert.equal(decode(wants('"refund"', '"billing"', ']'), 20).text, '["billing"]', 'the model wanted "refund" most of all');
});
test('the scores still decide between legal tokens', () => {
  const two: Scorer = (w) => wants(...(w.includes(',') ? ['"billing"', ']'] : ['"bug"', ',']))(w);
  assert.equal(decode(two, 20).text, '["bug","billing"]');
});
test('a limit can still cut the JSON in half', () => {
  const r = decode(wants('"bug"', ','), 5);
  assert.deepEqual(r, { text: '["bug","bug",', stopped: 'limit' });
});
```

```ts solution
function legal(written: string[]): string[] {
  const last = written[written.length - 1];
  if (last === undefined) return ['['];
  if (last === '[' || last === ',') return LABELS;
  if (last === ']') return ['<end>'];
  return [',', ']'];
}

function decode(model: Scorer, maxNew: number): { text: string; stopped: 'end' | 'limit' } {
  const written: string[] = [];
  for (let i = 0; i < maxNew; i += 1) {
    const allowed = new Set(legal(written));
    const scores = model(written).map((s, id) => (allowed.has(VOCAB[id]) ? s : -Infinity));
    const next = VOCAB[scores.indexOf(Math.max(...scores))];
    if (next === '<end>') return { text: written.join(''), stopped: 'end' };
    written.push(next);
  }
  return { text: written.join(''), stopped: 'limit' };
}
```

```ts wrong | Lets the model choose freely and skips its illegal tokens, which can go on for ever
function legal(written: string[]): string[] {
  const last = written[written.length - 1];
  if (last === undefined) return ['['];
  if (last === '[' || last === ',') return LABELS;
  return last === ']' ? ['<end>'] : [',', ']'];
}
function decode(model: Scorer, maxNew: number): { text: string; stopped: 'end' | 'limit' } {
  const written: string[] = [];
  for (let i = 0; i < maxNew; i += 1) {
    const scores = model(written);
    const next = VOCAB[scores.indexOf(Math.max(...scores))];
    if (!legal(written).includes(next)) continue;
    if (next === '<end>') return { text: written.join(''), stopped: 'end' };
    written.push(next);
  }
  return { text: written.join(''), stopped: 'limit' };
}
```

```ts wrong | Closes the array when the limit is reached, so half an answer looks whole
function legal(written: string[]): string[] {
  const last = written[written.length - 1];
  if (last === undefined) return ['['];
  if (last === '[' || last === ',') return LABELS;
  return last === ']' ? ['<end>'] : [',', ']'];
}
function decode(model: Scorer, maxNew: number): { text: string; stopped: 'end' | 'limit' } {
  const written: string[] = [];
  for (let i = 0; i < maxNew; i += 1) {
    const allowed = legal(written);
    const scores = model(written).map((s, id) => (allowed.includes(VOCAB[id]) ? s : -Infinity));
    const next = VOCAB[scores.indexOf(Math.max(...scores))];
    if (next === '<end>') return { text: written.join(''), stopped: 'end' };
    written.push(next);
  }
  if (written[written.length - 1] === ',') written.pop();
  return { text: `${written.join('')}]`, stopped: 'end' };
}
```

hint: The last token written is enough to know what may come next.
hint: Set the score of every illegal token to `-Infinity`, then take the maximum as usual. The model's preferences among the legal tokens stay as they were.
why: The model wanted to say "refund", which your schema does not know, and you got a tidy "billing" without any warning. A constrained decoder guarantees the shape of an answer that finished. It says nothing about whether the answer is right, and it cannot finish an answer that ran out of room.
