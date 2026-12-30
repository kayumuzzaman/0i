---
title: Repair the four gates of a RAG
minutes: 45
goal: Give each chunk its context, keep an index fresh without paying twice, size a reranker's shortlist from real rankings, and close five leaks in a permission filter.
---
A question walks down a hallway with four gates: ingestion, the query, ranking and permissions. The assistant for the Kestrel corpus fails at several of them. You will repair them one at a time, in the order in which you would debug them.

The rankings in the third task are the real ones that this book's vector search and trained reranker produce for the 12 held-out questions, so your numbers will match the chapter.

## code | context | Give a chunk its context back
see: chunking

Two runbooks contain the same step, word for word. Embedded on their own, the two chunks get the same vector, and nothing can tell them apart. Contextual retrieval puts one line in front of each chunk before it is embedded.

Write `contextualise(doc)`. Return one string per chunk: the document's title, a colon and a space, the **first sentence** of its body, a newline, and the chunk. A sentence ends at the first `.`, `!` or `?` that is followed by a space or by the end of the text.

```ts setup
type Doc = { title: string; body: string; chunks: string[] };
const DOCS: Doc[] = [
  { title: 'Atlas rollback runbook', body: 'Roll back a release without breaking the schema. Follow the steps in order.',
    chunks: ['1. Disable the new feature flag.', '2. Verify backward-compatible schema use.'] },
  { title: 'Finch reindex runbook', body: 'Rebuild the document index from the stores. Needs Finch 2.1 or later.',
    chunks: ['1. Pause the outbox consumer.', '2. Verify backward-compatible schema use.'] },
];
// A small bag-of-words search: it returns the position [document, chunk] of the best match.
const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
function find(question: string, texts: string[][]): [number, number] {
  const q = words(question);
  let best: [number, number] = [-1, -1]; let top = -1;
  texts.forEach((chunks, d) => chunks.forEach((text, c) => {
    const w = words(text);
    const score = [...q].filter((x) => w.has(x)).length / Math.sqrt(q.size * w.size);
    if (score > top) { top = score; best = [d, c]; }
  }));
  return best;
}
```

```ts starter
function contextualise(doc: Doc): string[] {
  return doc.chunks;
}
```

```ts tests
test('every chunk starts with the title and the first sentence', () => {
  assert.deepEqual(contextualise(DOCS[0]), [
    'Atlas rollback runbook: Roll back a release without breaking the schema.\n1. Disable the new feature flag.',
    'Atlas rollback runbook: Roll back a release without breaking the schema.\n2. Verify backward-compatible schema use.',
  ]);
});
test('a dot inside a version number does not end the sentence', () => {
  const doc = { title: 'Relay 3.2 notes', body: 'Upgrade to 3.2 before Friday! Older versions stop working.', chunks: ['Step one.'] };
  assert.deepEqual(contextualise(doc), ['Relay 3.2 notes: Upgrade to 3.2 before Friday!\nStep one.']);
});
test('a body with one sentence and no space after it', () => {
  assert.deepEqual(contextualise({ title: 'Quotas', body: 'Limits reset at midnight.', chunks: ['a'] }), ['Quotas: Limits reset at midnight.\na']);
});
test('the search can now tell the two identical steps apart', () => {
  const texts = DOCS.map(contextualise);
  assert.deepEqual(find('verify the schema when I rebuild the document index', texts), [1, 1], 'the step belongs to the Finch runbook');
  assert.deepEqual(find('verify the schema when I roll back Atlas', texts), [0, 1], 'the step belongs to the Atlas runbook');
});
```

```ts solution
function contextualise(doc: Doc): string[] {
  const first = doc.body.match(/^[\s\S]*?[.!?](?=\s|$)/)?.[0] ?? doc.body;
  return doc.chunks.map((chunk) => `${doc.title}: ${first}\n${chunk}`);
}
```

