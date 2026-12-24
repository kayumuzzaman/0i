---
title: Choose a model with evidence, not with a leaderboard
minutes: 40
goal: Price a request across a repricing threshold, build a shortlist that admits what it does not know, rank models by cost per correct answer, and spot a contaminated score.
---
Lore, the team knowledge copilot, will call a model thousands of times a day, and you have to say which one. The team already has a favourite: the one at the top of a leaderboard.

You will follow the chapter's order instead: hard limits, a shortlist, your own task, the price. Prices and context sizes are the chapter's snapshot of 19 November 2026. Test results are EXAMPLE data.

## number | cliff | Find the cliff in the price list
see: pricing

Claude Haiku 5.5 is priced by prompt length. In dollars per million tokens:

| Prompt | Input | Cached input | Output |
|---|---|---|---|
| up to 100,000 tokens | $0.10 | $0.01 | $0.50 |
| over 100,000 tokens | $0.50 | $0.05 | $2.50 |

Cached tokens count towards the length, and the whole request pays the higher prices.

Lore sends 110,000 prompt tokens per request, of which 100,000 are read from the cache, and gets 1,000 tokens back. A colleague finds 15,000 tokens of old instructions in the cached part that nobody needs. Without them, the prompt is 95,000 tokens, of which 85,000 are cached.

field: One request with 110,000 prompt tokens || 0.0125 || 1% || USD
field: One request with 95,000 prompt tokens || 0.00235 || 1% || USD
field: Saved in 30 days at 20,000 requests a day || 6090 || 1% || USD

hint: First decide which row of the table applies. The cached tokens are part of the prompt length.
hint: Long: 10,000 x 0.50 + 100,000 x 0.05 + 1,000 x 2.50, all divided by 1,000,000.
hint: Short: 10,000 x 0.10 + 85,000 x 0.01 + 1,000 x 0.50, all divided by 1,000,000. The month has 600,000 requests.
why: Fourteen per cent fewer tokens, and the bill falls by more than four fifths. The tokens you removed were the cheapest ones on the list, because they were cached. What they cost you was the threshold.

## code | shortlist | Build a shortlist that knows what it does not know
see: comparing

Write `shortlist(models, limits)`. A model has to meet every limit: an output price of at most `maxPriceOut`, a context window of at least `minContext`, and, if `mustShip` is true, permission to ship its weights inside your product (`shipWeights`).

`null` means that the provider's page did not confirm the value. Sort each model's id into one of three lists:

- `fail`: at least one **known** value breaks a limit.
- `unknown`: no known value breaks a limit, but a value that a limit needs is `null`.
- `pass`: every needed value is known and fine. Sort this list by output price, lowest first, then by id.

`shipWeights` matters only when `mustShip` is true. The other two lists keep the order of the input.

```ts setup
interface Entry { id: string; priceOut: number | null; context: number | null; shipWeights: boolean | null }
interface Need { maxPriceOut: number; minContext: number; mustShip: boolean }
// From the chapter's catalogue. API-only models have no weights to ship.
const CATALOGUE: Entry[] = [
  { id: 'claude-sonnet-5-5', priceOut: 10, context: 1000000, shipWeights: false },
  { id: 'gpt-6.1-terra', priceOut: 5, context: 1050000, shipWeights: false },
  { id: 'gpt-6-luna', priceOut: 0.5, context: 1050000, shipWeights: false },
  { id: 'deepseek-v4-pro', priceOut: 3.96, context: 1000000, shipWeights: null },
  { id: 'deepseek-flash', priceOut: 1.2, context: 1000000, shipWeights: true },
  { id: 'claude-haiku-5-5', priceOut: 0.5, context: 1000000, shipWeights: false },
  { id: 'gemma-4-31b', priceOut: null, context: 256000, shipWeights: true },
  { id: 'command-a-plus-05-2026', priceOut: null, context: 128000, shipWeights: null },
];
```

```ts starter
function shortlist(models: Entry[], limits: Need): { pass: string[]; fail: string[]; unknown: string[] } {
  const ok = models.filter((m) => (m.priceOut as number) <= limits.maxPriceOut && (m.context as number) >= limits.minContext);
  return { pass: ok.map((m) => m.id), fail: [], unknown: [] };
}
```

