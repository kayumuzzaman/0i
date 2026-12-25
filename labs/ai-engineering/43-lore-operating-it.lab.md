---
title: Run Lore on the day the new model ships
minutes: 40
goal: Enforce a token quota that holds under concurrency, trip a canary breaker and gate a model on its worst cases.
---
The finance team has a monthly token quota, a candidate model is waiting for its canary and someone wants it promoted today. You are on call.

Token counts, outcomes and eval scores are plain values. No model or gateway is involved.

## code | quota | Reserve before you spend
see: failure-modes

A request's true token count is known only after the model answers, and many requests run at once. Write `Quota` with a monthly `limit`:

- `reserve(estimate)` holds that many tokens and returns `true`, or returns `false` if spent plus held plus `estimate` would pass the limit.
- `settle(estimate, actual)` releases the hold and records what was really spent.

```ts starter
class Quota {
  spent = 0;
  held = 0;
  constructor(private limit: number) {}
  reserve(estimate: number): boolean {
    return this.spent + estimate <= this.limit;
  }
  settle(estimate: number, actual: number): void {
    this.spent += actual;
  }
}
```

```ts tests
test('a request that fits is allowed, up to the exact limit', () => {
  assert.equal(new Quota(1000).reserve(1000), true);
});
test('requests still running count against the limit', () => {
  const q = new Quota(1000);
  assert.equal(q.reserve(700), true);
  assert.equal(q.reserve(700), false);
});
test('settling frees the unused part of the hold', () => {
  const q = new Quota(1000);
  q.reserve(700);
  q.settle(700, 200);
  assert.equal(q.spent, 200);
  assert.equal(q.held, 0);
  assert.equal(q.reserve(800), true);
});
test('a refused request holds nothing', () => {
  const q = new Quota(1000);
  q.reserve(2000);
  assert.equal(q.reserve(1000), true);
});
test('settling one request leaves the others on hold', () => {
  const q = new Quota(1000);
  q.reserve(400);
  q.reserve(400);
  q.settle(400, 100);
  assert.equal(q.reserve(600), false, '100 spent, 400 still held and 600 more would pass 1000');
  assert.equal(q.reserve(500), true);
});
test('an answer that ran longer than the estimate is recorded in full', () => {
  const q = new Quota(1000);
  q.reserve(100);
  q.settle(100, 900);
  assert.equal(q.spent, 900);
  assert.equal(q.reserve(200), false);
});
```

```ts solution
class Quota {
  spent = 0;
  held = 0;
  constructor(private limit: number) {}
  reserve(estimate: number): boolean {
    if (this.spent + this.held + estimate > this.limit) return false;
    this.held += estimate;
    return true;
  }
  settle(estimate: number, actual: number): void {
    this.held -= estimate;
    this.spent += actual;
  }
}
```

```ts wrong | Checks what is already spent and ignores requests in flight
class Quota {
  spent = 0;
  held = 0;
  constructor(private limit: number) {}
  reserve(estimate: number): boolean {
    return this.spent + estimate <= this.limit;
  }
  settle(estimate: number, actual: number): void {
    this.spent += actual;
  }
}
```

```ts wrong | Clears every hold when one request settles
class Quota {
  spent = 0;
  held = 0;
  constructor(private limit: number) {}
  reserve(estimate: number): boolean {
    if (this.spent + this.held + estimate > this.limit) return false;
    this.held += estimate;
    return true;
  }
  settle(estimate: number, actual: number): void {
    this.held = 0;
    this.spent += actual;
  }
}
```

hint: Add the estimate to `held` only when you allow the request.
why: In one process the check and the hold run without a gap. With several gateways they must be one atomic operation in a shared store.

## code | breaker | Trip the canary breaker
see: mental-model

Write `modelFor(bucket, percent, outcomes)`. `bucket` is a number from 0 to 99 fixed for each user. `outcomes` lists earlier calls in order, each with the `model` that served it and whether it was `ok`. Return `'canary'` if `bucket` is below `percent`, otherwise `'primary'`. Once the canary has failed three times in a row, always return `'primary'`. Primary calls neither add to nor reset that run, and later successes do not close the breaker.

```ts setup
type Outcome = { model: 'primary' | 'canary'; ok: boolean };
const c = (ok: boolean): Outcome => ({ model: 'canary', ok });
const p = (ok: boolean): Outcome => ({ model: 'primary', ok });
```

