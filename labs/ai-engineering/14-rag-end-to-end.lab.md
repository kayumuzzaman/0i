---
title: Find out which half of your RAG is broken
minutes: 45
goal: Cut a document so that the answer survives, check an answer's citations by machine, and run a retry loop that ends in an honest "not found".
---
The Kestrel support assistant answers questions from the company's own documents. It is wrong too often, and "the model hallucinated" is not a diagnosis. A RAG has two halves, retrieval and generation, with a chunker between them, and each one fails in its own way.

You will build the parts that let you tell them apart. The model is a stand-in with scripted replies, so every run gives the same result.

## code | chunk | Cut a document into overlapping chunks
see: chunking

Write `chunk(text, size, overlap)`, the chapter's `fixed` strategy. It is a window of `size` characters that moves forward by `size - overlap` characters each time. Return `{ start, end, text }` for every chunk, where `end` is one past the last character.

- Stop as soon as a chunk reaches the end of the text. The last chunk may be shorter.
- An empty text gives no chunks.
- If `overlap` is not smaller than `size`, throw a `RangeError`, because the window would never move.

```ts setup
type Chunk = { start: number; end: number; text: string };
const PASSAGE = [
  'Kestrel platform service map, extended cut.',
  'Relay delivers webhooks to subscribed endpoints and retries on failure with backoff.',
  'Atlas accepts all inbound API traffic, enforces the tenant and access-group checks, and forwards a request only after both checks pass.',
  'Finch builds the document index that Chapter 13 searches: it reads the Commerce and Platform document stores, chunks each document, embeds the chunks and writes them to the shared vector index on a schedule.',
  'A reader who wants the whole platform in one paragraph should read this page twice: once for the three services, and once for how a request actually crosses them.',
].join('\n');
```

```ts starter
function chunk(text: string, size: number, overlap: number): Chunk[] {
  return [{ start: 0, end: size, text: text.slice(0, size) }];
}
```

```ts tests
const spans = (chunks: Chunk[]) => chunks.map((c) => `${c.start}-${c.end}`).join(' ');
test('400 characters with an overlap of 80 give the two chunks of the figure', () => {
  assert.equal(spans(chunk(PASSAGE, 400, 80)), '0-400 320-635');
});
test('120 with an overlap of 40 gives eight', () => {
  assert.equal(spans(chunk(PASSAGE, 120, 40)), '0-120 80-200 160-280 240-360 320-440 400-520 480-600 560-635');
});
test('each chunk carries the text it says it does', () => {
  for (const c of chunk(PASSAGE, 120, 40)) assert.equal(c.text, PASSAGE.slice(c.start, c.end), `chunk ${c.start}-${c.end}`);
});
test('no extra chunk after the one that reaches the end', () => {
  assert.equal(spans(chunk('abcdefghij', 6, 2)), '0-6 4-10', 'a chunk 8-10 would hold nothing new');
  assert.equal(spans(chunk('abc', 6, 2)), '0-3');
});
test('empty text, and an overlap that would stop the window', () => {
  assert.deepEqual(chunk('', 6, 2), []);
  assert.throws(() => chunk(PASSAGE, 100, 100), undefined, 'with overlap = size the window never moves, so refuse it');
});
```

```ts solution
function chunk(text: string, size: number, overlap: number): Chunk[] {
  if (overlap >= size) throw new RangeError('overlap must be smaller than size');
  const chunks: Chunk[] = [];
  for (let start = 0; start < text.length; start += size - overlap) {
    const end = Math.min(start + size, text.length);
    chunks.push({ start, end, text: text.slice(start, end) });
    if (end === text.length) break;
  }
  return chunks;
}
```

```ts wrong | Moves forward by the full size, so nothing overlaps
function chunk(text: string, size: number, overlap: number): Chunk[] {
  if (overlap >= size) throw new RangeError('overlap must be smaller than size');
  const chunks: Chunk[] = [];
  for (let start = 0; start < text.length; start += size) {
    const end = Math.min(start + size, text.length);
    chunks.push({ start, end, text: text.slice(start, end) });
  }
  return chunks;
}
```