```ts wrong | Cuts the sentence at the first dot, even in a version number
function contextualise(doc: Doc): string[] {
  const first = `${doc.body.split(/[.!?]/)[0]}.`;
  return doc.chunks.map((chunk) => `${doc.title}: ${first}\n${chunk}`);
}
```

```ts wrong | Puts the context on the first chunk only
function contextualise(doc: Doc): string[] {
  const first = doc.body.match(/^[\s\S]*?[.!?](?=\s|$)/)?.[0] ?? doc.body;
  return doc.chunks.map((chunk, i) => (i === 0 ? `${doc.title}: ${first}\n${chunk}` : chunk));
}
```

hint: A regular expression can look ahead: `[.!?](?=\s|$)` matches the mark only when a space or the end follows.
hint: Work out the sentence once, then map over the chunks.
why: The prefix is stored, embedded and, if you leave it in, sent to the model with every chunk, so keep it to one line. Measure the gain on your own corpus: where chunks already name their subject, there may be none.

## code | sync | Keep the index fresh, and pay once
see: freshness

The nightly job re-embeds everything, which is slow and expensive, and deleted documents stay searchable for ever. Write `sync(source, index, embed)`. It changes `index` until it matches `source`, and returns how many documents it embedded and how many it removed.

- A new document, or one whose `text` changed, is embedded. Any other keeps its vector. Embedding is the expensive part.
- `tenant` and `groups` are copied from the source on **every** run, also when the text did not change.
- A document that is no longer in the source leaves the index.
- Write each entry as soon as it is embedded. If `embed` throws halfway, the next run must not pay again for what was already done.

```ts setup
type SourceDoc = { id: string; text: string; tenant: string; groups: string[] };
type Entry = { text: string; vector: number[]; tenant: string; groups: string[] };
type Index = Map<string, Entry>;
type Report = { embedded: number; removed: number };
const doc = (n: number, text: string, groups = ['support']): SourceDoc => ({ id: `KES-DOC-${String(n).padStart(3, '0')}`, text, tenant: 'kestrel-platform', groups });
// A stand-in for the embedding model. It counts what you pay for, and it can fail on one text.
function model(failOn = '') {
  const paid: string[] = [];
  const embed = (text: string): number[] => {
    if (text === failOn) throw new Error('embedding service: 503');
    paid.push(text);
    return [text.length, text.charCodeAt(0)];
  };
  return { embed, paid };
}
```

```ts starter
function sync(source: SourceDoc[], index: Index, embed: (text: string) => number[]): Report {
  for (const d of source) {
    index.set(d.id, { text: d.text, vector: embed(d.text), tenant: d.tenant, groups: d.groups });
  }
  return { embedded: source.length, removed: 0 };
}
```

