---
title: Search by meaning, then measure the search
minutes: 40
goal: Rank phrases by cosine similarity, score a search with recall@k, find the narrowest vector that still works, and set a threshold from evidence instead of a guess.
viz: embedding-space
---
A model has turned some short phrases into vectors. From here on, everything is arithmetic: which phrases are close, how good the ranking is, how many dimensions you can throw away, and when a score is high enough to act on. You will write each of those four pieces.

Play with the figure below first. Pick a phrase and look at its three nearest neighbours. Then press the button that compares the two banks: "a walk by the river bank" and "open a bank account" share a word, and they are nowhere near each other.

## code | nearest | Find the nearest phrases
see: mental-model

Build what the figure does. Write two functions.

- `cosine(a, b)` returns the cosine similarity of two vectors: the dot product divided by the product of the two lengths. If either vector has length 0, return 0.
- `nearest(text, k)` finds the phrase `text` in `PHRASES`, compares it with every **other** phrase, and returns the best `k` as `{ text, score }`, best first.

The vectors in `PHRASES` point in the same directions as the dots in the figure, but they have different lengths. A raw model output often does, until somebody normalises it.

```ts setup
type Phrase = { text: string; group: string; vector: number[] };
type Hit = { text: string; score: number };
const GROUPS: [string, number[], string[]][] = [
  ['account', [0.85, 0.45, 0.2], ['reset my password', 'I cannot log in', 'forgot my login details', 'my account is locked', 'change my email address', 'two-step code not arriving']],
  ['refund', [-0.2, 0.75, 0.75], ['I want a refund', 'return this item', 'charged twice', 'cancel my order', 'get my money back', 'the invoice is wrong']],
  ['delivery', [-0.85, 0.3, 0.35], ['where is my parcel', 'track my order', 'delivery is late', 'change the shipping address', 'parcel arrived damaged', 'how long does shipping take']],
  ['river', [0.1, -0.85, 0.45], ['a walk by the river bank', 'the stream is flooding', 'fishing at dawn', 'the ferry crossing', 'a boat on the lake', 'water levels are rising']],
  ['banking', [0.4, 0.55, -0.85], ['open a bank account', 'a bank transfer', 'interest on savings', 'my card was declined', 'exchange rate today', 'apply for a loan']],
  ['cooking', [-0.6, -0.45, -0.7], ['boil rice for four', 'a simple lentil soup', 'how to fry an egg', 'bake bread at home', 'spices for biryani', 'how long to roast fish']],
];
const SPREAD = [[0, 0, 0], [0.3, 0.06, -0.1], [-0.08, 0.3, 0.12], [0.16, -0.24, 0.2], [-0.28, -0.08, 0.16], [0.02, 0.18, -0.32]];
// The length of each vector has nothing to do with its meaning.
const PHRASES: Phrase[] = GROUPS.flatMap(([group, centre, texts]) => texts.map((text, i) => {
  const length = 1 + ((text.length * 7) % 10);
  return { text, group, vector: centre.map((c, d) => (c + SPREAD[i][d]) * length) };
}));
```

```ts starter
function cosine(a: number[], b: number[]): number {
  return 0;
}

function nearest(text: string, k: number): Hit[] {
  return [];
}
```

```ts tests
const groupOf = (text: string) => PHRASES.find((p) => p.text === text)!.group;
test('cosine is 1 for the same direction, 0 for a right angle and -1 for opposite', () => {
  assert.close(cosine([3, 4], [3, 4]), 1, 1e-9);
  assert.close(cosine([1, 0], [0, 5]), 0, 1e-9);
  assert.close(cosine([1, 2], [-1, -2]), -1, 1e-9);
});
test('making a vector longer does not change its cosine', () => {
  assert.close(cosine([1, 2, 3], [2, 1, 0]), cosine([10, 20, 30], [2, 1, 0]), 1e-9, 'divide the dot product by both lengths');
});
test('a vector of zeros scores 0, not NaN', () => {
  assert.equal(cosine([0, 0], [1, 1]), 0);
});
test('nearest returns k other phrases, best first', () => {
  const hits = nearest('reset my password', 5);
  assert.equal(hits.length, 5, 'number of hits');
  assert.ok(!hits.some((h) => h.text === 'reset my password'), 'a phrase is always its own best match, so leave it out');
  for (let i = 1; i < hits.length; i += 1) assert.ok(hits[i - 1].score >= hits[i].score, 'the highest score must come first');
});
test('every phrase has its nearest three in its own group, as in the figure', () => {
  for (const p of PHRASES) {
    const near = nearest(p.text, 3).map((h) => h.text);
    const strays = near.filter((t) => groupOf(t) !== p.group);
    assert.equal(strays.length, 0, `"${p.text}" (${p.group}) was matched with "${strays[0]}". Do long vectors win in your ranking?`);
  }
});
test('the two banks are far apart', () => {
  const all = nearest('a walk by the river bank', PHRASES.length - 1);
  const bank = all.find((h) => h.text === 'open a bank account');
  assert.ok(bank !== undefined && bank.score < 0, 'the shared word "bank" must not matter');
});
```