```ts wrong | Adds a tail chunk that only repeats the end of the one before it
function chunk(text: string, size: number, overlap: number): Chunk[] {
  if (overlap >= size) throw new RangeError('overlap must be smaller than size');
  const chunks: Chunk[] = [];
  for (let start = 0; start < text.length; start += size - overlap) {
    const end = Math.min(start + size, text.length);
    chunks.push({ start, end, text: text.slice(start, end) });
  }
  return chunks;
}
```

hint: Loop over `start`, and add `size - overlap` each time.
hint: `Math.min(start + size, text.length)` gives the end. When it equals the length of the text, you are done.
why: The overlap is paid for twice: once in storage, and once more in every prompt that receives two neighbouring chunks. The next task shows what you get for it.

## code | coverage | Choose a cut that keeps the evidence whole
see: chunking

The right document came back and the answer is still wrong, because the sentence that holds the answer was cut in two. Recall cannot see that. **Evidence coverage** can: for each question, is the evidence sentence whole in at least one chunk?

Write `cheapestCut(cases, options)`. Each case has a document's `text` and the `evidence` sentence that answers a question about it. An option **works** if every case has its evidence whole inside one chunk. Among the options that work, return the one with the smallest `size`, because the chunk is what you pay for in every prompt. For equal sizes, prefer the smaller `overlap`. Return `null` if no option works.

`chunk` from the first task is given.

```ts setup
type Chunk = { start: number; end: number; text: string };
type Case = { text: string; evidence: string };
type Option = { size: number; overlap: number };
function chunk(text: string, size: number, overlap: number): Chunk[] {
  const chunks: Chunk[] = [];
  for (let start = 0; start < text.length; start += size - overlap) {
    const end = Math.min(start + size, text.length);
    chunks.push({ start, end, text: text.slice(start, end) });
    if (end === text.length) break;
  }
  return chunks;
}
const LINES = [
  'Kestrel platform service map, extended cut.',
  'Relay delivers webhooks to subscribed endpoints and retries on failure with backoff.',
  'Atlas accepts all inbound API traffic, enforces the tenant and access-group checks, and forwards a request only after both checks pass.',
  'Finch builds the document index that Chapter 13 searches: it reads the Commerce and Platform document stores, chunks each document, embeds the chunks and writes them to the shared vector index on a schedule.',
  'A reader who wants the whole platform in one paragraph should read this page twice: once for the three services, and once for how a request actually crosses them.',
];
const PASSAGE = LINES.join('\n');
const HEADER = 'Owner: the platform team. Reviewed 21 Nov 2026.';
const RELAY: Case = { text: PASSAGE, evidence: LINES[1] };
const ATLAS: Case = { text: PASSAGE, evidence: LINES[2] };
const FINCH: Case = { text: PASSAGE, evidence: LINES[3] };
const OPTIONS: Option[] = [
  { size: 600, overlap: 100 }, { size: 400, overlap: 80 }, { size: 120, overlap: 40 }, { size: 500, overlap: 80 },
  { size: 400, overlap: 210 }, { size: 200, overlap: 100 }, { size: 400, overlap: 240 }, { size: 300, overlap: 40 },
];
```

```ts starter
function cheapestCut(cases: Case[], options: Option[]): Option | null {
  return options[0];
}
```

