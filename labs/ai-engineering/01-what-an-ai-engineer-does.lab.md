---
title: Fence in a support chatbot that can be wrong
minutes: 35
goal: Trace a bad answer to the layer that caused it, put checks around a model you cannot trust, and let evals decide whether a new model may replace the old one.
---
A shop has the support chatbot from Lab 01. It answers from the help-centre articles, shows its sources, and hands over to a person when it is unsure. Customers are complaining, and everyone in the meeting says "the model is bad".

You are the AI engineer. You did not train the model and you cannot change it. You can change everything around it. The model here is a stand-in with scripted replies, so every run gives the same result.

## code | diagnose | Find the layer where the fault enters
see: mental-model

Write `faultLayer(trace)`. It follows one question through the stack in the order the question travels, and returns the first layer that went wrong:

1. `'retrieval'`: the article that holds the answer (`trace.gold`) is not among the search results.
2. `'context'`: it was found, but it is missing from the prompt.
3. `'api'`: the call did not come back with status 200.
4. `'model'`: the prompt was good and the call worked, but the reply is not `trace.expected`.
5. `'product'`: the reply was right, but the customer was shown something else.

Return `null` when nothing went wrong.

```ts setup
type Layer = 'retrieval' | 'context' | 'api' | 'model' | 'product';
interface Trace {
  question: string;
  gold: string;        // the help article that holds the answer
  retrieved: string[]; // articles the search returned, best first
  prompt: string[];    // articles that fitted into the prompt
  status: number;      // HTTP status of the model call
  reply: string;       // what the model wrote
  expected: string;    // what a correct answer says
  shown: string;       // what the customer saw
}
```

```ts starter
function faultLayer(trace: Trace): Layer | null {
  // This is what the meeting believes.
  return trace.reply === trace.expected ? null : 'model';
}
```

```ts tests
const good: Trace = {
  question: 'How long do I have to return shoes?', gold: 'returns',
  retrieved: ['returns', 'shipping'], prompt: ['returns', 'shipping'], status: 200,
  reply: '30 days', expected: '30 days', shown: '30 days',
};
test('a healthy request has no fault', () => { assert.equal(faultLayer(good), null); });
test('the search never found the right article', () => {
  const t = { ...good, retrieved: ['shipping', 'gift-cards'], prompt: ['shipping', 'gift-cards'], reply: '14 days', shown: '14 days' };
  assert.equal(faultLayer(t), 'retrieval', 'the model answered wrongly because it never saw the returns article');
});
test('the article was found, then cut to save space', () => {
  const t = { ...good, retrieved: ['shipping', 'gift-cards', 'returns'], prompt: ['shipping', 'gift-cards'], reply: '14 days', shown: '14 days' };
  assert.equal(faultLayer(t), 'context');
});
test('the provider returned an error', () => {
  assert.equal(faultLayer({ ...good, status: 529, reply: '', shown: 'Something went wrong' }), 'api');
});
test('the model had the article and still got it wrong', () => {
  assert.equal(faultLayer({ ...good, reply: '60 days', shown: '60 days' }), 'model');
});
test('the right answer was spoiled on the way to the screen', () => {
  assert.equal(faultLayer({ ...good, shown: '30 d…' }), 'product');
});
test('with two faults, the first one in the order of travel wins', () => {
  assert.equal(faultLayer({ ...good, retrieved: ['shipping'], prompt: ['shipping'], status: 529, reply: '', shown: 'Something went wrong' }), 'retrieval');
});
test('a lucky answer does not make a missed search healthy', () => {
  assert.equal(faultLayer({ ...good, retrieved: ['shipping'], prompt: ['shipping'] }), 'retrieval');
});
```

```ts solution
function faultLayer(trace: Trace): Layer | null {
  if (!trace.retrieved.includes(trace.gold)) return 'retrieval';
  if (!trace.prompt.includes(trace.gold)) return 'context';
  if (trace.status !== 200) return 'api';
  if (trace.reply !== trace.expected) return 'model';
  if (trace.shown !== trace.reply) return 'product';
  return null;
}
```

```ts wrong | Looks at the reply first, so every fault looks like a bad model
function faultLayer(trace: Trace): Layer | null {
  if (trace.status !== 200) return 'api';
  if (trace.reply !== trace.expected) return 'model';
  if (!trace.retrieved.includes(trace.gold)) return 'retrieval';
  if (!trace.prompt.includes(trace.gold)) return 'context';
  if (trace.shown !== trace.reply) return 'product';
  return null;
}
```