```ts solution
function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa === 0 || bb === 0 ? 0 : dot / Math.sqrt(aa * bb);
}

function nearest(text: string, k: number): Hit[] {
  const me = PHRASES.find((p) => p.text === text);
  if (!me) throw new Error(`no such phrase: ${text}`);
  return PHRASES.filter((p) => p !== me)
    .map((p) => ({ text: p.text, score: cosine(me.vector, p.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, k);
}
```

```ts wrong | Uses the plain dot product, so long vectors win
function cosine(a: number[], b: number[]): number {
  return a.reduce((sum, x, i) => sum + x * b[i], 0);
}
function nearest(text: string, k: number): Hit[] {
  const me = PHRASES.find((p) => p.text === text)!;
  return PHRASES.filter((p) => p !== me).map((p) => ({ text: p.text, score: cosine(me.vector, p.vector) }))
    .sort((x, y) => y.score - x.score).slice(0, k);
}
```

```ts wrong | Sorts as if the score were a distance
function cosine(a: number[], b: number[]): number {
  const dot = a.reduce((sum, x, i) => sum + x * b[i], 0);
  return dot / (Math.hypot(...a) * Math.hypot(...b) || 1);
}
function nearest(text: string, k: number): Hit[] {
  const me = PHRASES.find((p) => p.text === text)!;
  return PHRASES.filter((p) => p !== me).map((p) => ({ text: p.text, score: cosine(me.vector, p.vector) }))
    .sort((x, y) => x.score - y.score).slice(0, k);
}
```

hint: The length of a vector is the square root of the sum of its squared entries.
hint: Sort with `(x, y) => y.score - x.score`. A similarity is best when it is high; a distance is best when it is low.
why: This is the whole of an exact vector search. Many libraries store unit vectors so that the division disappears and only the dot product is left. That shortcut is safe only if every vector really was normalised.

## code | recall | Score a ranking with recall@k
see: semantic-search

Write `recallAtK(results, k)`. Each result holds one question's ranked document ids and the ids that are really relevant. For one question, the score is the share of its **relevant** documents that appear in the first `k`. The answer is the average of those shares over all the questions.

A question with no relevant documents scores 0. An empty list of results scores 0.

```ts setup
type Result = { ranked: string[]; relevant: string[] };
```

```ts starter
function recallAtK(results: Result[], k: number): number {
  // This says whether anything came back. That is not recall.
  return results.filter((r) => r.ranked.length > 0).length / results.length;
}
```

```ts tests
const one = (ranked: string[], relevant: string[]): Result => ({ ranked, relevant });
test('the only relevant document is at position 3 of 5', () => {
  assert.equal(recallAtK([one(['KES-DOC-005', 'KES-DOC-008', 'KES-DOC-001', 'KES-DOC-016', 'KES-DOC-026'], ['KES-DOC-001'])], 5), 1);
});
test('a document below position k does not count', () => {
  assert.equal(recallAtK([one(['KES-DOC-005', 'KES-DOC-008', 'KES-DOC-001'], ['KES-DOC-001'])], 2), 0);
});
test('one of two relevant documents found is a half', () => {
  assert.equal(recallAtK([one(['KES-DOC-020', 'KES-DOC-003'], ['KES-DOC-020', 'KES-DOC-022'])], 5), 0.5, 'this is where recall@k and "did we find anything" part ways');
});
test('every question weighs the same, however many documents it has', () => {
  const results = [one(['a'], ['a']), one(['x', 'y'], ['b', 'c', 'd'])];
  assert.equal(recallAtK(results, 5), 0.5, 'average the shares; do not add up all the documents first');
});
test('nothing to measure gives 0, not NaN', () => {
  assert.equal(recallAtK([], 5), 0, 'an empty list');
  assert.equal(recallAtK([one(['a'], [])], 5), 0, 'a question with no relevant documents');
});
test('twelve questions like the ones in the chapter give 0.7083', () => {
  const hit = one(['a'], ['a']); const miss = one(['z'], ['a']); const half = one(['a', 'z'], ['a', 'b']);
  assert.close(recallAtK([...Array(8).fill(hit), ...Array(3).fill(miss), half], 5), 0.7083, 0.0001);
});
```