```ts starter
function modelFor(bucket: number, percent: number, outcomes: Outcome[]): 'primary' | 'canary' {
  if (outcomes.filter((o) => !o.ok).length >= 3) return 'primary';
  return bucket < percent ? 'canary' : 'primary';
}
```

```ts tests
test('the split follows the bucket', () => {
  assert.equal(modelFor(4, 5, []), 'canary');
  assert.equal(modelFor(5, 5, []), 'primary');
});
test('three canary failures in a row trip it', () => {
  assert.equal(modelFor(0, 5, [c(false), c(false), c(false)]), 'primary');
});
test('a canary success resets the run', () => {
  assert.equal(modelFor(0, 5, [c(false), c(false), c(true), c(false)]), 'canary');
});
test('primary failures are not the canary’s fault', () => {
  assert.equal(modelFor(0, 5, [p(false), p(false), p(false)]), 'canary');
});
test('a primary success does not hide the canary’s failures', () => {
  assert.equal(modelFor(0, 5, [c(false), c(false), p(true), c(false)]), 'primary');
});
test('the breaker stays open', () => {
  assert.equal(modelFor(0, 5, [c(false), c(false), c(false), c(true)]), 'primary');
});
```

```ts solution
function modelFor(bucket: number, percent: number, outcomes: Outcome[]): 'primary' | 'canary' {
  let run = 0;
  for (const o of outcomes) {
    if (o.model !== 'canary') continue;
    run = o.ok ? 0 : run + 1;
    if (run >= 3) return 'primary';
  }
  return bucket < percent ? 'canary' : 'primary';
}
```

```ts wrong | Lets every successful call reset the run, whichever model served it
function modelFor(bucket: number, percent: number, outcomes: Outcome[]): 'primary' | 'canary' {
  let run = 0;
  for (const o of outcomes) {
    if (o.ok) run = 0;
    else if (o.model === 'canary') run += 1;
    if (run >= 3) return 'primary';
  }
  return bucket < percent ? 'canary' : 'primary';
}
```

hint: Walk the outcomes in order, skip primary calls and return as soon as the run reaches three.
why: A real breaker also needs a rule for trying again, and a manual reset. A count of failures in a row misses a canary that fails every other call, so watch its error rate too.

## code | gate | Do not let the average hide a broken case
see: check-yourself

Write `canPromote(baseline, candidate)`. Each is a list of scores for the same eval cases in the same order, as whole numbers from 0 to 100. Promote only if the candidate's total is higher and no single case drops by more than 10. Refuse empty lists and lists of different lengths.

```ts starter
function canPromote(baseline: number[], candidate: number[]): boolean {
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return mean(candidate) > mean(baseline);
}
```

```ts tests
test('better everywhere is promoted', () => {
  assert.equal(canPromote([70, 80, 90], [75, 85, 92]), true);
});
test('a small dip on one case is tolerated', () => {
  assert.equal(canPromote([80, 80], [95, 70]), true);
});
test('a broken runbook blocks it, however good the mean', () => {
  assert.equal(canPromote([60, 60, 90], [95, 95, 40]), false);
});
test('no gain, no promotion', () => {
  assert.equal(canPromote([80, 80], [80, 80]), false);
});
test('a missing case is not a pass', () => {
  assert.equal(canPromote([50, 90], [70]), false);
});
test('a shorter or an empty list is refused, whatever its scores', () => {
  assert.equal(canPromote([10, 10, 10], [90, 90]), false);
  assert.equal(canPromote([], [90]), false);
});
test('a longer list is refused too', () => {
  assert.equal(canPromote([50], [60, 90]), false, 'the two runs did not see the same cases');
});
```

```ts solution
function canPromote(baseline: number[], candidate: number[]): boolean {
  if (baseline.length === 0 || baseline.length !== candidate.length) return false;
  const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  return total(candidate) > total(baseline) && candidate.every((s, i) => s >= baseline[i]! - 10);
}
```

```ts wrong | Compares means only
function canPromote(baseline: number[], candidate: number[]): boolean {
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return mean(candidate) > mean(baseline);
}
```

hint: Check the lengths first, then use `every` with the index to compare case by case.
why: The thresholds are choices to make before you see the results. With noisy graders, repeat each case and use a confidence interval.
