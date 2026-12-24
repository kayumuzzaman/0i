---
title: Pay for thinking on purpose
minutes: 35
goal: Bill reasoning tokens correctly, keep a tool loop's thinking intact, and tune an effort router to hit a quality and cost target.
---
Lore now answers both "where is the on-call rota?" and "why did last night's deploy break the billing job?". The first needs no thought. The second does, and you pay for it as output you mostly never see.

Token counts, prices and results here are EXAMPLE values, and no model is called.

## code | bill | Count the tokens you pay for
see: cost

The dashboard shows a bill far below the invoice for one provider. Fix `outputBill(provider, usage)`. It returns `{ reasoning, visible, billed }` in tokens. Claude and OpenAI include reasoning in `output_tokens`. Gemini reports it beside the output count. A missing field counts as 0.

```ts setup
type Provider = 'anthropic' | 'openai' | 'gemini';
type Usage = {
  output_tokens?: number;
  output_tokens_details?: { thinking_tokens?: number; reasoning_tokens?: number };
  total_output_tokens?: number;
  total_thought_tokens?: number;
};
```

```ts starter
function outputBill(provider: Provider, u: Usage): { reasoning: number; visible: number; billed: number } {
  const reasoning = u.output_tokens_details?.reasoning_tokens ?? u.output_tokens_details?.thinking_tokens ?? u.total_thought_tokens ?? 0;
  const output = u.output_tokens ?? u.total_output_tokens ?? 0;
  return { reasoning, visible: output - reasoning, billed: output };
}
```

```ts tests
test('OpenAI: only 162 of 1,186 billed tokens are visible', () => {
  assert.deepEqual(outputBill('openai', { output_tokens: 1186, output_tokens_details: { reasoning_tokens: 1024 } }), { reasoning: 1024, visible: 162, billed: 1186 });
});
test('Claude: thinking is inside output_tokens too', () => {
  assert.deepEqual(outputBill('anthropic', { output_tokens: 348, output_tokens_details: { thinking_tokens: 312 } }), { reasoning: 312, visible: 36, billed: 348 });
});
test('Gemini: thought tokens come on top of the output tokens', () => {
  assert.deepEqual(outputBill('gemini', { total_output_tokens: 171, total_thought_tokens: 297 }), { reasoning: 297, visible: 171, billed: 468 });
});
test('a reply with no thinking has nothing hidden', () => {
  assert.deepEqual(outputBill('openai', { output_tokens: 40 }), { reasoning: 0, visible: 40, billed: 40 });
  assert.deepEqual(outputBill('gemini', { total_output_tokens: 40 }), { reasoning: 0, visible: 40, billed: 40 });
});
```

```ts solution
function outputBill(provider: Provider, u: Usage): { reasoning: number; visible: number; billed: number } {
  if (provider === 'gemini') {
    const reasoning = u.total_thought_tokens ?? 0;
    const visible = u.total_output_tokens ?? 0;
    return { reasoning, visible, billed: reasoning + visible };
  }
  const billed = u.output_tokens ?? 0;
  const details = u.output_tokens_details;
  const reasoning = (provider === 'anthropic' ? details?.thinking_tokens : details?.reasoning_tokens) ?? 0;
  return { reasoning, visible: billed - reasoning, billed };
}
```

```ts wrong | Adds reasoning on top for every provider, so two of them are billed twice
function outputBill(provider: Provider, u: Usage): { reasoning: number; visible: number; billed: number } {
  const reasoning = u.output_tokens_details?.reasoning_tokens ?? u.output_tokens_details?.thinking_tokens ?? u.total_thought_tokens ?? 0;
  const visible = u.output_tokens ?? u.total_output_tokens ?? 0;
  return { reasoning, visible, billed: visible + reasoning };
}
```

hint: Handle Gemini first, in its own branch. The other two share one rule.
why: In the OpenAI row an estimate from the length of the answer is wrong by a factor of about seven. Log the reasoning field from usage, or the bill will surprise you.

## code | replay | Send the thinking back unchanged
see: tools

Lore's tool loop dies with HTTP 400 on its second request. Fix `nextMessages(messages, reply, results)`. It returns the history for the next request: the old messages, then the assistant's reply, then **one** user message holding a `tool_result` block for each result.