```ts solution
function recallAtK(results: Result[], k: number): number {
  if (results.length === 0) return 0;
  let total = 0;
  for (const { ranked, relevant } of results) {
    if (relevant.length === 0) continue;
    const top = new Set(ranked.slice(0, k));
    total += relevant.filter((id) => top.has(id)).length / relevant.length;
  }
  return total / results.length;
}
```

```ts wrong | Counts a question as solved when it found any relevant document
function recallAtK(results: Result[], k: number): number {
  if (results.length === 0) return 0;
  return results.filter((r) => r.ranked.slice(0, k).some((id) => r.relevant.includes(id))).length / results.length;
}
```

```ts wrong | Divides by k, which is precision
function recallAtK(results: Result[], k: number): number {
  if (results.length === 0) return 0;
  return results.reduce((sum, r) => sum + r.ranked.slice(0, k).filter((id) => r.relevant.includes(id)).length / k, 0) / results.length;
}
```

```ts wrong | Pools all the documents, so questions with many of them count for more
function recallAtK(results: Result[], k: number): number {
  let found = 0; let all = 0;
  for (const r of results) { all += r.relevant.length; found += r.ranked.slice(0, k).filter((id) => r.relevant.includes(id)).length; }
  return all === 0 ? 0 : found / all;
}
```

hint: Work out one question first: how many of its relevant ids are in `ranked.slice(0, k)`, divided by how many relevant ids it has.
hint: Then average over the questions, and guard both divisions against 0.
why: 0.7083 does not mean that five of every seven questions worked. With several relevant documents per question, a fraction can be half a success. Say which definition you used whenever you report the number, because dashboards often show the kinder one.

## code | width | Find the narrowest vector that still works
see: matryoshka

The corpus has 40 documents and 32 dimensions, and storage costs money. Write `cheapestWidth(docs, questions, widths, target)`.

For a width `w`, keep only the first `w` numbers of every vector, document and question alike, rank the documents for each question and measure recall@5. Return `{ width, recall, bytes }` for the **smallest** width in `widths` whose recall is at least `target`, or `null` if none is. `bytes` is the size of all the document vectors at 4 bytes per number.

`cosine` and `recallAtK` are given. `widths` is sorted from small to large. The model was not trained for truncation, so do not assume anything about the shape of the curve.

```ts setup
type Doc = { id: string; vector: number[] };
type Question = { vector: number[]; relevant: string[] };
type Choice = { width: number; recall: number; bytes: number };
type Result = { ranked: string[]; relevant: string[] };
const cosine = (a: number[], b: number[]) => {
  let dot = 0; let aa = 0; let bb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; }
  return aa === 0 || bb === 0 ? 0 : dot / Math.sqrt(aa * bb);
};
const recallAtK = (results: Result[], k: number) => results.reduce((sum, r) =>
  sum + r.relevant.filter((id) => r.ranked.slice(0, k).includes(id)).length / r.relevant.length, 0) / results.length;
// A small stand-in for a real model: each question points roughly at its documents.
function corpus(seed: number): { docs: Doc[]; questions: Question[] } {
  const random = seeded(seed);
  const point = () => Array.from({ length: 32 }, () => random() * 2 - 1);
  const docs = Array.from({ length: 40 }, (_, i) => ({ id: `KES-DOC-${String(i + 1).padStart(3, '0')}`, vector: point() }));
  const questions = Array.from({ length: 12 }, (_, q) => {
    const mine = q < 10 ? [docs[q * 3]] : [docs[q], docs[q + 20]];
    const noise = point();
    return { vector: noise.map((n, d) => mine.reduce((s, m) => s + m.vector[d], 0) + n * 1.1), relevant: mine.map((m) => m.id) };
  });
  return { docs, questions };
}
```

```ts starter
function cheapestWidth(docs: Doc[], questions: Question[], widths: number[], target: number): Choice | null {
  const width = widths[widths.length - 1];
  return { width, recall: 1, bytes: docs.length * width * 4 };
}
```