```ts tests
const need: Need = { maxPriceOut: 5, minContext: 200000, mustShip: false };
test('the five models of the chapter pass, cheapest first', () => {
  assert.deepEqual(shortlist(CATALOGUE, need).pass, ['claude-haiku-5-5', 'gpt-6-luna', 'deepseek-flash', 'deepseek-v4-pro', 'gpt-6.1-terra']);
});
test('a model without a confirmed price is not cheap, it is unknown', () => {
  const r = shortlist(CATALOGUE, need);
  assert.deepEqual(r.unknown, ['gemma-4-31b'], 'in JavaScript, null <= 5 is true');
});
test('one known value that breaks a limit is enough to fail', () => {
  assert.deepEqual(shortlist(CATALOGUE, need).fail, ['claude-sonnet-5-5', 'command-a-plus-05-2026'], 'command-a-plus has no confirmed price, but 128,000 tokens are too few whatever it costs');
});
test('when you must ship the weights, a missing licence is unknown and an API is out', () => {
  const r = shortlist(CATALOGUE, { ...need, mustShip: true });
  assert.deepEqual(r.pass, ['deepseek-flash']);
  assert.deepEqual(r.unknown, ['deepseek-v4-pro', 'gemma-4-31b']);
  assert.deepEqual(r.fail, ['claude-sonnet-5-5', 'gpt-6.1-terra', 'gpt-6-luna', 'claude-haiku-5-5', 'command-a-plus-05-2026']);
});
test('every model ends up in exactly one list', () => {
  const r = shortlist(CATALOGUE, { maxPriceOut: 1, minContext: 1000000, mustShip: false });
  assert.deepEqual([...r.pass, ...r.fail, ...r.unknown].sort(), CATALOGUE.map((m) => m.id).sort());
});
test('a limit that is met exactly is met', () => {
  assert.deepEqual(shortlist([{ id: 'edge', priceOut: 5, context: 200000, shipWeights: null }], need).pass, ['edge']);
});
```

```ts solution
function shortlist(models: Entry[], limits: Need): { pass: string[]; fail: string[]; unknown: string[] } {
  // true: meets the limit, false: breaks it, null: nobody knows
  const checks = (m: Entry): (boolean | null)[] => [
    m.priceOut === null ? null : m.priceOut <= limits.maxPriceOut,
    m.context === null ? null : m.context >= limits.minContext,
    limits.mustShip ? m.shipWeights : true,
  ];
  const pass: Entry[] = [];
  const fail: string[] = [];
  const unknown: string[] = [];
  for (const m of models) {
    const results = checks(m);
    if (results.includes(false)) fail.push(m.id);
    else if (results.includes(null)) unknown.push(m.id);
    else pass.push(m);
  }
  pass.sort((a, b) => (a.priceOut ?? 0) - (b.priceOut ?? 0) || (a.id < b.id ? -1 : 1));
  return { pass: pass.map((m) => m.id), fail, unknown };
}
```

```ts wrong | Compares null as if it were zero, so an unknown price is the best price
function shortlist(models: Entry[], limits: Need): { pass: string[]; fail: string[]; unknown: string[] } {
  const good = (m: any) => m.priceOut <= limits.maxPriceOut && m.context >= limits.minContext && (!limits.mustShip || m.shipWeights === true);
  const pass = models.filter(good).sort((a: any, b: any) => a.priceOut - b.priceOut || (a.id < b.id ? -1 : 1));
  return { pass: pass.map((m) => m.id), fail: models.filter((m) => !good(m)).map((m) => m.id), unknown: [] };
}
```

```ts wrong | Calls a model unknown even when a known value already rules it out
function shortlist(models: Entry[], limits: Need): { pass: string[]; fail: string[]; unknown: string[] } {
  const pass: Entry[] = []; const fail: string[] = []; const unknown: string[] = [];
  for (const m of models) {
    if (m.priceOut === null || m.context === null || (limits.mustShip && m.shipWeights === null)) unknown.push(m.id);
    else if (m.priceOut > limits.maxPriceOut || m.context < limits.minContext || (limits.mustShip && !m.shipWeights)) fail.push(m.id);
    else pass.push(m);
  }
  pass.sort((a, b) => a.priceOut! - b.priceOut! || (a.id < b.id ? -1 : 1));
  return { pass: pass.map((m) => m.id), fail, unknown };
}
```

hint: Give each limit three possible results: met, broken, not known. Test for `null` before you compare.
hint: Look for a broken limit first, then for an unknown one. What is left passes.
why: The third list is the useful one. It is your list of things to look up, and it is short. A filter that keeps unknown models gives you a favourite that you cannot price, and one that drops them silently never tells you what you missed.