```ts tests
const three = () => [doc(1, 'Relay delivers webhooks'), doc(6, 'Atlas keeps results for 48 hours'), doc(17, 'Links are valid for 15 minutes')];
test('the first run embeds everything', () => {
  const index: Index = new Map();
  assert.deepEqual(sync(three(), index, model().embed), { embedded: 3, removed: 0 });
  assert.deepEqual([...index.keys()].sort(), ['KES-DOC-001', 'KES-DOC-006', 'KES-DOC-017']);
});
test('a second run over the same source costs nothing', () => {
  const index: Index = new Map();
  sync(three(), index, model().embed);
  const m = model();
  assert.deepEqual(sync(three(), index, m.embed), { embedded: 0, removed: 0 });
  assert.equal(m.paid.length, 0, `paid again for: ${m.paid.join(', ')}`);
});
test('only the changed document is embedded again', () => {
  const index: Index = new Map(); const m = model();
  sync(three(), index, model().embed);
  const next = three(); next[1] = doc(6, 'Atlas keeps results for 24 hours');
  sync(next, index, m.embed);
  assert.deepEqual(m.paid, ['Atlas keeps results for 24 hours']);
  assert.equal(index.get('KES-DOC-006')?.text, 'Atlas keeps results for 24 hours');
});
test('a deleted document leaves the index', () => {
  const index: Index = new Map();
  sync(three(), index, model().embed);
  assert.deepEqual(sync(three().slice(1), index, model().embed), { embedded: 0, removed: 1 });
  assert.ok(!index.has('KES-DOC-001'), 'a vector that stays behind can still be retrieved');
});
test('new permissions arrive without a new embedding', () => {
  const index: Index = new Map(); const m = model();
  sync(three(), index, model().embed);
  const next = three(); next[2] = doc(17, 'Links are valid for 15 minutes', ['finance']);
  sync(next, index, m.embed);
  assert.deepEqual(index.get('KES-DOC-017')?.groups, ['finance'], 'the old groups still open this document');
  assert.equal(m.paid.length, 0, 'permissions live on the entry, not in the vector');
});
test('a run that died halfway is finished by the next one', () => {
  const index: Index = new Map(); const m = model();
  assert.throws(() => sync(three(), index, model('Links are valid for 15 minutes').embed));
  sync(three(), index, m.embed);
  assert.deepEqual(m.paid, ['Links are valid for 15 minutes'], 'the first two were already embedded and paid for');
});
test('a document that moves to another tenant moves in the index too', () => {
  const index: Index = new Map();
  sync(three(), index, model().embed);
  const next = three(); next[0] = { ...next[0]!, tenant: 'kestrel-commerce' };
  sync(next, index, model().embed);
  assert.equal(index.get('KES-DOC-001')?.tenant, 'kestrel-commerce', 'the old tenant can still read it');
});
```

```ts solution
function sync(source: SourceDoc[], index: Index, embed: (text: string) => number[]): Report {
  const live = new Set(source.map((d) => d.id));
  let removed = 0;
  for (const id of [...index.keys()]) {
    if (!live.has(id)) { index.delete(id); removed += 1; }
  }
  let embedded = 0;
  for (const d of source) {
    const old = index.get(d.id);
    const same = old !== undefined && old.text === d.text;
    const vector = same ? old.vector : embed(d.text);
    if (!same) embedded += 1;
    index.set(d.id, { text: d.text, vector, tenant: d.tenant, groups: [...d.groups] });
  }
  return { embedded, removed };
}
```

```ts wrong | Skips unchanged documents completely, with their permissions
function sync(source: SourceDoc[], index: Index, embed: (text: string) => number[]): Report {
  let embedded = 0; let removed = 0;
  for (const id of [...index.keys()]) if (!source.some((d) => d.id === id)) { index.delete(id); removed += 1; }
  for (const d of source) {
    if (index.get(d.id)?.text === d.text) continue;
    index.set(d.id, { text: d.text, vector: embed(d.text), tenant: d.tenant, groups: d.groups }); embedded += 1;
  }
  return { embedded, removed };
}
```

```ts wrong | Never removes anything
function sync(source: SourceDoc[], index: Index, embed: (text: string) => number[]): Report {
  let embedded = 0;
  for (const d of source) {
    const old = index.get(d.id); const same = old?.text === d.text;
    index.set(d.id, { text: d.text, vector: same ? old!.vector : embed(d.text), tenant: d.tenant, groups: d.groups });
    if (!same) embedded += 1;
  }
  return { embedded, removed: 0 };
}
```

```ts wrong | Writes everything at the end, so a crash throws the work away
function sync(source: SourceDoc[], index: Index, embed: (text: string) => number[]): Report {
  let embedded = 0; const next: Index = new Map();
  for (const d of source) {
    const old = index.get(d.id); const same = old?.text === d.text;
    next.set(d.id, { text: d.text, vector: same ? old!.vector : embed(d.text), tenant: d.tenant, groups: d.groups });
    if (!same) embedded += 1;
  }
  const removed = [...index.keys()].filter((id) => !next.has(id)).length;
  index.clear(); next.forEach((e, id) => index.set(id, e));
  return { embedded, removed };
}
```