```ts setup
type Block =
  | { type: 'thinking'; thinking: string; signature: string }
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, string> }
  | { type: 'tool_result'; tool_use_id: string; content: string };
type Message = { role: 'user' | 'assistant'; content: Block[] };
type ToolResult = { id: string; output: string };

// What the model returned: with display "omitted" the thinking text is empty, and the signature still matters.
const REPLY: Block[] = [
  { type: 'thinking', thinking: '', signature: 'sig-91c2' },
  { type: 'text', text: 'Let me read the job log. ' },
  { type: 'tool_use', id: 'toolu_1', name: 'read_log', input: { job: 'billing' } },
  { type: 'tool_use', id: 'toolu_2', name: 'read_diff', input: { deploy: 'last' } },
];
const QUESTION: Message = { role: 'user', content: [{ type: 'text', text: 'Why did the billing job break?' }] };
const RESULTS: ToolResult[] = [{ id: 'toolu_1', output: 'KeyError: currency' }, { id: 'toolu_2', output: 'renamed currency to ccy' }];
```

```ts starter
function nextMessages(messages: Message[], reply: Block[], results: ToolResult[]): Message[] {
  // Empty thinking blocks are only noise, so drop them.
  const clean = reply.filter((b) => !(b.type === 'thinking' && b.thinking === ''));
  return [...messages, { role: 'assistant', content: clean }, ...results.map((r): Message => (
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: r.id, content: r.output }] }
  ))];
}
```

```ts tests
const run = () => nextMessages([QUESTION], structuredClone(REPLY), RESULTS);
test('the question, the reply and one message of results', () => {
  assert.deepEqual(run().map((m) => m.role), ['user', 'assistant', 'user']);
});
test('every block goes back exactly as received, in the same order', () => {
  assert.deepEqual(run()[1]?.content, REPLY, 'HTTP 400: thinking blocks must be passed back unchanged');
});
test('each result answers its own call', () => {
  assert.deepEqual(run()[2]?.content, [
    { type: 'tool_result', tool_use_id: 'toolu_1', content: 'KeyError: currency' },
    { type: 'tool_result', tool_use_id: 'toolu_2', content: 'renamed currency to ccy' },
  ]);
});
test('the old history is not changed', () => { const old = [QUESTION]; nextMessages(old, REPLY, RESULTS); assert.equal(old.length, 1, 'messages in the caller\'s list'); });
```

```ts solution
function nextMessages(messages: Message[], reply: Block[], results: ToolResult[]): Message[] {
  const answers: Block[] = results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.output }));
  return [...messages, { role: 'assistant', content: reply }, { role: 'user', content: answers }];
}
```

```ts wrong | Rebuilds the reply from its text and tool calls only
function nextMessages(messages: Message[], reply: Block[], results: ToolResult[]): Message[] {
  const answers: Block[] = results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.output }));
  return [...messages, { role: 'assistant', content: reply.filter((b) => b.type !== 'thinking') }, { role: 'user', content: answers }];
}
```

```ts wrong | Tidies the text block before sending it back
function nextMessages(messages: Message[], reply: Block[], results: ToolResult[]): Message[] {
  const answers: Block[] = results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.output }));
  const tidy = reply.map((b): Block => (b.type === 'text' ? { type: 'text', text: b.text.trim() } : b));
  return [...messages, { role: 'assistant', content: tidy }, { role: 'user', content: answers }];
}
```

hint: The best treatment of the reply is no treatment at all: put the array you were given into the history.
why: The thinking blocks and their signatures carry the model's earlier work into the next request. An "empty" block is not empty.

## text | router | Tune the router to a target
see: routing

The router maps a complexity score to `none`, `low`, `medium` or `high`: below `low` it is `none`, below `medium` it is `low`, below `high` it is `medium`, and from `high` up it is `high`. A request with at least `multiStepAt` steps is raised to at least `medium`.

Edit the settings so that **all ten requests are right** and the whole set costs **at most 7,500 output tokens**. A request is right when its level is at least the level it needs.

