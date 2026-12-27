---
title: Build the gate that stops a bad release
minutes: 50
goal: Count your failures before grading them, measure overlap, check a judge against your labels, unbias a pairwise judge and block a release that regressed.
---
Kestrel's docs assistant answers well in the playground and badly on Tuesdays. Before you change the prompt again, you want a suite that says whether the change helped.

Traces, outputs and judge verdicts are recorded by hand. No model is called.

## code | taxonomy | Count before you build an evaluator
see: error-analysis

You have open-coded some traces: each has a list of failure notes, already mapped to categories. Write `taxonomy(traces)` returning `[category, count]` pairs, where `count` is the number of **traces** that show the category. Sort by count, highest first, then by name.

```ts setup
interface Trace { id: string; codes: string[] }
const TRACES: Trace[] = [
  { id: 't1', codes: ['access_leak'] }, { id: 't2', codes: ['retrieval_miss', 'retrieval_miss', 'retrieval_miss', 'retrieval_miss'] },
  { id: 't3', codes: ['access_leak', 'tone'] }, { id: 't4', codes: [] }, { id: 't5', codes: ['access_leak'] },
];
```

```ts starter
function taxonomy(traces: Trace[]): [string, number][] {
  return [];
}
```

```ts tests
test('each trace counts once for each category it shows', () => {
  assert.deepEqual(taxonomy(TRACES), [['access_leak', 3], ['retrieval_miss', 1], ['tone', 1]]);
});
test('no traces, no categories', () => {
  assert.deepEqual(taxonomy([]), []);
});
test('the most common category comes first, and ties go by name', () => {
  const traces: Trace[] = [{ id: 'a', codes: ['tone', 'access_leak'] }, { id: 'b', codes: ['zero_hits'] }, { id: 'c', codes: ['zero_hits'] }];
  assert.deepEqual(taxonomy(traces), [['zero_hits', 2], ['access_leak', 1], ['tone', 1]]);
});
test('a code that comes back later in the same trace still counts once', () => {
  assert.deepEqual(taxonomy([{ id: 'a', codes: ['tone', 'access_leak', 'tone'] }]), [['access_leak', 1], ['tone', 1]]);
});
```

```ts solution
function taxonomy(traces: Trace[]): [string, number][] {
  const count = new Map<string, number>();
  for (const t of traces) for (const c of new Set(t.codes)) count.set(c, (count.get(c) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
```

```ts wrong | Counts notes, so one noisy trace takes over the ranking
function taxonomy(traces: Trace[]): [string, number][] {
  const count = new Map<string, number>();
  for (const t of traces) for (const c of t.codes) count.set(c, (count.get(c) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
```

hint: A `Set` of each trace's codes removes repeats within that trace.
why: The top row tells you which evaluator to build first. Here it is an access control assertion, not a fluency judge.

## code | rouge | ROUGE-1 recall
see: reference-metrics

Write `recall(reference, candidate)`: the share of the reference's words that the candidate also has. Lower-case both and take words as runs of letters and digits. A word used twice in the reference needs two occurrences in the candidate to count twice.

```ts setup
const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
```

```ts starter
function recall(reference: string, candidate: string): number {
  return candidate.includes(reference) ? 1 : 0;
}
```

```ts tests
test('word order and case do not matter', () => {
  assert.equal(recall('Restart the relay.', 'the RELAY: restart'), 1);
});
test('it is a share of the reference, so extra words are free', () => {
  assert.close(recall('restart the relay', 'please restart it now'), 1 / 3, 1e-9);
});
test('repeats are clipped', () => {
  assert.close(recall('a b a b', 'a b'), 0.5, 1e-9);
  assert.close(recall('a b', 'a a a a'), 0.5, 1e-9);
});
```

```ts solution
function recall(reference: string, candidate: string): number {
  const have = new Map<string, number>();
  for (const w of words(candidate)) have.set(w, (have.get(w) ?? 0) + 1);
  const ref = words(reference);
  let hit = 0;
  for (const w of ref) {
    const n = have.get(w) ?? 0;
    if (n > 0) { hit++; have.set(w, n - 1); }
  }
  return ref.length ? hit / ref.length : 0;
}
```