## code | per-correct | Rank by cost per correct answer
see: choosing

You ran every shortlisted model on your own tickets. A checker catches wrong answers, so a wrong answer is tried again, up to `maxTries` times. For each ticket, `needs` holds the number of the first try that was correct, or `Infinity` if none ever was.

Write `rank(candidates, maxTries, minShare)`:

- Count **every** call, also the wasted ones. A ticket that is never solved costs `maxTries` calls.
- `share` is the part of the tickets that was solved within `maxTries`.
- `usdPerCorrect` is the money for all calls divided by the number of solved tickets.
- Leave out every model whose `share` is below `minShare`. Sort the others by `usdPerCorrect`, lowest first.

```ts setup
interface Candidate { name: string; usdPerCall: number; needs: number[] }
interface Ranked { name: string; share: number; usdPerCorrect: number }
const never = Infinity;
// EXAMPLE results on six tickets, not measurements of any real model.
const TESTED: Candidate[] = [
  { name: 'example-tiny', usdPerCall: 0.0001, needs: [1, 1, never, never, never, 1] },
  { name: 'example-small', usdPerCall: 0.002, needs: [3, 3, 2, 3, 3, 2] },
  { name: 'example-medium', usdPerCall: 0.004, needs: [1, 1, 1, 1, 2, 1] },
  { name: 'example-large', usdPerCall: 0.02, needs: [1, 1, 1, 1, 1, 1] },
];
```

```ts starter
function rank(candidates: Candidate[], maxTries: number, minShare: number): Ranked[] {
  // The price list says it all.
  return candidates
    .map((c) => ({ name: c.name, share: 1, usdPerCorrect: c.usdPerCall }))
    .sort((a, b) => a.usdPerCorrect - b.usdPerCorrect);
}
```

```ts tests
const names = (r: Ranked[]) => r.map((x) => x.name);
const only = (name: string, maxTries: number) => rank(TESTED.filter((c) => c.name === name), maxTries, 0)[0];
test('a model that is right at once costs its price', () => {
  assert.close(only('example-large', 3).usdPerCorrect, 0.02, 1e-9);
  assert.equal(only('example-large', 3).share, 1);
});
test('half the price and three tries is not cheap', () => {
  assert.close(only('example-small', 3).usdPerCorrect, (16 * 0.002) / 6, 1e-9, '16 calls for 6 correct answers');
  assert.close(only('example-medium', 3).usdPerCorrect, (7 * 0.004) / 6, 1e-9, '7 calls for 6 correct answers');
});
test('tickets that are never solved cost calls too', () => {
  const tiny = only('example-tiny', 3);
  assert.close(tiny.share, 0.5, 1e-9);
  assert.close(tiny.usdPerCorrect, (12 * 0.0001) / 3, 1e-9, '3 calls that worked and 9 that did not, for 3 correct answers');
});
test('fewer tries change who solves what', () => {
  const small = only('example-small', 2);
  assert.close(small.share, 2 / 6, 1e-9, 'only the two tickets that needed 2 tries are solved');
  assert.close(small.usdPerCorrect, (12 * 0.002) / 2, 1e-9);
});
test('quality is a limit, and price decides among those that meet it', () => {
  assert.deepEqual(names(rank(TESTED, 3, 0.9)), ['example-medium', 'example-small', 'example-large'], 'the tiny model is the cheapest per correct answer and leaves half the tickets unsolved');
  assert.deepEqual(names(rank(TESTED, 3, 0.4))[0], 'example-tiny', 'if half the tickets are enough for you');
});
test('a model that solves nothing is left out, not divided by zero', () => {
  assert.deepEqual(names(rank([{ name: 'lost', usdPerCall: 0.001, needs: [never, never] }, TESTED[3]], 3, 0.1)), ['example-large']);
});
test('a share of exactly the minimum is enough', () => {
  assert.deepEqual(names(rank(TESTED.filter((c) => c.name === 'example-tiny'), 3, 0.5)), ['example-tiny'], 'below the minimum is left out, on it is not');
});
```

```ts solution
function rank(candidates: Candidate[], maxTries: number, minShare: number): Ranked[] {
  return candidates
    .map((c) => {
      const calls = c.needs.reduce((n, need) => n + Math.min(need, maxTries), 0);
      const solved = c.needs.filter((need) => need <= maxTries).length;
      return { name: c.name, share: solved / c.needs.length, usdPerCorrect: (calls * c.usdPerCall) / solved };
    })
    .filter((r) => r.share >= minShare)
    .sort((a, b) => a.usdPerCorrect - b.usdPerCorrect);
}
```

