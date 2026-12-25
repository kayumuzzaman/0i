---
title: Make Lore answer only from what the asker may read
minutes: 40
goal: Filter before ranking, check every citation and move to a new embedding model without downtime.
---
Alice is on the platform team at Kestrel, in the groups `eng` and `infra`. She asks how Kafka partitions are rebalanced. The corpus also holds another team's documents and an executive memo.

The vectors are two numbers long and written by hand. No model runs.

## code | retrieve | Filter first, then rank
see: mental-model

Write `retrieve(docs, user, query, k)`. It returns the ids of the `k` best documents the user may read, best first, ranked by dot product with `query` (all vectors have length 1). A user may read a document only when the **tenant matches** and they **share at least one group**.

```ts setup
interface Doc { id: string; tenant: string; groups: string[]; vec: [number, number] }
interface User { tenant: string; groups: string[] }
const doc = (id: string, tenant: string, groups: string[], vec: [number, number]): Doc => ({ id, tenant, groups, vec });
const corpus = [
  doc('acme_kafka', 'acme', ['eng'], [1, 0]),
  doc('exec_memo', 'platform', ['exec'], [1, 0]),
  doc('acme_ops', 'acme', ['infra'], [1, 0]),
  doc('kafka_01', 'platform', ['eng', 'infra'], [0.96, 0.28]),
  doc('runbook_04', 'platform', ['infra'], [0.8, 0.6]),
  doc('lunch', 'platform', ['eng'], [0, 1]),
];
const alice: User = { tenant: 'platform', groups: ['eng', 'infra'] };
```

```ts starter
function retrieve(docs: Doc[], user: User, query: [number, number], k: number): string[] {
  const score = (d: Doc) => d.vec[0] * query[0] + d.vec[1] * query[1];
  return [...docs]
    .sort((a, b) => score(b) - score(a))
    .slice(0, k)
    .filter((d) => d.tenant === user.tenant)
    .map((d) => d.id);
}
```

```ts tests
test('Alice gets her two best documents', () => {
  assert.deepEqual(retrieve(corpus, alice, [1, 0], 2), ['kafka_01', 'runbook_04']);
});
test('the same tenant is not enough for the executive memo', () => {
  assert.ok(!retrieve(corpus, alice, [1, 0], 10).includes('exec_memo'));
});
test('the same group name in another tenant opens nothing', () => {
  assert.ok(retrieve(corpus, alice, [1, 0], 10).every((id) => !id.startsWith('acme')));
});
test('a user with no groups gets nothing', () => {
  assert.deepEqual(retrieve(corpus, { tenant: 'platform', groups: [] }, [1, 0], 3), []);
});
test('one shared group is enough', () => {
  assert.deepEqual(retrieve(corpus, { tenant: 'platform', groups: ['infra'] }, [1, 0], 5), ['kafka_01', 'runbook_04'], 'kafka_01 is open to eng and to infra');
});
```

```ts solution
function retrieve(docs: Doc[], user: User, query: [number, number], k: number): string[] {
  const score = (d: Doc) => d.vec[0] * query[0] + d.vec[1] * query[1];
  return docs
    .filter((d) => d.tenant === user.tenant && d.groups.some((g) => user.groups.includes(g)))
    .sort((a, b) => score(b) - score(a))
    .slice(0, k)
    .map((d) => d.id);
}
```

```ts wrong | Takes the top k from everyone's documents and filters afterwards
function retrieve(docs: Doc[], user: User, query: [number, number], k: number): string[] {
  const score = (d: Doc) => d.vec[0] * query[0] + d.vec[1] * query[1];
  return [...docs]
    .sort((a, b) => score(b) - score(a))
    .slice(0, k)
    .filter((d) => d.tenant === user.tenant && d.groups.some((g) => user.groups.includes(g)))
    .map((d) => d.id);
}
```

```ts wrong | Asks for every group of the document instead of one
function retrieve(docs: Doc[], user: User, query: [number, number], k: number): string[] {
  const score = (d: Doc) => d.vec[0] * query[0] + d.vec[1] * query[1];
  return docs
    .filter((d) => d.tenant === user.tenant && d.groups.every((g) => user.groups.includes(g)))
    .sort((a, b) => score(b) - score(a))
    .slice(0, k)
    .map((d) => d.id);
}
```

