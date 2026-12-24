---
title: Keep control of the flow
minutes: 35
goal: Pick the pattern a job needs, then write an evaluator loop that always ends, a planner that can change its mind and a judge for summaries.
---
Kestrel's on-call team wants help with incident updates. In a workflow your code decides what happens next. The models only fill in the steps.

Every model reply here is a function or a recorded value in the page. No model is called.

## sort | pattern | Which pattern does the job need?
see: pattern-catalogue
Match each job to the pattern that fits it.
item: Extract service and severity from a log, then write a mitigation plan from that extraction || Prompt chaining || The second step consumes the checked output of the first.
item: Send a ticket to the billing, access or technical handler || Routing || Classify once, then run one small, focused prompt.
item: Summarise three service log streams that do not depend on each other || Parallelisation || The subtasks are fixed in advance and can run at once.
item: Ask the same "is this an outage?" question five times and take the majority || Parallelisation || This is the voting form of parallelisation.
item: Investigate a fault where the services to inspect are known only after reading the report || Orchestrator-workers || The subtasks are decided at run time by a central model.
item: Draft a fix, have the report show which other files matter, and delegate one edit to each || Orchestrator-workers || The number and shape of the subtasks depend on the input.
why: Each pattern keeps the next step in your code or in one bounded decision, which is what makes a failure easy to find.

## code | refine | An evaluator loop that always ends
see: pattern-catalogue

Write `refine(draft, evaluate, improve, maxIterations)`.

- Evaluate the draft. If it passes, return it.
- Otherwise `improve(draft, missing)` and evaluate again. **At most `maxIterations` evaluations.**
- Also stop early when a new draft scores **no higher** than the one before. It is not getting anywhere.
- Return `{ draft, score, passed, evaluations }`, where `draft` is the **best-scoring** draft seen, with its score.

The score is how many of the four criteria the draft meets: timeline, customer impact, action items, blameless tone.

```ts setup
interface Verdict { score: number; missing: string[] }
type Evaluate = (draft: string) => Verdict;
type Improve = (draft: string, missing: string[]) => string;
const PARTS: Record<string, string> = { timeline: '14:00 alert.', impact: 'Logins failed.', actions: 'Add a pool limit.', blameless: 'The limit was unset.' };
const evaluate: Evaluate = (d) => {
  const missing = Object.keys(PARTS).filter((k) => !d.includes(PARTS[k]!));
  return { score: 4 - missing.length, missing };
};
const addOne: Improve = (d, missing) => `${d} ${PARTS[missing[0]!]}`;
```

```ts starter
function refine(draft: string, evaluate: Evaluate, improve: Improve, maxIterations: number) {
  let verdict = evaluate(draft);
  let evaluations = 1;
  while (verdict.missing.length > 0) {
    draft = improve(draft, verdict.missing);
    verdict = evaluate(draft);
    evaluations++;
  }
  return { draft, score: verdict.score, passed: true, evaluations };
}
```

```ts tests
test('a draft that can be fixed is fixed', () => {
  const r = refine('Outage.', evaluate, addOne, 10);
  assert.equal(r.passed, true);
  assert.equal(r.score, 4);
  assert.equal(r.evaluations, 5);
});
test('the iteration cap holds, and says it did not pass', () => {
  const r = refine('Outage.', evaluate, addOne, 3);
  assert.equal(r.evaluations, 3);
  assert.equal(r.passed, false);
  assert.equal(r.score, 2);
});
test('a generator that changes nothing is stopped at once', () => {
  let calls = 0;
  const stuck: Improve = (d) => { if (++calls > 20) throw new Error('still looping'); return d; };
  const r = refine('Outage.', evaluate, stuck, 10);
  assert.equal(r.evaluations, 2, 'the second score is no higher than the first');
});
test('a worse rewrite does not replace the best draft', () => {
  const steps = ['14:00 alert. Logins failed.', 'Sorry.'];
  const r = refine('14:00 alert.', evaluate, () => steps.shift()!, 10);
  assert.equal(r.draft, '14:00 alert. Logins failed.');
  assert.equal(r.score, 2);
  assert.equal(r.passed, false);
});
```

