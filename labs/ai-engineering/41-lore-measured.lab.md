---
title: Work out why Lore said 500
minutes: 45
goal: Score retrieval, attribute a wrong answer to the right stage and alarm on a real drop in quality.
---
An engineer asked for the maximum batch size of the ingestion queue. Lore said 500 records. The runbook says 200. Before you touch the prompt, find out which stage lost the fact.

Traces are small hand-written objects. No model or collector is involved.

## code | recall | Recall@k and reciprocal rank
see: check-yourself

Write `score(ranked, relevant, k)`. Return `{ recall, rr }`: the share of the relevant ids that appear in the first `k` results, and 1 divided by the position (from 1) of the first relevant id anywhere in `ranked`, or 0 if none appears. `relevant` is never empty and `ranked` has no duplicates.

```ts starter
function score(ranked: string[], relevant: string[], k: number) {
  const hit = ranked.slice(0, k).some((id) => relevant.includes(id));
  return { recall: hit ? 1 : 0, rr: 0 };
}
```

```ts tests
test('one of two relevant documents in the top 3', () => {
  const r = score(['noise', 'ingest', 'other', 'limits'], ['ingest', 'limits'], 3);
  assert.equal(r.recall, 0.5);
  assert.equal(r.rr, 0.5);
});
test('both found, first at rank 1', () => {
  assert.deepEqual(score(['ingest', 'limits'], ['limits', 'ingest'], 3), { recall: 1, rr: 1 });
});
test('nothing found', () => {
  assert.deepEqual(score(['a', 'b'], ['ingest'], 2), { recall: 0, rr: 0 });
});
test('the rank is looked up in the whole list, the recall only in the first k', () => {
  const r = score(['noise', 'other', 'ingest'], ['ingest'], 2);
  assert.equal(r.recall, 0);
  assert.close(r.rr, 1 / 3, 1e-9);
});
test('two relevant documents cannot both fit in k = 1', () => {
  assert.equal(score(['ingest', 'limits'], ['ingest', 'limits'], 1).recall, 0.5, 'divide by all the relevant documents');
});
```

```ts solution
function score(ranked: string[], relevant: string[], k: number) {
  const found = ranked.slice(0, k).filter((id) => relevant.includes(id)).length;
  const first = ranked.findIndex((id) => relevant.includes(id));
  return { recall: found / relevant.length, rr: first < 0 ? 0 : 1 / (first + 1) };
}
```

```ts wrong | Divides the hits by k, which is precision
function score(ranked: string[], relevant: string[], k: number) {
  const found = ranked.slice(0, k).filter((id) => relevant.includes(id)).length;
  const first = ranked.findIndex((id) => relevant.includes(id));
  return { recall: found / k, rr: first < 0 ? 0 : 1 / (first + 1) };
}
```

```ts wrong | Stops looking for the first relevant document after k results
function score(ranked: string[], relevant: string[], k: number) {
  const top = ranked.slice(0, k);
  const found = top.filter((id) => relevant.includes(id)).length;
  const first = top.findIndex((id) => relevant.includes(id));
  return { recall: found / relevant.length, rr: first < 0 ? 0 : 1 / (first + 1) };
}
```

hint: Recall divides by the number of relevant documents. The mean of `rr` over many queries is MRR.
why: Recall says whether the fact could reach the model at all. Rank says how likely it is to survive packing.

## code | triage | Which stage lost the fact?
see: mental-model

Write `diagnose(trace)`. You know the right value from the runbook (`trace.fact`). Return:

- `'RETRIEVAL_MISS'`: no retrieved document contains the fact
- `'CONTEXT_EXCISION'`: one was retrieved, but the prompt that was sent does not contain the fact
- `'GENERATION_HALLUCINATION'`: the prompt contains it, and the answer does not
- `'OK'`: the answer contains it

Check the stages in that order.

```ts setup
interface Trace { fact: string; docs: string[]; prompt: string; answer: string }
const runbook = 'The ingestion queue batch size is capped at 200 records per worker.';
const base: Trace = { fact: '200 records', docs: [runbook], prompt: runbook, answer: 'The cap is 200 records.' };
const wrong = { ...base, answer: 'The batch size is 500 records.' };
```

```ts starter
function diagnose(trace: Trace): string {
  return trace.answer.includes(trace.fact) ? 'OK' : 'GENERATION_HALLUCINATION';
}
```