hint: Two conditions joined by `&&`, applied before `sort` and `slice`.
why: Post-filtering returns nothing when other teams own the closest chunks. In SQL the same rule is part of the `WHERE` clause.

## code | cite | No invented citations
see: failure-modes

The model writes citations as `[doc_id]`. Write `badCitations(answer, retrieved)`: the ids cited in `answer` that are **not** in `retrieved`, each once, in order of first appearance.

```ts starter
function badCitations(answer: string, retrieved: string[]): string[] {
  return [];
}
```

```ts tests
test('an invented document is caught', () => {
  assert.deepEqual(badCitations('Rebalance [kafka_01]. Restart [kafka_99] [kafka_99].', ['kafka_01']), ['kafka_99']);
});
test('a real document that was not retrieved is also bad', () => {
  assert.deepEqual(badCitations('See [exec_memo] and [runbook_04].', ['runbook_04']), ['exec_memo']);
});
test('an answer with good citations passes', () => {
  assert.deepEqual(badCitations('A [kafka_01] B [runbook_04]', ['runbook_04', 'kafka_01']), []);
});
test('the order is the order of the answer', () => {
  assert.deepEqual(badCitations('See [zoo_9], then [api_1], then [zoo_9].', []), ['zoo_9', 'api_1']);
});
test('part of a real id is not a real id', () => {
  assert.deepEqual(badCitations('See [kafka_0].', ['kafka_01']), ['kafka_0']);
});
```

```ts solution
function badCitations(answer: string, retrieved: string[]): string[] {
  const cited = [...answer.matchAll(/\[([\w-]+)\]/g)].map((m) => m[1]!);
  return [...new Set(cited)].filter((id) => !retrieved.includes(id));
}
```

```ts wrong | Looks only at the first citation
function badCitations(answer: string, retrieved: string[]): string[] {
  const first = /\[([\w-]+)\]/.exec(answer)?.[1];
  return first && !retrieved.includes(first) ? [first] : [];
}
```

hint: `matchAll` with the `g` flag, then a `Set`.
why: This proves only that the cited chunk was in the context. Whether it supports the sentence is a job for evals.

## code | promote | Switch embedding models safely
see: mental-model

Lore is moving to a new embedding model and writes to two indexes. Write `activeIndex(docs, v2)`: `docs` lists every document with its current `version`, and `v2` maps a document id to the version that the shadow index holds. Return `'v2'` only when **every** document is in the shadow index at its current version, otherwise `'v1'`.

```ts setup
interface Doc { id: string; version: number }
const docs: Doc[] = [{ id: 'a', version: 1 }, { id: 'b', version: 3 }];
```

```ts starter
function activeIndex(docs: Doc[], v2: Record<string, number>): 'v1' | 'v2' {
  return Object.keys(v2).length > 0 ? 'v2' : 'v1';
}
```

```ts tests
test('a half-finished backfill stays on v1', () => {
  assert.equal(activeIndex(docs, { a: 1 }), 'v1');
});
test('complete and current means promote', () => {
  assert.equal(activeIndex(docs, { a: 1, b: 3 }), 'v2');
});
test('an edit that the shadow index missed blocks promotion', () => {
  assert.equal(activeIndex(docs, { a: 1, b: 2 }), 'v1');
});
test('leftovers of deleted documents do not make up the numbers', () => {
  assert.equal(activeIndex(docs, { a: 1, gone: 1 }), 'v1');
});
```

```ts solution
function activeIndex(docs: Doc[], v2: Record<string, number>): 'v1' | 'v2' {
  return docs.every((d) => v2[d.id] === d.version) ? 'v2' : 'v1';
}
```

```ts wrong | Compares counts
function activeIndex(docs: Doc[], v2: Record<string, number>): 'v1' | 'v2' {
  return Object.keys(v2).length >= docs.length ? 'v2' : 'v1';
}
```

hint: Check each document, not the size of the index.
why: A count can reach 100% while some vectors are stale. Deletions have to reach both indexes too, or the switch brings removed pages back.