```ts solution
function refine(draft: string, evaluate: Evaluate, improve: Improve, maxIterations: number) {
  let verdict = evaluate(draft);
  let best = { draft, score: verdict.score, passed: verdict.missing.length === 0 };
  let evaluations = 1;
  while (verdict.missing.length > 0 && evaluations < maxIterations) {
    const next = improve(draft, verdict.missing);
    const nextVerdict = evaluate(next);
    evaluations++;
    const stalled = nextVerdict.score <= verdict.score;
    if (nextVerdict.score > best.score) best = { draft: next, score: nextVerdict.score, passed: nextVerdict.missing.length === 0 };
    if (stalled) break;
    draft = next;
    verdict = nextVerdict;
  }
  return { ...best, evaluations };
}
```

```ts wrong | Caps the loop but returns whatever came last
function refine(draft: string, evaluate: Evaluate, improve: Improve, maxIterations: number) {
  let verdict = evaluate(draft);
  let evaluations = 1;
  while (verdict.missing.length > 0 && evaluations < maxIterations) {
    const before = verdict.score;
    draft = improve(draft, verdict.missing);
    verdict = evaluate(draft);
    evaluations++;
    if (verdict.score <= before) break;
  }
  return { draft, score: verdict.score, passed: verdict.missing.length === 0, evaluations };
}
```

hint: Keep two things: the latest draft, which the loop works on, and the best one, which you return.
why: An evaluator can ask for something the generator cannot produce. Without a cap that burns money until someone notices.

## code | replan | Execute a plan, and plan again when a step fails
see: reasoning-patterns

Write `run(goal, plan, execute, maxPlans)`.

- `plan(goal, done, failure)` returns the steps still to do. `failure` is `null` the first time.
- Execute the steps in order. `execute(step)` returns `{ ok, note }`.
- At the first failed step, stop executing that plan and ask for a new one, passing the steps already done and the failed step's `note`.
- Stop after `maxPlans` plans. Return `{ done, finished }`.

```ts setup
type Plan = (goal: string, done: string[], failure: string | null) => string[];
type Execute = (step: string) => { ok: boolean; note: string };
const planner: Plan = (_goal, done, failure) =>
  failure?.includes('replica is down') ? ['query primary', 'write summary']
  : ['read alert', 'query replica', 'write summary'].filter((s) => !done.includes(s));
const world: Execute = (step) => step === 'query replica' ? { ok: false, note: 'replica is down' } : { ok: true, note: 'ok' };
```

```ts starter
function run(goal: string, plan: Plan, execute: Execute, maxPlans: number) {
  const done: string[] = [];
  for (const step of plan(goal, done, null)) {
    execute(step);
    done.push(step);
  }
  return { done, finished: true };
}
```

```ts tests
test('a failed step leads to a new plan, and nothing is done twice', () => {
  const ran: string[] = [];
  const r = run('explain the alert', planner, (s) => { ran.push(s); return world(s); }, 3);
  assert.deepEqual(r, { done: ['read alert', 'query primary', 'write summary'], finished: true });
  assert.deepEqual(ran, ['read alert', 'query replica', 'query primary', 'write summary'], 'do not run the old plan past its failure');
});
test('a plan that keeps failing is abandoned', () => {
  let plans = 0;
  const same: Plan = () => { if (++plans > 10) throw new Error('planning forever'); return ['query replica']; };
  const r = run('x', same, world, 3);
  assert.equal(plans, 3);
  assert.deepEqual(r, { done: [], finished: false });
});
test('the planner is told what is already done and why the step failed', () => {
  const asked: [string[], string | null][] = [];
  run('explain the alert', (g, done, failure) => { asked.push([[...done], failure]); return planner(g, done, failure); }, world, 3);
  assert.deepEqual(asked, [[[], null], [['read alert'], 'replica is down']]);
});
```

```ts solution
function run(goal: string, plan: Plan, execute: Execute, maxPlans: number) {
  const done: string[] = [];
  let failure: string | null = null;
  for (let attempt = 0; attempt < maxPlans; attempt++) {
    const steps = plan(goal, done, failure);
    failure = null;
    for (const step of steps) {
      const result = execute(step);
      if (!result.ok) { failure = result.note; break; }
      done.push(step);
    }
    if (failure === null) return { done, finished: true };
  }
  return { done, finished: false };
}
```