```ts wrong | Updates the groups of an unchanged document and keeps the old tenant
function sync(source: SourceDoc[], index: Index, embed: (text: string) => number[]): Report {
  const live = new Set(source.map((d) => d.id));
  let removed = 0;
  for (const id of [...index.keys()]) {
    if (!live.has(id)) { index.delete(id); removed += 1; }
  }
  let embedded = 0;
  for (const d of source) {
    const old = index.get(d.id);
    if (old && old.text === d.text) { old.groups = [...d.groups]; continue; }
    index.set(d.id, { text: d.text, vector: embed(d.text), tenant: d.tenant, groups: [...d.groups] });
    embedded += 1;
  }
  return { embedded, removed };
}
```

hint: Look at the old entry first. If its text is the same, reuse its vector, and still write the entry with the new tenant and groups.
hint: For the deletions, collect the ids of the source in a `Set` and go through the keys of the index.
why: A job with these properties can run every five minutes, because a run that finds nothing new is nearly free. A real index stores a hash of the text instead of the text, and refuses a source that is suddenly empty: a crawler that lost its login looks exactly like a company that deleted all its documents.

## code | shortlist | Size the reranker's shortlist
see: hybrid

The chapter reranks the same five documents that it retrieved, so recall@5 stays at 0.5000. A reranker earns more when it gets a longer shortlist. It also costs time for each document. Write two functions.

- `search(question, shortlist, k)` takes the first `shortlist` ids of the vector search, scores each of them with the reranker, and returns the best `k`, highest score first.
- `chooseShortlist(questions, sizes, budgetMs, k)` returns the size with the highest recall@k among the sizes that fit the budget. If several sizes reach the same recall, return the smallest. Return `null` if none fits.

One question costs `12 + 4 * shortlist` milliseconds. (EXAMPLE figures. The rankings are real.) `recallAtK` is given.

```ts setup
type Question = { vector(n: number): string[]; rerankScore(id: string): number; relevant: string[] };
// One letter is one document: A is KES-DOC-001 and n is KES-DOC-040.
// Each row: the vector search's order, the trained reranker's order, and the relevant documents.
const ROWS = [
  ['bAjThSZHgFECJWclLUXaikGMmBINOPdfDVQKenR', 'TjFnPQCLhbakUmfGBlOeHZgWiNAdcMVJIDRXESK', 'T'],
  ['lmijgTDMnXeQfIGWEFHJKPSUVZbhBCAdNkaLcOR', 'TiMhIfleFOjgnZNQPACdVLcDJbmkaRXUEKGSBWH', 'T'],
  ['VkjWOCihKTSDMecPHRglmAXQEfIbJnNUdGBLZaF', 'VghUCcTOeXjiFnNSPQAdkDRIfKEGBlWHZMLbJam', 'V'],
  ['blnJWMhILTkFNAXfZSHDmEPadegicGVCKUOjQRB', 'lCVhTXUSFeOnNZgijAPQdMbLcJIkDaRfmEKGBWH', 'V'],
  ['EjFKahWcRUemBDGHJLOQSXgikIVCfTlbZPAdNnM', 'lhaFEiZnGQcLbmUXeOWjgNPACdVRMDJkITfKBSH', 'f'],
  ['kKiXEZhcAdfabCFLORUelnmDMSBTPgjGVNHWIQJ', 'ihfFOelZngjNAPQdCcLkMVabRDTXIUJKmESBGHW', 'f'],
  ['hWHTmbJjISlAKQEBGFnPCaiMcOVXdgDkZLURefN', 'hbalmUijnZAPHMTJkfBGFWOegQNCdcVLIDRXKES', 'h'],
  ['hgHPEjWTIBGJDmFNAaZbcCKLQRSVdeilnXUMkfO', 'hIablmgjZifnPHWJTkEBGFeONAQCdcLVMDRXUKS', 'h'],
  ['miKjEDCaVhBcFWHMOeTfZSJAXgknGbPQdNURlIL', 'ihmPaFblKjZnGVcMWDTkfXEUBOeHgNAQCdLJRIS', 'i'],
  ['hlATCbHnJWmjFNQEaZScBGKLMOPRUdgikDIVXef', 'hblameZnijPTkfBGFOHWNgAQCdcLMVJRDIUXEKS', 'i'],
  ['blThJWSAMZFjIHgnLEkmNXfaiGcCDPUdeOVQKRB', 'TjClFUnPQhbLVkaXmfSGBeOZWgNiHAdMcJIDREK', 'TV'],
  ['hTbWlHJmAjSQECGnFaIcKPiBMOZdgVURDkXLNef', 'hbaTlmejinUZAPHMJkfGBFOWgNQCdcVLIRDXEKS', 'hi'],
];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmn';
const ids = (row: string) => [...row].map((c) => `KES-DOC-${String(LETTERS.indexOf(c) + 1).padStart(3, '0')}`);
const work = { scored: 0 };
const QUESTIONS: Question[] = ROWS.map(([vector, reranked, relevant]) => ({
  vector: (n) => ids(vector).slice(0, n),
  rerankScore: (id) => { work.scored += 1; return 40 - ids(reranked).indexOf(id); },
  relevant: ids(relevant),
}));
const recallAtK = (questions: Question[], run: (q: Question) => string[]) => questions.reduce((sum, q) => {
  const got = run(q);
  return sum + q.relevant.filter((id) => got.includes(id)).length / q.relevant.length;
}, 0) / questions.length;
```