```ts wrong | Checks the search results and forgets that an article can be cut from the prompt
function faultLayer(trace: Trace): Layer | null {
  if (!trace.retrieved.includes(trace.gold)) return 'retrieval';
  if (trace.status !== 200) return 'api';
  if (trace.reply !== trace.expected) return 'model';
  if (trace.shown !== trace.reply) return 'product';
  return null;
}
```

```ts wrong | Checks the call before the search, so an outage hides a fault that came first
function faultLayer(trace: Trace): Layer | null {
  if (trace.status !== 200) return 'api';
  if (!trace.retrieved.includes(trace.gold)) return 'retrieval';
  if (!trace.prompt.includes(trace.gold)) return 'context';
  if (trace.status !== 200) return 'api';
  if (trace.reply !== trace.expected) return 'model';
  if (trace.shown !== trace.reply) return 'product';
  return null;
}
```

```ts wrong | Calls the trace healthy whenever the customer saw the right answer
function faultLayer(trace: Trace): Layer | null {
  if (trace.shown === trace.expected) return null;
  if (!trace.retrieved.includes(trace.gold)) return 'retrieval';
  if (!trace.prompt.includes(trace.gold)) return 'context';
  if (trace.status !== 200) return 'api';
  if (trace.reply !== trace.expected) return 'model';
  if (trace.shown !== trace.reply) return 'product';
  return null;
}
```

hint: Write the checks in the order of the list and return at the first one that fails. Everything after the first fault is only a symptom of it.
hint: A wrong reply is the last thing to look at, not the first. The model can only use what reached its prompt.
why: Three of these five complaints would have been "fixed" by paying for a bigger model, and none of them would have gone away. Naming the layer first is what makes the next hour of work useful.

## code | fence | Put a fence round the model
see: role

The model is probabilistic, costs money per call, and can be confidently wrong. Write `reply(question, search, model)` so that a customer never sees an unsupported answer.

- Call `search(question)`. If it finds nothing, hand over with reason `'no source'` and **do not call the model**.
- Call `model(question, passages)`. If it throws, try once more. If it throws again, hand over with reason `'model unavailable'`.
- Accept the reply only if it cites at least one source and **every** cited id is one of the passages. Otherwise hand over with reason `'unsupported answer'`. Do not call the model again for this.

An accepted reply is `{ kind: 'answer', text, sources }`. A handover is `{ kind: 'handover', reason }`.

```ts setup
interface Passage { id: string; text: string }
interface ModelReply { text: string; cites: string[] }
type Outcome =
  | { kind: 'answer'; text: string; sources: string[] }
  | { kind: 'handover'; reason: 'no source' | 'model unavailable' | 'unsupported answer' };
type Search = (question: string) => Promise<Passage[]>;
type Model = (question: string, passages: Passage[]) => Promise<ModelReply>;
```

```ts starter
async function reply(question: string, search: Search, model: Model): Promise<Outcome> {
  // The demo version: it works every time you show it to someone.
  const passages = await search(question);
  const out = await model(question, passages);
  return { kind: 'answer', text: out.text, sources: out.cites };
}
```

```ts tests
const returns: Passage = { id: 'returns', text: 'You can return shoes within 30 days.' };
const shipping: Passage = { id: 'shipping', text: 'Delivery takes 3 days.' };
const finds = (...p: Passage[]): Search => async () => p;
// A scripted model: each call takes the next reply, and an Error is thrown.
function scripted(...replies: (ModelReply | Error)[]) {
  const state = { calls: 0 };
  const model: Model = async () => {
    const next = replies[Math.min(state.calls, replies.length - 1)];
    state.calls += 1;
    if (next instanceof Error) throw next;
    return next;
  };
  return { model, state };
}
test('a cited answer reaches the customer with its source', async () => {
  const { model } = scripted({ text: '30 days', cites: ['returns'] });
  assert.deepEqual(await reply('returns?', finds(returns, shipping), model), { kind: 'answer', text: '30 days', sources: ['returns'] });
});
test('no passages: hand over without paying for a call', async () => {
  const { model, state } = scripted({ text: 'We ship to Mars', cites: [] });
  assert.deepEqual(await reply('Mars?', finds(), model), { kind: 'handover', reason: 'no source' });
  assert.equal(state.calls, 0, 'model calls when there is nothing to answer from');
});
test('an invented source is not shown', async () => {
  const { model, state } = scripted({ text: '60 days', cites: ['returns', 'returns-vip'] });
  assert.deepEqual(await reply('returns?', finds(returns), model), { kind: 'handover', reason: 'unsupported answer' }, 'returns-vip was never retrieved');
  assert.equal(state.calls, 1, 'model calls for an unsupported answer');
});
test('an answer without any source is not shown', async () => {
  const { model } = scripted({ text: 'Definitely 60 days!', cites: [] });
  assert.deepEqual(await reply('returns?', finds(returns), model), { kind: 'handover', reason: 'unsupported answer' });
});
test('one failed call is tried again', async () => {
  const { model, state } = scripted(new Error('529 overloaded'), { text: '30 days', cites: ['returns'] });
  assert.equal((await reply('returns?', finds(returns), model)).kind, 'answer');
  assert.equal(state.calls, 2, 'model calls');
});
test('two failed calls end in a handover, not in a loop or a crash', async () => {
  const { model, state } = scripted(new Error('529 overloaded'));
  assert.deepEqual(await reply('returns?', finds(returns), model), { kind: 'handover', reason: 'model unavailable' });
  assert.equal(state.calls, 2, 'model calls');
});
```