```ts wrong | Skips the failed step and carries on with the old plan
function run(goal: string, plan: Plan, execute: Execute, maxPlans: number) {
  const done: string[] = [];
  let finished = true;
  for (const step of plan(goal, done, null).slice(0, maxPlans * 10)) {
    if (execute(step).ok) done.push(step);
    else finished = false;
  }
  return { done, finished };
}
```

```ts wrong | Plans again without saying what has already been done
function run(goal: string, plan: Plan, execute: Execute, maxPlans: number) {
  const done: string[] = [];
  let failure: string | null = null;
  for (let attempt = 0; attempt < maxPlans; attempt++) {
    const steps = plan(goal, [], failure);
    failure = null;
    for (const step of steps) {
      const result = execute(step);
      if (!result.ok) { failure = result.note; break; }
      done.push(step);
    }
    if (failure === null) return { done, finished: true };
  }
  return { done, finished: false };
}
```

hint: An outer loop over plans, an inner loop over steps, and `break` at the first failure.
why: Later steps were chosen on the assumption that earlier ones worked. Replanning uses what was just learned.

## code | judge | Judge an incident summary
see: long-documents

A summary can read well and still lose the facts. Write `judge(source, summary)` and return:

- `coverage`: the share of the distinct identifiers in `source` that also appear in `summary`. An identifier is `KES-INC-` and digits, or `HTTP ` and three digits.
- `compression`: `summary.length / source.length`.
- `invented`: the distinct numbers (runs of digits) in `summary` that are not numbers in `source`.

`source` always has at least one identifier.

```ts setup
const SOURCE = 'KES-INC-001 relay-service dropped webhooks for 42 minutes. KES-INC-003 billing-db replica deadlocked. KES-INC-005 gateway returned HTTP 504 to 1200 requests. KES-INC-005 was mitigated at 14:20.';
```

```ts starter
function judge(source: string, summary: string): { coverage: number; compression: number; invented: string[] } {
  return { coverage: summary.includes('KES') ? 1 : 0, compression: summary.length / source.length, invented: [] };
}
```

```ts tests
test('coverage counts each distinct identifier once', () => {
  assert.close(judge(SOURCE, 'KES-INC-005: HTTP 504 at the gateway, KES-INC-005 again.').coverage, 0.5, 1e-9);
  assert.equal(judge(SOURCE, 'KES-INC-001 KES-INC-003 KES-INC-005 HTTP 504').coverage, 1);
});
test('compression is the length ratio', () => {
  assert.close(judge('KES-INC-001 ' + 'x'.repeat(88), 'y'.repeat(20)).compression, 0.2, 1e-9);
});
test('a number that is not in the source is reported once', () => {
  assert.deepEqual(judge(SOURCE, 'Down 45 minutes, 45 in all; 1200 requests failed.').invented, ['45']);
});
test('part of a longer number does not count as support', () => {
  assert.deepEqual(judge(SOURCE, '120 requests failed.').invented, ['120']);
});
```

```ts solution
function judge(source: string, summary: string): { coverage: number; compression: number; invented: string[] } {
  const ids = [...new Set(source.match(/KES-INC-\d+|HTTP \d{3}/g) ?? [])];
  const numbers = new Set<string>(source.match(/\d+/g) ?? []);
  return {
    coverage: ids.filter((id) => summary.includes(id)).length / ids.length,
    compression: summary.length / source.length,
    invented: [...new Set<string>(summary.match(/\d+/g) ?? [])].filter((n) => !numbers.has(n)),
  };
}
```

```ts wrong | Looks for each number anywhere in the source text
function judge(source: string, summary: string): { coverage: number; compression: number; invented: string[] } {
  const ids = [...new Set(source.match(/KES-INC-\d+|HTTP \d{3}/g) ?? [])];
  return {
    coverage: ids.filter((id) => summary.includes(id)).length / ids.length,
    compression: summary.length / source.length,
    invented: [...new Set<string>(summary.match(/\d+/g) ?? [])].filter((n) => !source.includes(n)),
  };
}
```

hint: Collect the numbers of the source into a `Set` and compare whole numbers.
why: A wrong number in an executive brief gets repeated in meetings. These three checks are cheap enough to run on every summary, though none proves a sentence is true.