```ts wrong | Counts the calls of solved tickets only, so failures are free
function rank(candidates: Candidate[], maxTries: number, minShare: number): Ranked[] {
  return candidates.map((c) => {
    const solved = c.needs.filter((need) => need <= maxTries);
    const calls = solved.reduce((n, need) => n + need, 0);
    return { name: c.name, share: solved.length / c.needs.length, usdPerCorrect: (calls * c.usdPerCall) / solved.length };
  }).filter((r) => r.share >= minShare).sort((a, b) => a.usdPerCorrect - b.usdPerCorrect);
}
```

```ts wrong | Divides by all tickets instead of the solved ones
function rank(candidates: Candidate[], maxTries: number, minShare: number): Ranked[] {
  return candidates.map((c) => {
    const calls = c.needs.reduce((n, need) => n + Math.min(need, maxTries), 0);
    const solved = c.needs.filter((need) => need <= maxTries).length;
    return { name: c.name, share: solved / c.needs.length, usdPerCorrect: (calls * c.usdPerCall) / c.needs.length };
  }).filter((r) => r.share >= minShare).sort((a, b) => a.usdPerCorrect - b.usdPerCorrect);
}
```

```ts wrong | Leaves out a model that meets the minimum share exactly
function rank(candidates: Candidate[], maxTries: number, minShare: number): Ranked[] {
  return candidates
    .map((c) => {
      const calls = c.needs.reduce((n, need) => n + Math.min(need, maxTries), 0);
      const solved = c.needs.filter((need) => need <= maxTries).length;
      return { name: c.name, share: solved / c.needs.length, usdPerCorrect: (calls * c.usdPerCall) / solved };
    })
    .filter((r) => r.share > minShare)
    .sort((a, b) => a.usdPerCorrect - b.usdPerCorrect);
}
```

hint: `Math.min(need, maxTries)` is the number of calls for a ticket, also when `need` is `Infinity`.
hint: A ticket is solved when `need <= maxTries`.
why: The price list put the small model ahead of the medium one, and your own tickets turned that round. They also show what the cheapest number hides: it belongs to a model that gives up on half your customers.

## code | contamination | Find the model that has seen the exam
see: benchmarks

A contaminated model has met a benchmark's questions in training. You can catch it by asking the same questions in other words. Every model loses a little, and one that remembers the wording loses much more.

Write `audit(scores, limit)`. Each entry has the score on the `original` questions and on the `paraphrased` ones.

- `ranking`: the names, ordered by the paraphrased score, highest first.
- `suspects`: the names, in input order, whose **gap** (original minus paraphrased) is more than `limit` above the **median** gap of all models. With an even number of models, the median is the mean of the two middle gaps.

```ts setup
interface Score { name: string; original: number; paraphrased: number }
```

```ts starter
function audit(scores: Score[], limit: number): { ranking: string[]; suspects: string[] } {
  const board = [...scores].sort((a, b) => b.original - a.original);
  return { ranking: board.map((s) => s.name), suspects: [] };
}
```