```ts tests
const show = (o: Option | null) => (o ? `${o.size}/${o.overlap}` : 'null');
test('the Relay sentence is short, so chunks of 200 are enough', () => {
  assert.equal(show(cheapestCut([RELAY], OPTIONS)), '200/100');
});
test('400/80 cuts the Finch sentence, and 400/210 does not', () => {
  assert.equal(show(cheapestCut([FINCH], [{ size: 400, overlap: 80 }, { size: 500, overlap: 80 }, { size: 400, overlap: 210 }])), '400/210',
    'the sentence has 207 characters, more than an overlap of 80 can rescue');
});
test('one option has to work for every case', () => {
  assert.equal(show(cheapestCut([RELAY, ATLAS, FINCH], OPTIONS)), '300/40', 'small enough, and all three sentences happen to fit');
});
test('one new line at the top of the page, and 300/40 cuts the Atlas sentence', () => {
  const edited = `${HEADER}\n${PASSAGE}`;
  const cases = [RELAY, ATLAS, FINCH].map((c) => ({ ...c, text: edited }));
  assert.equal(show(cheapestCut(cases, OPTIONS)), '400/210');
});
test('the evidence may sit in a later chunk', () => {
  assert.equal(show(cheapestCut([{ text: PASSAGE, evidence: LINES[4] }], [{ size: 400, overlap: 80 }])), '400/80');
});
test('null when the longest option is still shorter than the evidence', () => {
  assert.equal(cheapestCut([FINCH], [{ size: 120, overlap: 40 }, { size: 200, overlap: 100 }]), null);
});
test('for equal sizes, the smaller overlap is cheaper', () => {
  assert.deepEqual(cheapestCut([RELAY], [{ size: 900, overlap: 200 }, { size: 900, overlap: 50 }]), { size: 900, overlap: 50 });
});
```

```ts solution
function cheapestCut(cases: Case[], options: Option[]): Option | null {
  const works = (o: Option) =>
    cases.every((c) => chunk(c.text, o.size, o.overlap).some((piece) => piece.text.includes(c.evidence)));
  const good = options.filter(works).sort((a, b) => a.size - b.size || a.overlap - b.overlap);
  return good[0] ?? null;
}
```

```ts wrong | Looks at the first chunk only
function cheapestCut(cases: Case[], options: Option[]): Option | null {
  const works = (o: Option) => cases.every((c) => chunk(c.text, o.size, o.overlap)[0].text.includes(c.evidence));
  return options.filter(works).sort((a, b) => a.size - b.size || a.overlap - b.overlap)[0] ?? null;
}
```

```ts wrong | Is content when the document as a whole holds the evidence
function cheapestCut(cases: Case[], options: Option[]): Option | null {
  const works = (o: Option) => cases.every((c) => c.text.includes(c.evidence) && o.size > 0);
  return options.filter(works).sort((a, b) => a.size - b.size || a.overlap - b.overlap)[0] ?? null;
}
```

```ts wrong | Returns the first option that works instead of the cheapest
function cheapestCut(cases: Case[], options: Option[]): Option | null {
  return options.find((o) => cases.every((c) => chunk(c.text, o.size, o.overlap).some((p) => p.text.includes(c.evidence)))) ?? null;
}
```

hint: `every` over the cases, `some` over the chunks, and `includes` for the sentence.
hint: Filter the options that work, sort them by size and then by overlap, and take the first.
why: An overlap that is at least as long as your longest sentence is a guarantee. The cut 300/40 worked by luck, and one added line ended it. Many teams avoid the problem by cutting at sentence boundaries, which is the chapter's `sentence` strategy.

## code | citations | Check an answer by its citations
see: generation

The prompt tells the model to put the id of every chunk it used in square brackets, such as `[KES-DOC-020-0]`. That makes an answer checkable without reading it.

Write `checkAnswer(answer, handed)`. `handed` lists the ids of the chunks that were in the prompt. Every pair of square brackets whose content starts with `KES-DOC-` is a citation. Return:

- `cited`: the cited ids that were handed over, each once, in order of appearance,
- `unknown`: the cited ids that were not, each once, in order of appearance,
- `ok`: `true` if there is at least one citation and none is unknown. The answer `REFUSAL`, word for word, is also fine: a model that says it does not know has nothing to cite.

```ts setup
type Check = { cited: string[]; unknown: string[]; ok: boolean };
const REFUSAL = 'The context does not answer this question.';
const HANDED = ['KES-DOC-001-0', 'KES-DOC-020-0', 'KES-DOC-019-0'];
```

```ts starter
function checkAnswer(answer: string, handed: string[]): Check {
  const ok = answer.includes('[KES-DOC-');
  return { cited: [], unknown: [], ok };
}
```