```ts tests
const measure = (c: { docs: Doc[]; questions: Question[] }, w: number) => recallAtK(c.questions.map((q) => ({
  relevant: q.relevant,
  ranked: c.docs.map((d) => ({ id: d.id, s: cosine(q.vector.slice(0, w), d.vector.slice(0, w)) })).sort((a, b) => b.s - a.s).map((d) => d.id),
})), 5);
const WIDTHS = [2, 4, 8, 12, 16, 24, 32];
test('a target of 0.9 is met well before 32 dimensions', () => {
  const c = corpus(2);
  const got = cheapestWidth(c.docs, c.questions, WIDTHS, 0.9);
  const want = WIDTHS.find((w) => measure(c, w) >= 0.9);
  assert.equal(got?.width, want);
  assert.close(got!.recall, measure(c, want!), 1e-9, 'report the recall you measured at that width');
});
test('bytes counts the document vectors only, 4 bytes per number', () => {
  const c = corpus(2);
  const got = cheapestWidth(c.docs, c.questions, [32], 0);
  assert.equal(got?.bytes, 40 * 32 * 4);
});
test('the curve dips, and a narrower width before the dip still counts', () => {
  const c = corpus(337);
  const curve = WIDTHS.map((w) => `${w}: ${measure(c, w).toFixed(3)}`).join(', ');
  const got = cheapestWidth(c.docs, c.questions, WIDTHS, 0.7);
  assert.equal(got?.width, WIDTHS.find((w) => measure(c, w) >= 0.7), `measured curve was ${curve}`);
});
test('a target that no width reaches gives null', () => {
  const c = corpus(2);
  assert.equal(cheapestWidth(c.docs, c.questions, [2], 0.99), null);
});
test('a recall of exactly the target is enough', () => {
  const c = corpus(2);
  assert.equal(cheapestWidth(c.docs, c.questions, [32], measure(c, 32))?.width, 32, 'at least the target');
});
```

```ts solution
function cheapestWidth(docs: Doc[], questions: Question[], widths: number[], target: number): Choice | null {
  for (const width of widths) {
    const results = questions.map((q) => {
      const query = q.vector.slice(0, width);
      const ranked = docs
        .map((d) => ({ id: d.id, score: cosine(query, d.vector.slice(0, width)) }))
        .sort((a, b) => b.score - a.score)
        .map((d) => d.id);
      return { ranked, relevant: q.relevant };
    });
    const recall = recallAtK(results, 5);
    if (recall >= target) return { width, recall, bytes: docs.length * width * 4 };
  }
  return null;
}
```

```ts wrong | Binary search, which assumes that recall only ever rises with width
function cheapestWidth(docs: Doc[], questions: Question[], widths: number[], target: number): Choice | null {
  const at = (width: number) => recallAtK(questions.map((q) => ({
    relevant: q.relevant,
    ranked: docs.map((d) => ({ id: d.id, s: cosine(q.vector.slice(0, width), d.vector.slice(0, width)) })).sort((a, b) => b.s - a.s).map((d) => d.id),
  })), 5);
  let low = 0; let high = widths.length - 1;
  while (low < high) { const mid = (low + high) >> 1; if (at(widths[mid]) >= target) high = mid; else low = mid + 1; }
  const recall = at(widths[low]);
  return recall >= target ? { width: widths[low], recall, bytes: docs.length * widths[low] * 4 } : null;
}
```

```ts wrong | Stops one step early and returns the widest vector that fails
function cheapestWidth(docs: Doc[], questions: Question[], widths: number[], target: number): Choice | null {
  let last: Choice | null = null;
  for (const width of widths) {
    const recall = recallAtK(questions.map((q) => ({
      relevant: q.relevant,
      ranked: docs.map((d) => ({ id: d.id, s: cosine(q.vector.slice(0, width), d.vector.slice(0, width)) })).sort((a, b) => b.s - a.s).map((d) => d.id),
    })), 5);
    if (recall >= target) return last;
    last = { width, recall, bytes: docs.length * width * 4 };
  }
  return null;
}
```

```ts wrong | Asks for more than the target
function cheapestWidth(docs: Doc[], questions: Question[], widths: number[], target: number): Choice | null {
  for (const width of widths) {
    const results = questions.map((q) => {
      const query = q.vector.slice(0, width);
      const ranked = docs
        .map((d) => ({ id: d.id, score: cosine(query, d.vector.slice(0, width)) }))
        .sort((a, b) => b.score - a.score)
        .map((d) => d.id);
      return { ranked, relevant: q.relevant };
    });
    const recall = recallAtK(results, 5);
    if (recall > target) return { width, recall, bytes: docs.length * width * 4 };
  }
  return null;
}
```