```ts starter
function search(question: Question, shortlist: number, k: number): string[] {
  return question.vector(k);
}

function chooseShortlist(questions: Question[], sizes: number[], budgetMs: number, k: number): number | null {
  return sizes[0];
}
```

```ts tests
const SIZES = [5, 10, 15, 20, 30, 40];
const recall = (shortlist: number) => recallAtK(QUESTIONS, (q) => search(q, shortlist, 5));
test('a shortlist of 5 gives the 0.5000 of the chapter', () => {
  assert.close(recall(5), 0.5, 0.0001);
});
test('a shortlist of 20 lifts recall@5 to 0.6667', () => {
  assert.close(recall(20), 0.6667, 0.0001, 'rerank the whole shortlist first, and cut to k afterwards');
});
test('the best document of the reranker comes first', () => {
  assert.deepEqual(search(QUESTIONS[0], 20, 3), ['KES-DOC-020', 'KES-DOC-036', 'KES-DOC-006']);
});
test('only the shortlist is scored', () => {
  work.scored = 0;
  search(QUESTIONS[0], 10, 5);
  assert.equal(work.scored, 10, 'calls to the reranker for one question. Score each document once');
});
test('140 ms allow 30 documents, and 15 are just as good', () => {
  assert.equal(chooseShortlist(QUESTIONS, SIZES, 140, 5), 15, 'recall@5 is 0.6667 at 15, 20 and 30, so the extra 60 ms buy nothing');
});
test('a tighter and a wider budget', () => {
  assert.equal(chooseShortlist(QUESTIONS, SIZES, 60, 5), 10);
  assert.equal(chooseShortlist(QUESTIONS, SIZES, 172, 5), 40, '12 + 4 * 40 is exactly 172, which fits');
  assert.equal(chooseShortlist(QUESTIONS, SIZES, 20, 5), null, 'even five documents need 32 ms');
});
```

```ts solution
function search(question: Question, shortlist: number, k: number): string[] {
  return question
    .vector(shortlist)
    .map((id) => ({ id, score: question.rerankScore(id) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((hit) => hit.id);
}

function chooseShortlist(questions: Question[], sizes: number[], budgetMs: number, k: number): number | null {
  let best: { size: number; recall: number } | null = null;
  for (const size of [...sizes].sort((a, b) => a - b)) {
    if (12 + 4 * size > budgetMs) continue;
    const recall = recallAtK(questions, (q) => search(q, size, k));
    if (best === null || recall > best.recall + 1e-9) best = { size, recall };
  }
  return best === null ? null : best.size;
}
```