```ts tests
const board: Score[] = [
  { name: 'aster', original: 0.91, paraphrased: 0.74 },
  { name: 'birch', original: 0.89, paraphrased: 0.85 },
  { name: 'cedar', original: 0.86, paraphrased: 0.81 },
  { name: 'dahlia', original: 0.82, paraphrased: 0.78 },
  { name: 'elm', original: 0.75, paraphrased: 0.7 },
];
test('the leader on the original questions falls to fourth place', () => {
  assert.deepEqual(audit(board, 0.05).ranking, ['birch', 'cedar', 'dahlia', 'aster', 'elm']);
});
test('only the model that differs from its peers is a suspect', () => {
  assert.deepEqual(audit(board, 0.05).suspects, ['aster'], 'the median gap is 0.05 and aster loses 0.17');
});
test('when all scores are inflated alike, nobody is a suspect and the order stays', () => {
  const inflated: Score[] = [
    { name: 'p', original: 0.9, paraphrased: 0.78 }, { name: 'q', original: 0.85, paraphrased: 0.74 },
    { name: 'r', original: 0.8, paraphrased: 0.67 }, { name: 's', original: 0.7, paraphrased: 0.58 },
  ];
  assert.deepEqual(audit(inflated, 0.05), { ranking: ['p', 'q', 'r', 's'], suspects: [] }, 'gaps of 0.11 to 0.13 are large and equal');
});
test('two heavy cheaters do not hide each other', () => {
  const two: Score[] = [
    { name: 'a', original: 0.8, paraphrased: 0.78 }, { name: 'b', original: 0.8, paraphrased: 0.5 }, { name: 'c', original: 0.8, paraphrased: 0.77 },
    { name: 'd', original: 0.8, paraphrased: 0.2 }, { name: 'e', original: 0.8, paraphrased: 0.76 },
  ];
  assert.deepEqual(audit(two, 0.2).suspects, ['b', 'd'], 'a mean is pulled up by the cheaters, a median is not');
});
test('with an even number of models, the median lies between the two middle gaps', () => {
  const four: Score[] = [0, 0, 0.2, 0.3].map((gap, i) => ({ name: `m${i}`, original: 0.9, paraphrased: 0.9 - gap }));
  assert.deepEqual(audit(four, 0.15).suspects, ['m3'], 'gaps 0, 0, 0.2 and 0.3: the median is 0.1');
});
test('your input stays in its order', () => { const copy = structuredClone(board); audit(copy, 0.05); assert.deepEqual(copy, board); });
test('a gap of exactly the limit above the median is not more than the limit', () => {
  const edge: Score[] = [0, 0, 0.25].map((gap, i) => ({ name: `e${i}`, original: 0.75, paraphrased: 0.75 - gap }));
  assert.deepEqual(audit(edge, 0.25).suspects, []);
});
test('the median is the middle of the sorted gaps, not of the list', () => {
  const list: Score[] = [
    { name: 'a', original: 0.5, paraphrased: 0.5 }, { name: 'b', original: 0.5, paraphrased: 0.5 }, { name: 'c', original: 0.9, paraphrased: 0.5 },
    { name: 'd', original: 0.5, paraphrased: 0.5 }, { name: 'e', original: 0.5, paraphrased: 0.5 },
  ];
  assert.deepEqual(audit(list, 0.05).suspects, ['c']);
});
```

```ts solution
function audit(scores: Score[], limit: number): { ranking: string[]; suspects: string[] } {
  const gap = (s: Score) => s.original - s.paraphrased;
  const gaps = scores.map(gap).sort((a, b) => a - b);
  const half = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 === 1 ? gaps[half] : (gaps[half - 1] + gaps[half]) / 2;
  return {
    ranking: [...scores].sort((a, b) => b.paraphrased - a.paraphrased).map((s) => s.name),
    suspects: scores.filter((s) => gap(s) - median > limit).map((s) => s.name),
  };
}
```

```ts wrong | Flags every large gap, although all models lose the same
function audit(scores: Score[], limit: number): { ranking: string[]; suspects: string[] } {
  return {
    ranking: [...scores].sort((a, b) => b.paraphrased - a.paraphrased).map((s) => s.name),
    suspects: scores.filter((s) => s.original - s.paraphrased > limit).map((s) => s.name),
  };
}
```

```ts wrong | Compares with the average gap, which the cheaters pull up
function audit(scores: Score[], limit: number): { ranking: string[]; suspects: string[] } {
  const gap = (s: Score) => s.original - s.paraphrased;
  const mean = scores.reduce((n, s) => n + gap(s), 0) / scores.length;
  return {
    ranking: [...scores].sort((a, b) => b.paraphrased - a.paraphrased).map((s) => s.name),
    suspects: scores.filter((s) => gap(s) - mean > limit).map((s) => s.name),
  };
}
```

```ts wrong | Flags a model that is exactly at the limit
function audit(scores: Score[], limit: number): { ranking: string[]; suspects: string[] } {
  const gap = (s: Score) => s.original - s.paraphrased;
  const gaps = scores.map(gap).sort((a, b) => a - b);
  const half = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 === 1 ? gaps[half] : (gaps[half - 1] + gaps[half]) / 2;
  return {
    ranking: [...scores].sort((a, b) => b.paraphrased - a.paraphrased).map((s) => s.name),
    suspects: scores.filter((s) => gap(s) - median >= limit).map((s) => s.name),
  };
}
```

hint: Work out all gaps first. Sort a copy of them to find the middle one, and give `sort` a comparison function.
hint: A suspect stands out from the other models. A gap that everybody has is inflation, not cheating.
why: This is the shape of the result the chapter reports: contamination lifted the scores of 47 models and hardly moved their order, with few exceptions. So read an absolute score as an upper bound, and trust an order more than a number. Trust your own twenty tickets more than both.