hint: `vector.slice(0, width)` truncates. Do it to the question and to the documents.
hint: Walk the widths from small to large, measure each one, and stop at the first that reaches the target.
why: The chapter's own curve has the same dip: 16 dimensions score 0.6667 and 32 score 0.6250. Measuring seven widths takes seconds. A wrong guess about the shape of the curve costs you storage on every document, or answers on every question.

## code | threshold | Set a threshold from labelled data
see: decision

A ticket router picks the category with the nearest centroid and reports the cosine as its score. You want to send the sure ones straight through and hand the rest to a person. What score is "sure"?

Write `pickThreshold(labelled, target)`. Each entry holds a score and whether the router was right that time. A threshold `t` accepts every entry with `score >= t`. Return the **lowest** score in the data that works as a threshold, meaning that the share of correct answers among the accepted entries is at least `target`. Return `null` if no score works.

Several entries can have the same score. A threshold accepts all of them or none.

```ts setup
type Labelled = { score: number; correct: boolean };
const entries = (text: string): Labelled[] => text.split(' ').map((t) => ({ score: Number(t.slice(1)), correct: t[0] === '+' }));
// The same twelve tickets, scored by two embedding models. + means that the category was right.
const MODEL_A = entries('+0.61 +0.58 +0.55 -0.49 +0.47 +0.44 +0.41 +0.38 +0.35 +0.33 -0.22 -0.18');
const MODEL_B = entries('+0.93 +0.92 +0.91 +0.90 +0.90 -0.89 -0.88 +0.87 -0.86 -0.85 -0.84 -0.83');
```

```ts starter
function pickThreshold(labelled: Labelled[], target: number): number | null {
  return 0.8;
}
```

```ts tests
test('model A: 0.33 accepts ten tickets and nine are right', () => {
  assert.equal(pickThreshold(MODEL_A, 0.9), 0.33);
});
test('model B needs a completely different number for the same promise', () => {
  assert.equal(pickThreshold(MODEL_B, 0.9), 0.9);
});
test('a mistake near the top must not end the search', () => {
  assert.equal(pickThreshold(entries('-0.9 +0.8 +0.7 +0.6 +0.5'), 0.8), 0.5, 'accept all five and four are right');
});
test('entries with equal scores are accepted together', () => {
  assert.equal(pickThreshold(entries('+0.9 +0.7 -0.7 -0.7'), 0.6), 0.9, 'at 0.7 all four are accepted, and only two are right');
});
test('the order of the data does not matter', () => {
  assert.equal(pickThreshold([...MODEL_A].reverse(), 0.9), 0.33);
});
test('no threshold is better than a false promise', () => {
  assert.equal(pickThreshold(entries('-0.9 +0.8 -0.7'), 0.9), null);
  assert.equal(pickThreshold([], 0.9), null);
});
```

```ts solution
function pickThreshold(labelled: Labelled[], target: number): number | null {
  const scores = [...new Set(labelled.map((e) => e.score))].sort((a, b) => a - b);
  for (const t of scores) {
    const accepted = labelled.filter((e) => e.score >= t);
    const right = accepted.filter((e) => e.correct).length;
    if (right / accepted.length >= target) return t;
  }
  return null;
}
```

```ts wrong | Uses one fixed number for every model
function pickThreshold(labelled: Labelled[], target: number): number | null {
  return target;
}
```

```ts wrong | Walks down from the top and stops at the first dip
function pickThreshold(labelled: Labelled[], target: number): number | null {
  const sorted = [...labelled].sort((a, b) => b.score - a.score);
  let right = 0; let best: number | null = null;
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i].correct) right += 1;
    if (right / (i + 1) < target) break;
    best = sorted[i].score;
  }
  return best;
}
```

```ts wrong | Splits entries that have the same score
function pickThreshold(labelled: Labelled[], target: number): number | null {
  const sorted = [...labelled].sort((a, b) => b.score - a.score || Number(b.correct) - Number(a.correct));
  let right = 0; let best: number | null = null;
  sorted.forEach((e, i) => { if (e.correct) right += 1; if (right / (i + 1) >= target) best = e.score; });
  return best;
}
```

hint: The only thresholds worth trying are the scores that occur in the data.
hint: Try them from low to high. For each one, filter the entries it accepts and work out the share that is right. Return the first that reaches the target.
why: With model A, 0.33 keeps the promise of 90%. With model B, a ticket that scores 0.88 is a coin toss. The cosine did not tell you that; the labels did. Change the model and the old threshold means nothing, so measure it again on tickets that you did not use to build the router.