```ts wrong | Cuts to k before the reranker has had its say
function search(question: Question, shortlist: number, k: number): string[] {
  return question.vector(shortlist).slice(0, k).map((id) => ({ id, score: question.rerankScore(id) }))
    .sort((a, b) => b.score - a.score).map((hit) => hit.id);
}
function chooseShortlist(questions: Question[], sizes: number[], budgetMs: number, k: number): number | null {
  let best = -1; let choice: number | null = null;
  for (const size of sizes) {
    const recall = recallAtK(questions, (q) => search(q, size, k));
    if (12 + 4 * size <= budgetMs && recall > best + 1e-9) { best = recall; choice = size; }
  }
  return choice;
}
```

```ts wrong | Spends the whole budget, whatever it buys
function search(question: Question, shortlist: number, k: number): string[] {
  return question.vector(shortlist).map((id) => ({ id, score: question.rerankScore(id) }))
    .sort((a, b) => b.score - a.score).slice(0, k).map((hit) => hit.id);
}
function chooseShortlist(questions: Question[], sizes: number[], budgetMs: number, k: number): number | null {
  const fits = sizes.filter((s) => 12 + 4 * s <= budgetMs);
  return fits.length > 0 ? Math.max(...fits) : null;
}
```

```ts wrong | Reranks the whole corpus for every question
function search(question: Question, shortlist: number, k: number): string[] {
  return question.vector(40).map((id) => ({ id, score: question.rerankScore(id) }))
    .sort((a, b) => b.score - a.score).slice(0, k).map((hit) => hit.id);
}
function chooseShortlist(questions: Question[], sizes: number[], budgetMs: number, k: number): number | null {
  const fits = sizes.filter((s) => 12 + 4 * s <= budgetMs);
  return fits.length > 0 ? Math.min(...fits) : null;
}
```

hint: The order is retrieve many, score all of them, sort, then cut to `k`.
hint: Go through the sizes from small to large, and replace the best one only when recall is really higher.
why: Recall@5 depends on two things: whether the answer is in the shortlist, and whether the reranker lifts it into the five. Up to 15 documents, the first was the limit. After that you would spend time for nothing until 40, which is this whole corpus. On a real corpus, draw this curve before you choose a number. Anthropic's experiment retrieved 150 chunks and kept 20.

## code | leaks | Close the leaks in the permission filter
see: permissions

This retriever passed its demo. It has five leaks, and the tests attack each one. Repair `Retriever.search(reader, question, k)`.

The rule: a reader may see a document only if the **current** entry in `acl` has the same tenant and shares a group with the reader. A document without an entry in `acl` is denied. A forbidden document is never scored, never written to `trace` and never returned. A reader who may see enough documents gets `k` of them.

You may repair the cache or remove it. `score(question, doc)` records every document that you score.

```ts setup
type Reader = { tenant: string; groups: string[] };
type Access = { tenant: string; groups: string[] };
// `tenant` and `groups` on the document are a copy from the day it was indexed.
type Doc = { id: string; text: string; tenant?: string; groups?: string[] };
const scored: string[] = [];
function score(question: string, doc: Doc): number {
  scored.push(doc.id);
  const words = question.toLowerCase().split(/\W+/);
  return words.filter((w) => w.length > 2 && doc.text.toLowerCase().includes(w)).length;
}
const PLATFORM = 'kestrel-platform'; const COMMERCE = 'kestrel-commerce';
const DOCS: Doc[] = [
  { id: 'KES-DOC-028', text: 'credit approval limit matrix for finance', tenant: COMMERCE, groups: ['finance'] },
  { id: 'KES-DOC-036', text: 'credit approval and proration limit', tenant: COMMERCE, groups: ['finance'] },
  { id: 'KES-DOC-099', text: 'credit approval limit, imported without an owner' },
  { id: 'KES-DOC-020', text: 'approval of a ticket triage label', tenant: PLATFORM, groups: ['support'] },
  { id: 'KES-DOC-001', text: 'platform service map and credit', tenant: PLATFORM, groups: ['engineering', 'support'] },
  { id: 'KES-DOC-017', text: 'an export link has a time limit', tenant: PLATFORM, groups: ['support'] },
];
const aclOf = (): Map<string, Access> => new Map(DOCS.filter((d) => d.tenant).map((d) => [d.id, { tenant: d.tenant!, groups: [...d.groups!] }]));
```