```ts tests
test('an answer that cites a chunk from the prompt passes', () => {
  assert.deepEqual(checkAnswer('Unauthorized data exposure is triaged as security [KES-DOC-020-0].', HANDED),
    { cited: ['KES-DOC-020-0'], unknown: [], ok: true });
});
test('a citation that was never in the prompt fails the answer', () => {
  const got = checkAnswer('Security takes precedence [KES-DOC-020-0], as finance agreed [KES-DOC-028-0].', HANDED);
  assert.deepEqual(got.unknown, ['KES-DOC-028-0'], 'the model invented this id, or it leaked from somewhere');
  assert.equal(got.ok, false);
});
test('the document id without its chunk number is not enough', () => {
  assert.deepEqual(checkAnswer('It is security [KES-DOC-020].', HANDED), { cited: [], unknown: ['KES-DOC-020'], ok: false });
});
test('a confident answer without a citation fails', () => {
  assert.equal(checkAnswer('It is a security incident, always.', HANDED).ok, false);
});
test('an honest refusal passes', () => {
  assert.deepEqual(checkAnswer(REFUSAL, HANDED), { cited: [], unknown: [], ok: true });
});
test('each id is listed once, and other brackets are not citations', () => {
  const got = checkAnswer('Relay [the webhook service] sends them [KES-DOC-001-0], see [1] and again [KES-DOC-001-0][KES-DOC-019-0].', HANDED);
  assert.deepEqual(got, { cited: ['KES-DOC-001-0', 'KES-DOC-019-0'], unknown: [], ok: true });
});
test('only the refusal itself is excused, not an answer that merely contains it', () => {
  assert.equal(checkAnswer(`${REFUSAL} It is probably 24 hours.`, HANDED).ok, false, 'a guess without a citation is not a refusal');
});
```

```ts solution
function checkAnswer(answer: string, handed: string[]): Check {
  const ids = [...new Set([...answer.matchAll(/\[(KES-DOC-[^\]]*)\]/g)].map((m) => m[1]))];
  const cited = ids.filter((id) => handed.includes(id));
  const unknown = ids.filter((id) => !handed.includes(id));
  const ok = answer.trim() === REFUSAL || (cited.length > 0 && unknown.length === 0);
  return { cited, unknown, ok };
}
```

```ts wrong | Accepts any id that looks right
function checkAnswer(answer: string, handed: string[]): Check {
  const cited = [...new Set([...answer.matchAll(/\[(KES-DOC-[^\]]*)\]/g)].map((m) => m[1]))];
  return { cited, unknown: [], ok: cited.length > 0 || answer === REFUSAL };
}
```

```ts wrong | Only reports invented ids, so an answer without any citation passes
function checkAnswer(answer: string, handed: string[]): Check {
  const ids = [...new Set([...answer.matchAll(/\[(KES-DOC-[^\]]*)\]/g)].map((m) => m[1]))];
  const unknown = ids.filter((id) => !handed.includes(id));
  return { cited: ids.filter((id) => handed.includes(id)), unknown, ok: unknown.length === 0 };
}
```

```ts wrong | Searches for each handed id and never sees the invented ones
function checkAnswer(answer: string, handed: string[]): Check {
  const cited = handed.filter((id) => answer.includes(`[${id}]`));
  return { cited, unknown: [], ok: cited.length > 0 || answer === REFUSAL };
}
```

```ts wrong | Excuses any answer that contains the refusal sentence
function checkAnswer(answer: string, handed: string[]): Check {
  const ids = [...new Set([...answer.matchAll(/\[(KES-DOC-[^\]]*)\]/g)].map((m) => m[1]))];
  const cited = ids.filter((id) => handed.includes(id));
  const unknown = ids.filter((id) => !handed.includes(id));
  const ok = answer.includes(REFUSAL) || (cited.length > 0 && unknown.length === 0);
  return { cited, unknown, ok };
}
```