```ts tests
test('a right answer is OK', () => {
  assert.equal(diagnose(base), 'OK');
});
test('the runbook was never found', () => {
  assert.equal(diagnose({ ...wrong, docs: ['Cluster sizing guide.'], prompt: 'Cluster sizing guide.' }), 'RETRIEVAL_MISS');
});
test('the runbook was found, but the packer cut it before the number', () => {
  assert.equal(diagnose({ ...wrong, prompt: runbook.slice(0, 40) }), 'CONTEXT_EXCISION');
});
test('the model saw the number and said another', () => {
  assert.equal(diagnose(wrong), 'GENERATION_HALLUCINATION');
});
test('any of the retrieved documents may hold the fact', () => {
  assert.equal(diagnose({ ...base, docs: ['Cluster sizing guide.', runbook] }), 'OK');
});
test('a right answer without the document is a guess, so the search still failed', () => {
  assert.equal(diagnose({ ...base, docs: ['Cluster sizing guide.'], prompt: 'Cluster sizing guide.' }), 'RETRIEVAL_MISS');
});
```

```ts solution
function diagnose(trace: Trace): string {
  if (!trace.docs.some((d) => d.includes(trace.fact))) return 'RETRIEVAL_MISS';
  if (!trace.prompt.includes(trace.fact)) return 'CONTEXT_EXCISION';
  return trace.answer.includes(trace.fact) ? 'OK' : 'GENERATION_HALLUCINATION';
}
```

```ts wrong | Checks that the start of the document reached the prompt, not the fact
function diagnose(trace: Trace): string {
  const top = trace.docs.find((d) => d.includes(trace.fact));
  if (!top) return 'RETRIEVAL_MISS';
  if (!trace.prompt.includes(top.slice(0, 30))) return 'CONTEXT_EXCISION';
  return trace.answer.includes(trace.fact) ? 'OK' : 'GENERATION_HALLUCINATION';
}
```

hint: Ask the same question, "is the fact in here?", of the documents, then the prompt, then the answer.
why: Changing the prompt or the model cannot fix the first two cases, and they look the same to the user.

## code | drift | Alarm on a real drop
see: failure-modes

Write `drift(baseline, window)` for a metric where higher is better. `window` holds recent values, one per query. Return `'insufficient'` when there are fewer than 30 values, `'alert'` when the mean has fallen by **15% of the baseline or more**, and `'ok'` otherwise. The chapter's class alerts at the same line but accepts any number of values; the minimum of 30 is added here, because the mean of a few values says little.

```ts starter
function drift(baseline: number, window: number[]): string {
  const mean = window.reduce((a, b) => a + b, 0) / window.length;
  return Math.abs(baseline - mean) >= 0.15 ? 'alert' : 'ok';
}
```

```ts tests
const of = (v: number, n = 50) => Array.from({ length: n }, () => v);
test('recall 0.74 against a baseline of 0.92 is a 19.6% drop', () => {
  assert.equal(drift(0.92, of(0.74)), 'alert');
});
test('0.79 is a 14% drop', () => {
  assert.equal(drift(0.92, of(0.79)), 'ok');
});
test('the threshold is relative to the baseline', () => {
  assert.equal(drift(0.5, of(0.4)), 'alert');
});
test('five bad queries are not yet evidence', () => {
  assert.equal(drift(0.92, of(0, 5)), 'insufficient');
});
test('an improvement never alerts', () => {
  assert.equal(drift(0.6, of(0.9)), 'ok');
});
test('30 values are enough', () => {
  assert.equal(drift(0.92, of(0.5, 30)), 'alert');
  assert.equal(drift(0.92, of(0.5, 29)), 'insufficient');
});
```

```ts solution
function drift(baseline: number, window: number[]): string {
  if (window.length < 30) return 'insufficient';
  const mean = window.reduce((a, b) => a + b, 0) / window.length;
  return (baseline - mean) / baseline >= 0.15 ? 'alert' : 'ok';
}
```

```ts wrong | Uses the absolute size of the change, so improvements page someone
function drift(baseline: number, window: number[]): string {
  if (window.length < 30) return 'insufficient';
  const mean = window.reduce((a, b) => a + b, 0) / window.length;
  return Math.abs(baseline - mean) / baseline >= 0.15 ? 'alert' : 'ok';
}
```

hint: Divide the fall, with its sign, by the baseline.
why: A page that fires on good news or on five queries is a page people learn to ignore.