```ts starter
class Retriever {
  trace: string[] = [];
  private cache = new Map<string, string[]>();
  constructor(private docs: Doc[], private acl: Map<string, Access>) {}

  search(reader: Reader, question: string, k: number): string[] {
    const cached = this.cache.get(question);
    if (cached) return cached;
    const ranked = this.docs
      .map((doc) => ({ doc, score: score(question, doc) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
    for (const { doc } of ranked) this.trace.push(doc.id);
    const visible = ranked
      .filter(({ doc }) => !doc.tenant || (doc.tenant === reader.tenant && doc.groups!.some((g) => reader.groups.includes(g))))
      .map(({ doc }) => doc.id);
    this.cache.set(question, visible);
    return visible;
  }
}
```

```ts tests
const Q = 'credit approval limit';
const SAM: Reader = { tenant: PLATFORM, groups: ['support'] };
const FAY: Reader = { tenant: COMMERCE, groups: ['finance'] };
const fresh = () => { scored.length = 0; const acl = aclOf(); return { acl, r: new Retriever(DOCS, acl) }; };
test('the right documents, and as many as were asked for', () => {
  const { r } = fresh();
  assert.deepEqual([...r.search(SAM, Q, 3)].sort(), ['KES-DOC-001', 'KES-DOC-017', 'KES-DOC-020'], 'filter before you cut to k, or forbidden documents use up the places');
  assert.deepEqual([...r.search(FAY, Q, 3)].sort(), ['KES-DOC-028', 'KES-DOC-036']);
});
test('leak 1: the second reader must not get the first reader\'s cached answer', () => {
  const { r } = fresh();
  r.search(FAY, Q, 2);
  const got = r.search(SAM, Q, 2);
  assert.ok(!got.includes('KES-DOC-028') && !got.includes('KES-DOC-036'), `support was shown ${got.join(', ')}`);
});
test('leak 2: a document without permissions is closed, not public', () => {
  const { r } = fresh();
  assert.ok(![SAM, FAY].some((reader) => r.search(reader, Q, 6).includes('KES-DOC-099')), 'nobody knows who may read KES-DOC-099, so nobody may');
});
test('leak 3: a permission that was withdrawn counts from the next search', () => {
  const { r, acl } = fresh();
  assert.ok(r.search(SAM, Q, 3).includes('KES-DOC-001'));
  acl.set('KES-DOC-001', { tenant: PLATFORM, groups: ['engineering'] });
  assert.ok(!r.search(SAM, Q, 3).includes('KES-DOC-001'), 'read the current acl, not the copy on the document, and not a cached result');
});
test('leak 4: a forbidden document is never scored', () => {
  const { r } = fresh();
  r.search(SAM, Q, 3);
  assert.deepEqual([...new Set(scored)].sort(), ['KES-DOC-001', 'KES-DOC-017', 'KES-DOC-020']);
});
test('leak 5: the trace does not name a forbidden document', () => {
  const { r } = fresh();
  r.search(SAM, Q, 3);
  assert.ok(!r.trace.some((id) => ['KES-DOC-028', 'KES-DOC-036', 'KES-DOC-099'].includes(id)), `the trace holds ${r.trace.join(', ')}`);
});
test('the same group name in another tenant opens nothing', () => {
  const r = new Retriever(DOCS, aclOf());
  assert.deepEqual(r.search({ tenant: PLATFORM, groups: ['finance'] }, Q, 5), [], 'finance at another tenant is not this finance');
});
```