hint: `answer.matchAll(/\[(KES-DOC-[^\]]*)\]/g)` finds the citations. The id is in group 1 of each match.
hint: A `Set` removes repeats and keeps the order of appearance.
why: This check proves that the model pointed at something it was given. It does not prove that the chunk says what the answer says. It costs nothing, so run it on every answer in production, and keep the dearer check, a person or a second model, for a sample.

## code | loop | Retry with a different question, then say that nothing was found
see: langchain

A straight pipeline cannot notice that the search found nothing useful. A graph can: retrieve, grade, and on a miss go round again.

Write `run(question, tools, options)`.

- Search with `tools.retrieve(query, k)`, best first. It is a **hit** if the best score is at least `minScore`. No results is a miss.
- On a hit, return `{ status: 'answered', answer, attempts }`, where the answer is `tools.generate(question, found)`. Pass the reader's own question, not a rewritten one.
- On a miss, search again with `tools.rewrite(question, attempt)`, where `attempt` is the number of the attempt that just failed, counting from 1. The first search uses the question as it is.
- After `maxAttempts` searches without a hit, return `{ status: 'not-found', attempts }` and never call `generate`.

```ts setup
type Found = { id: string; score: number };
type Options = { k: number; minScore: number; maxAttempts: number };
type Outcome = { status: 'answered'; answer: string; attempts: number } | { status: 'not-found'; attempts: number };
type Tools = {
  retrieve(query: string, k: number): Found[];
  rewrite(question: string, attempt: number): string;
  generate(question: string, found: Found[]): string;
};
const OPTIONS: Options = { k: 3, minScore: 0.3, maxAttempts: 3 };
// A scripted search: the same query always gives the same result.
function fakeTools(index: Record<string, Found[]>) {
  const log: string[] = [];
  const tools: Tools = {
    retrieve(query, k) { log.push(`search ${query}`); return (index[query] ?? []).slice(0, k); },
    rewrite(question, attempt) { return `${question} (rewrite ${attempt})`; },
    generate(question, found) { log.push(`generate ${question}`); return `Answer from [${found[0].id}]`; },
  };
  return { tools, log };
}
const WEAK = [{ id: 'KES-DOC-034-0', score: 0.12 }];
const GOOD = [{ id: 'KES-DOC-001-0', score: 0.53 }, { id: 'KES-DOC-026-0', score: 0.28 }];
```

```ts starter
function run(question: string, tools: Tools, options: Options): Outcome {
  const found = tools.retrieve(question, options.k);
  return { status: 'answered', answer: tools.generate(question, found), attempts: 1 };
}
```

```ts tests
const Q = 'who pushes events to us?';
test('a good first search needs no retry', () => {
  const { tools, log } = fakeTools({ [Q]: GOOD });
  assert.deepEqual(run(Q, tools, OPTIONS), { status: 'answered', answer: 'Answer from [KES-DOC-001-0]', attempts: 1 });
  assert.deepEqual(log, [`search ${Q}`, `generate ${Q}`]);
});
test('a miss is retried with a rewritten question', () => {
  const { tools, log } = fakeTools({ [Q]: WEAK, [`${Q} (rewrite 1)`]: GOOD });
  const got = run(Q, tools, OPTIONS);
  assert.equal(got.status, 'answered', `the searches were: ${log.join(', ')}. The same query gives the same result, so change it`);
  assert.equal(got.attempts, 2);
});
test('the answer is generated for the question the reader asked', () => {
  const { tools, log } = fakeTools({ [`${Q} (rewrite 1)`]: GOOD });
  run(Q, tools, OPTIONS);
  assert.equal(log[log.length - 1], `generate ${Q}`);
});
test('it gives up after maxAttempts searches, and does not call the model', () => {
  const { tools, log } = fakeTools({ [Q]: WEAK });
  assert.deepEqual(run(Q, tools, OPTIONS), { status: 'not-found', attempts: 3 });
  assert.equal(log.filter((l) => l.startsWith('search')).length, 3, 'number of searches');
  assert.ok(!log.some((l) => l.startsWith('generate')), 'with weak evidence, the model would fill the gap with a guess');
});
test('a score exactly at the limit is a hit', () => {
  const { tools } = fakeTools({ [Q]: [{ id: 'KES-DOC-017-0', score: 0.3 }] });
  assert.equal(run(Q, tools, OPTIONS).attempts, 1);
});
```