```ts wrong | Counts a reference word every time it appears anywhere
function recall(reference: string, candidate: string): number {
  const have = new Set(words(candidate));
  const ref = words(reference);
  return ref.filter((w) => have.has(w)).length / ref.length;
}
```

hint: Count the candidate's words, and use one up each time it matches.
why: Recall rewards saying the words, however much else you say. That is why it cannot be your only metric.

## code | kappa | Agreement beyond chance
see: calibration

A person and a judge graded the same answers. Each row is `[human, judge]`, where `true` means pass. Write `kappa(rows)`: Cohen's kappa, the observed agreement minus the agreement chance alone would give, divided by one minus that chance agreement. If chance agreement is exactly 1, return 1.

```ts setup
type Row = [boolean, boolean];
const P = true, F = false;
// The v2 judge on the chapter's twelve test cases.
const V2_TEST: Row[] = [[P, P], [F, F], [P, F], [P, P], [F, F], [P, P], [F, F], [P, P], [F, F], [P, P], [F, F], [P, P]];
```

```ts starter
function kappa(rows: Row[]): number {
  return rows.filter(([h, j]) => h === j).length / rows.length;
}
```

```ts tests
test('the chapter\'s v2 judge on test', () => {
  assert.close(kappa(V2_TEST), 0.8333, 1e-4);
});
test('a judge that passes everything adds nothing, however often it agrees', () => {
  const rows: Row[] = [...Array.from({ length: 9 }, (): Row => [P, P]), [F, P]];
  assert.close(kappa(rows), 0, 1e-12);
});
test('perfect agreement on both classes is 1', () => {
  assert.close(kappa([[P, P], [F, F], [P, P], [F, F]]), 1, 1e-12);
});
test('a judge that is always wrong is below zero', () => {
  assert.ok(kappa([[P, F], [F, P], [P, F], [F, P]]) < 0);
});
```

```ts solution
function kappa(rows: Row[]): number {
  const n = rows.length;
  const observed = rows.filter(([h, j]) => h === j).length / n;
  const human = rows.filter(([h]) => h).length / n;
  const judge = rows.filter(([, j]) => j).length / n;
  const chance = human * judge + (1 - human) * (1 - judge);
  return chance === 1 ? 1 : (observed - chance) / (1 - chance);
}
```

```ts wrong | Uses the person's pass rate twice in the chance term
function kappa(rows: Row[]): number {
  const n = rows.length;
  const observed = rows.filter(([h, j]) => h === j).length / n;
  const human = rows.filter(([h]) => h).length / n;
  const chance = human * human + (1 - human) * (1 - human);
  return chance === 1 ? 1 : (observed - chance) / (1 - chance);
}
```

hint: Chance agreement is (person passes × judge passes) + (person fails × judge fails), each as a share of the rows.
why: Raw agreement is 0.9 for the always-pass judge and kappa is 0. Quote kappa next to every judge score.

## code | swap | Take the position out of the verdict
see: judge-bias

A pairwise judge sees two answers and says `'first'` or `'second'`. Write `compare(judge, a, b)`. Ask twice, with the order swapped. Return `'A'` or `'B'` only when the same answer wins both times; otherwise `'position_bias'`.

```ts setup
type Judge = (first: string, second: string) => 'first' | 'second';
const longer: Judge = (x, y) => (x.length >= y.length ? 'first' : 'second');
const alwaysFirst: Judge = () => 'first';
```

```ts starter
function compare(judge: Judge, a: string, b: string): 'A' | 'B' | 'position_bias' {
  return judge(a, b) === 'first' ? 'A' : 'B';
}
```

```ts tests
test('a judge that follows content gives the same winner both ways', () => {
  assert.equal(compare(longer, 'long answer here', 'short'), 'A');
  assert.equal(compare(longer, 'short', 'long answer here'), 'B');
});
test('a judge that follows position is caught', () => {
  assert.equal(compare(alwaysFirst, 'x', 'y'), 'position_bias');
});
test('a judge that always picks the second place is caught too', () => {
  assert.equal(compare(() => 'second', 'x', 'y'), 'position_bias');
});
```