```ts solution
class Retriever {
  trace: string[] = [];
  constructor(private docs: Doc[], private acl: Map<string, Access>) {}

  private mayRead(reader: Reader, id: string): boolean {
    const access = this.acl.get(id);
    return access !== undefined && access.tenant === reader.tenant && access.groups.some((g) => reader.groups.includes(g));
  }

  search(reader: Reader, question: string, k: number): string[] {
    const ranked = this.docs
      .filter((doc) => this.mayRead(reader, doc.id))
      .map((doc) => ({ id: doc.id, score: score(question, doc) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
    for (const { id } of ranked) this.trace.push(id);
    return ranked.map(({ id }) => id);
  }
}
```

```ts wrong | Keeps the cache, with the question as its only key
class Retriever {
  trace: string[] = [];
  private cache = new Map<string, string[]>();
  constructor(private docs: Doc[], private acl: Map<string, Access>) {}
  search(reader: Reader, question: string, k: number): string[] {
    const hit = this.cache.get(question); if (hit) return hit;
    const may = (id: string) => { const a = this.acl.get(id); return !!a && a.tenant === reader.tenant && a.groups.some((g) => reader.groups.includes(g)); };
    const ids = this.docs.filter((d) => may(d.id)).map((d) => ({ id: d.id, s: score(question, d) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.id);
    this.trace.push(...ids); this.cache.set(question, ids); return ids;
  }
}
```

```ts wrong | Trusts the permissions that were copied when the document was indexed
class Retriever {
  trace: string[] = [];
  constructor(private docs: Doc[], private acl: Map<string, Access>) {}
  search(reader: Reader, question: string, k: number): string[] {
    const ids = this.docs.filter((d) => d.tenant === reader.tenant && (d.groups ?? []).some((g) => reader.groups.includes(g)))
      .map((d) => ({ id: d.id, s: score(question, d) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.id);
    this.trace.push(...ids); return ids;
  }
}
```

```ts wrong | Scores everything first and hides the forbidden documents afterwards
class Retriever {
  trace: string[] = [];
  constructor(private docs: Doc[], private acl: Map<string, Access>) {}
  search(reader: Reader, question: string, k: number): string[] {
    const may = (id: string) => { const a = this.acl.get(id); return !!a && a.tenant === reader.tenant && a.groups.some((g) => reader.groups.includes(g)); };
    const ids = this.docs.map((d) => ({ id: d.id, s: score(question, d) })).sort((a, b) => b.s - a.s).map((x) => x.id).filter(may).slice(0, k);
    this.trace.push(...ids); return ids;
  }
}
```

```ts wrong | Treats a document without an owner as public
class Retriever {
  trace: string[] = [];
  constructor(private docs: Doc[], private acl: Map<string, Access>) {}
  search(reader: Reader, question: string, k: number): string[] {
    const may = (id: string) => { const a = this.acl.get(id); return !a || (a.tenant === reader.tenant && a.groups.some((g) => reader.groups.includes(g))); };
    const ids = this.docs.filter((d) => may(d.id)).map((d) => ({ id: d.id, s: score(question, d) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.id);
    this.trace.push(...ids); return ids;
  }
}
```

hint: Write the rule as one method that takes the reader and a document id, looks in `acl`, and returns `false` when there is no entry.
hint: Move the filter to the very start, before `score`. That alone closes two of the leaks, the scoring and the trace.
hint: The simplest safe cache is no cache. If you keep one, the key needs the reader's tenant and groups, and every hit must be checked against `acl` again.
why: The cache is the leak that survives code review, because the filter next to it is correct. Anything that remembers a result needs the same care: an answer cache, a list of suggested questions, a trace that the whole team can open.