```ts setup
const LEVELS = ['none', 'low', 'medium', 'high'];
const OUTPUT = [200, 500, 1100, 2200]; // answer plus thinking at each level (EXAMPLE)
// [name, complexity, steps, the lowest level that gets it right]
const REQUESTS: [string, number, number, number][] = [
  ['capital', 0.05, 1, 0], ['on-call rota', 0.10, 1, 0], ['reformat a list', 0.15, 1, 0], ['summarise a page', 0.30, 1, 0],
  ['9.11 or 9.9', 0.35, 1, 1], ['bat and ball', 0.40, 2, 1], ['weekdays', 0.55, 3, 2], ['billing bug', 0.60, 4, 2],
  ['long legal wording', 0.75, 1, 1], ['on-call schedule', 0.80, 5, 3],
];
```

```json starter
{ "thresholds": { "low": 0.2, "medium": 0.3, "high": 0.5 }, "multiStepAt": 2 }
```

```ts tests
function run() {
  let cfg: any;
  try { cfg = JSON.parse(answer); } catch (e) { throw new Error(`this is not valid JSON: ${(e as Error).message}`); }
  const t = cfg.thresholds ?? {};
  assert.ok([t.low, t.medium, t.high].every((v) => typeof v === 'number' && v >= 0 && v <= 1) && t.low <= t.medium && t.medium <= t.high, 'thresholds must be numbers with 0 <= low <= medium <= high <= 1');
  assert.ok(Number.isInteger(cfg.multiStepAt) && cfg.multiStepAt >= 1, 'multiStepAt must be a whole number of at least 1');
  return REQUESTS.map(([name, score, steps, needs]) => {
    let level = score < t.low ? 0 : score < t.medium ? 1 : score < t.high ? 2 : 3;
    if (steps >= cfg.multiStepAt) level = Math.max(level, 2);
    return { name, level, needs };
  });
}
const total = () => run().reduce((n, r) => n + OUTPUT[r.level], 0);
test('all ten requests are answered correctly', () => {
  assert.deepEqual(run().filter((r) => r.level < r.needs).map((r) => `${r.name}: got ${LEVELS[r.level]}, needs ${LEVELS[r.needs]}`), [], 'too little thinking');
});
test('the set costs at most 7,500 output tokens', () => {
  const over = run().filter((r) => r.level > r.needs).map((r) => `${r.name}: ${LEVELS[r.level]} instead of ${LEVELS[r.needs]}`);
  assert.ok(total() <= 7500, `${total()} tokens. Thinking more than needed: ${over.join('; ')}`);
});
```

```json solution
{ "thresholds": { "low": 0.33, "medium": 0.5, "high": 0.78 }, "multiStepAt": 3 }
```

```json wrong | Buys quality with high effort for everything that looks hard
{ "thresholds": { "low": 0.33, "medium": 0.45, "high": 0.55 }, "multiStepAt": 2 }
```

```json wrong | Saves money by starting to think too late
{ "thresholds": { "low": 0.5, "medium": 0.7, "high": 0.9 }, "multiStepAt": 4 }
```

hint: Fix quality first. The easy requests end at 0.30 and the first one that needs `low` scores 0.35.
hint: "long legal wording" scores high but has one step. Where must `high` start so that only the schedule reaches it?
why: A score is only a guess about difficulty. You find good thresholds by replaying requests whose results you know, not by choosing round numbers.

## sort | when | Decide which requests deserve thinking
see: when

Sort Lore's work before you pick an effort level for each.

item: Find a time for three on-call engineers that respects all their leave || Raise the effort || Dependent steps under constraints: one early slip ruins the plan.
item: Find why last night's deploy broke the billing job || Raise the effort || Debugging means following a chain and checking it.
item: Label a ticket as bug, billing or other || Keep it minimal || A classification. More thinking buys delay.
item: Turn a list of dates into ISO format || Keep it minimal || A format conversion with nothing to plan.
item: Check that the invoice lines add up to the total after three discounts || Raise the effort || Several dependent calculations, with a total you can verify.
item: Say where the on-call rota lives || Keep it minimal || A lookup.

why: The list is a first guess. Measure on your own questions, because some short ones, such as "9.11 or 9.9?", are traps.