```ts solution
function compare(judge: Judge, a: string, b: string): 'A' | 'B' | 'position_bias' {
  const one = judge(a, b) === 'first' ? 'A' : 'B';
  const two = judge(b, a) === 'first' ? 'B' : 'A';
  return one === two ? one : 'position_bias';
}
```

```ts wrong | Forgets that the labels move when the order is swapped
function compare(judge: Judge, a: string, b: string): 'A' | 'B' | 'position_bias' {
  const one = judge(a, b);
  const two = judge(b, a);
  return one === two ? (one === 'first' ? 'A' : 'B') : 'position_bias';
}
```

hint: On the second pass `'first'` means `b`.
why: Notice that the `longer` judge passes this check. Swapping removes position bias and does nothing about a preference for length.

## code | gate | The release gate
see: ci

Write `gate(run)` with the thresholds below. Return the names of the failed checks, in this order (an empty list means deploy):

| Name | Passes when |
|---|---|
| `schema` | every case in `schemaOk` is true |
| `flips` | flip rate is at most 0.10, where `flips` lists `[before, after]` labels under a perturbation |
| `rouge` | mean of `rouge` is at least 0.70 |
| `judge` | the share of `true` (pass) verdicts in `judge` is at least 0.8 |

An empty list of results **fails** its check.

```ts setup
interface Run { schemaOk: boolean[]; flips: [string, string][]; rouge: number[]; judge: boolean[] }
const GOOD: Run = { schemaOk: [true, true], flips: Array.from({ length: 10 }, (_, i): [string, string] => ['bug', i === 0 ? 'ask' : 'bug']), rouge: [0.8, 0.6], judge: [true, true, true, true, false] };
```

```ts starter
function gate(run: Run): string[] {
  return [];
}
```

```ts tests
test('a run exactly on the thresholds passes', () => {
  assert.deepEqual(gate(GOOD), []);
});
test('one invalid output fails the schema check', () => {
  assert.deepEqual(gate({ ...GOOD, schemaOk: [true, false] }), ['schema']);
});
test('every failure is reported, in order', () => {
  assert.deepEqual(gate({ schemaOk: [false], flips: [['bug', 'ask']], rouge: [0.5], judge: [true, false] }), ['schema', 'flips', 'rouge', 'judge']);
});
test('a suite that ran nothing does not pass', () => {
  assert.deepEqual(gate({ schemaOk: [], flips: [], rouge: [], judge: [] }), ['schema', 'flips', 'rouge', 'judge']);
});
test('two flips in ten are too many', () => {
  const flips = Array.from({ length: 10 }, (_, i): [string, string] => ['bug', i < 2 ? 'ask' : 'bug']);
  assert.deepEqual(gate({ ...GOOD, flips }), ['flips'], 'the limit is 0.10');
});
```

```ts solution
function gate(run: Run): string[] {
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const failed: string[] = [];
  if (!(run.schemaOk.length && run.schemaOk.every(Boolean))) failed.push('schema');
  if (!(run.flips.length && run.flips.filter(([a, b]) => a !== b).length / run.flips.length <= 0.1)) failed.push('flips');
  if (!(mean(run.rouge) >= 0.7 - 1e-9)) failed.push('rouge');
  if (!(run.judge.length && run.judge.filter(Boolean).length / run.judge.length >= 0.8)) failed.push('judge');
  return failed;
}
```

```ts wrong | Lets an empty suite through
function gate(run: Run): string[] {
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
  const failed: string[] = [];
  if (!run.schemaOk.every(Boolean)) failed.push('schema');
  if (run.flips.filter(([a, b]) => a !== b).length / run.flips.length > 0.1) failed.push('flips');
  if (mean(run.rouge) < 0.7 - 1e-9) failed.push('rouge');
  if (run.judge.filter(Boolean).length / run.judge.length < 0.8) failed.push('judge');
  return failed;
}
```

hint: `[].every(Boolean)` is true, and the mean or share of nothing is `NaN`. Write each condition as "passes when", then negate it.
hint: In floating point the mean of 0.7, 0.7 and 0.7 comes out just under 0.7. Allow a tiny tolerance, or a run exactly on the threshold can fail.
why: A gate that passes when the evals did not run is the failure you find out about in production. The chapter's own gate goes further: below 50 cases it refuses to decide at all.