```ts solution
function run(question: string, tools: Tools, options: Options): Outcome {
  let query = question;
  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    const found = tools.retrieve(query, options.k);
    if (found.length > 0 && found[0].score >= options.minScore) {
      return { status: 'answered', answer: tools.generate(question, found), attempts: attempt };
    }
    query = tools.rewrite(question, attempt);
  }
  return { status: 'not-found', attempts: options.maxAttempts };
}
```

```ts wrong | Repeats the same search and hopes for something new
function run(question: string, tools: Tools, options: Options): Outcome {
  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    const found = tools.retrieve(question, options.k);
    if (found.length > 0 && found[0].score >= options.minScore) return { status: 'answered', answer: tools.generate(question, found), attempts: attempt };
  }
  return { status: 'not-found', attempts: options.maxAttempts };
}
```

```ts wrong | Answers from weak evidence once the attempts are used up
function run(question: string, tools: Tools, options: Options): Outcome {
  let query = question; let found: Found[] = [];
  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    found = tools.retrieve(query, options.k);
    if ((found[0]?.score ?? 0) >= options.minScore) return { status: 'answered', answer: tools.generate(question, found), attempts: attempt };
    query = tools.rewrite(question, attempt);
  }
  return { status: 'answered', answer: tools.generate(question, [{ id: 'none', score: 0 }, ...found]), attempts: options.maxAttempts };
}
```

```ts wrong | Counts retries instead of attempts, so it searches once too often
function run(question: string, tools: Tools, options: Options): Outcome {
  let query = question; let retries = 0;
  for (;;) {
    const found = tools.retrieve(query, options.k);
    if (found.length > 0 && found[0].score >= options.minScore) return { status: 'answered', answer: tools.generate(question, found), attempts: retries + 1 };
    if (retries === options.maxAttempts) return { status: 'not-found', attempts: retries };
    retries += 1; query = tools.rewrite(question, retries);
  }
}
```

hint: Keep the reader's question and the current query in two different variables.
hint: A `for` loop from 1 to `maxAttempts` bounds the run. After the loop there is only one honest thing left to return.
why: Each round costs a search and often a model call for the rewrite, so two or three attempts are a sensible ceiling. "Not found" is a useful product: it tells the reader to ask a person, and it tells you which questions your corpus cannot answer yet.

## sort | diagnose | Name the part that failed
see: mental-model

You have the trace of seven bad answers. For each one, decide which part to fix first.

item: The document that holds the answer is at rank 9, and k is 3 || Retrieval || The model never saw it. Improve the embedding, rewrite the question or rerank a longer list.
item: The right document is at rank 1, and the chunk in the prompt stops in the middle of the answer sentence || Chunking || Recall is perfect and the evidence is not there. Change the size, the overlap or the strategy.
item: The chunk in the prompt says 48 hours, and the answer says 24 hours || Generation || The evidence was handed over and was not used. Look at the prompt, the length of the context and the model.
item: A table's header row is in one chunk and its values are in the next, and only the values were handed over || Chunking || Numbers without their column names cannot be read. Keep a table in one piece, or repeat the header in every piece.
item: No document in the corpus covers the topic, and the best score is 0.12 || Retrieval || There was nothing to find. Add the document, and grade the result so that the assistant says "not found".
item: The answer is right, but it cites KES-DOC-001-0, a chunk that says nothing about it || Generation || The search did its job. Label each chunk clearly in the prompt and check the citations.
item: The answer sentence is in the prompt, and the model replies that the context does not answer the question || Generation || Retrieval and chunking both worked. The instruction to refuse may be too strong, or the sentence is buried in noise.

hint: Ask the questions in order. Was the document in the top k? Was the sentence in the chunk? Only then look at the model.
why: The order saves money. A better model cannot answer from a page it never received, and a longer prompt does not repair a sentence that was cut in half.