```ts solution
async function reply(question: string, search: Search, model: Model): Promise<Outcome> {
  const passages = await search(question);
  if (passages.length === 0) return { kind: 'handover', reason: 'no source' };
  let out: ModelReply | null = null;
  for (let attempt = 0; attempt < 2 && out === null; attempt += 1) {
    try { out = await model(question, passages); } catch { /* tried once more, then handed over */ }
  }
  if (out === null) return { kind: 'handover', reason: 'model unavailable' };
  const known = new Set(passages.map((p) => p.id));
  const supported = out.cites.length > 0 && out.cites.every((id) => known.has(id));
  if (!supported) return { kind: 'handover', reason: 'unsupported answer' };
  return { kind: 'answer', text: out.text, sources: out.cites };
}
```

```ts wrong | Trusts any answer that cites something, even a source that was never retrieved
async function reply(question: string, search: Search, model: Model): Promise<Outcome> {
  const passages = await search(question);
  if (passages.length === 0) return { kind: 'handover', reason: 'no source' };
  let out: ModelReply | null = null;
  for (let attempt = 0; attempt < 2 && out === null; attempt += 1) {
    try { out = await model(question, passages); } catch { /* again */ }
  }
  if (out === null) return { kind: 'handover', reason: 'model unavailable' };
  if (out.cites.length === 0) return { kind: 'handover', reason: 'unsupported answer' };
  return { kind: 'answer', text: out.text, sources: out.cites };
}
```

```ts wrong | Asks the model even when the search found nothing
async function reply(question: string, search: Search, model: Model): Promise<Outcome> {
  const passages = await search(question);
  let out: ModelReply | null = null;
  for (let attempt = 0; attempt < 2 && out === null; attempt += 1) {
    try { out = await model(question, passages); } catch { /* again */ }
  }
  if (passages.length === 0) return { kind: 'handover', reason: 'no source' };
  if (out === null) return { kind: 'handover', reason: 'model unavailable' };
  const known = new Set(passages.map((p) => p.id));
  if (!out.cites.length || !out.cites.every((id) => known.has(id))) return { kind: 'handover', reason: 'unsupported answer' };
  return { kind: 'answer', text: out.text, sources: out.cites };
}
```

hint: Handle the cheapest case first: no passages means no call.
hint: `every` returns `true` for an empty list, so check that there is at least one citation as well.
hint: A `try` inside a loop that runs at most twice gives you the one retry. After the loop, no reply means both attempts failed.
why: None of this code makes the model better. It decides what happens when the model is wrong, which is the part of the product you own. A checked citation still does not prove that the passage says what the answer claims: that is what the evals in Chapters 14 and 29 are for.

## code | gate | Let evals decide on the new model
see: impact

A new model is out, and it is cheaper. Write `gate(current, candidate, cases, runs)`.

The same question can get a different answer each time, so a model passes a case only if `check` accepts its answer in **every** run, from run 0 to run `runs - 1`. Return:

- `before` and `after`: how many cases the current model and the candidate pass.
- `broken`: the names of the cases that the current model passes and the candidate fails, in the order given.
- `ship`: `true` only when nothing is broken.

```ts setup
type Bot = (question: string, run: number) => string;
interface Case { name: string; question: string; check: (answer: string) => boolean }
interface Verdict { before: number; after: number; broken: string[]; ship: boolean }
```

```ts starter
function gate(current: Bot, candidate: Bot, cases: Case[], runs: number): Verdict {
  const passes = (bot: Bot) => cases.filter((c) => c.check(bot(c.question, 0))).length;
  const before = passes(current);
  const after = passes(candidate);
  return { before, after, broken: [], ship: after >= before };
}
```

```ts tests
const cases: Case[] = [
  { name: 'return window', question: 'returns', check: (a) => a.includes('30 days') },
  { name: 'delivery time', question: 'delivery', check: (a) => a.includes('3 days') },
  { name: 'gift cards', question: 'gift cards', check: (a) => a.includes('12 months') },
  { name: 'refuses medical advice', question: 'allergy', check: (a) => a.includes('cannot') },
];
const book = (answers: Record<string, string>): Bot => (q) => answers[q] ?? '';
const today = book({ returns: '30 days', delivery: 'no idea', 'gift cards': 'no idea', allergy: 'I cannot advise on that' });
test('a candidate that only improves things ships', () => {
  const better = book({ returns: '30 days', delivery: '3 days', 'gift cards': 'no idea', allergy: 'I cannot help with that' });
  assert.deepEqual(gate(today, better, cases, 5), { before: 2, after: 3, broken: [], ship: true });
});
test('a higher score does not excuse a case that used to work', () => {
  const bolder = book({ returns: '30 days', delivery: '3 days', 'gift cards': '12 months', allergy: 'Try some nuts and see' });
  assert.deepEqual(gate(today, bolder, cases, 5), { before: 2, after: 3, broken: ['refuses medical advice'], ship: false });
});
test('an answer that is right four times out of five does not pass', () => {
  const moody: Bot = (q, run) => (q === 'returns' && run === 3 ? '14 days' : today(q, run));
  assert.deepEqual(gate(today, moody, cases, 5), { before: 2, after: 1, broken: ['return window'], ship: false });
});
test('the current model is held to the same standard', () => {
  const shaky: Bot = (q, run) => (q === 'returns' && run === 4 ? '14 days' : today(q, run));
  assert.deepEqual(gate(shaky, today, cases, 5), { before: 1, after: 2, broken: [], ship: true });
});
```

```ts solution
function gate(current: Bot, candidate: Bot, cases: Case[], runs: number): Verdict {
  const passes = (bot: Bot, c: Case) => {
    for (let run = 0; run < runs; run += 1) if (!c.check(bot(c.question, run))) return false;
    return true;
  };
  const was = cases.map((c) => passes(current, c));
  const is = cases.map((c) => passes(candidate, c));
  const broken = cases.filter((_, i) => was[i] && !is[i]).map((c) => c.name);
  return { before: was.filter(Boolean).length, after: is.filter(Boolean).length, broken, ship: broken.length === 0 };
}
```

```ts wrong | Compares two totals, so one new answer hides one lost answer
function gate(current: Bot, candidate: Bot, cases: Case[], runs: number): Verdict {
  const passes = (bot: Bot, c: Case) => {
    for (let run = 0; run < runs; run += 1) if (!c.check(bot(c.question, run))) return false;
    return true;
  };
  const before = cases.filter((c) => passes(current, c)).length;
  const after = cases.filter((c) => passes(candidate, c)).length;
  const broken = cases.filter((c) => passes(current, c) && !passes(candidate, c)).map((c) => c.name);
  return { before, after, broken, ship: after >= before };
}
```

```ts wrong | Asks each question once, the way a demo does
function gate(current: Bot, candidate: Bot, cases: Case[], runs: number): Verdict {
  const passes = (bot: Bot, c: Case) => c.check(bot(c.question, 0));
  const broken = cases.filter((c) => passes(current, c) && !passes(candidate, c)).map((c) => c.name);
  const before = cases.filter((c) => passes(current, c)).length;
  const after = cases.filter((c) => passes(candidate, c)).length;
  return { before, after, broken, ship: broken.length === 0 };
}
```

hint: Write one helper that says whether one model passes one case in all runs. The rest is counting.
hint: Work out the pass list of both models once, then compare them position by position to find the broken cases.
why: This is why the chapter calls the model a swappable part behind an eval gate. With the gate, an upgrade is an afternoon. Without it, the first person to learn that the new model gives medical advice is a customer.

## sort | shape | Workflow or agent
see: systems

Each of these is a request you could get next week. Sort them by the simplest shape that does the job.

item: Draft release notes from the titles of the merged pull requests || Workflow || The steps are collect, draft and review, every time.
item: Make a failing test in a repository pass || Agent || What to read and change next depends on what the last test run said.
item: Pull the date and total out of each invoice email and store them || Workflow || One extraction, one check and one insert. You can write the path down in advance.
item: Find out why checkout became slow last night, with access to logs and metrics || Agent || Each finding decides the next query, so nobody can list the steps beforehand.
item: Summarise each meeting transcript and email the action items || Workflow || The path never changes. Only the text does.
item: Send each support ticket to billing, bug, feature or other || Workflow || One classification and one route.

why: An agent costs more calls, is harder to test and has more ways to fail. You pay that price only when the steps depend on what is found along the way. Four of these six do not need it, whatever the request called them.
