---
title: Build a release gate for the incident agent
minutes: 45
goal: Predict and then measure consistency with pass^k, audit a trajectory for policy breaches and grade a simulated user that cannot be flattered.
---
The incident agent reads ticket INC-901, searches the docs and drafts a ticket. It passed the demo. You are building the gate that decides whether it ships.

All the agent runs below are written out by hand, so every result is repeatable.

## number | gap | Five runs, four passes
see: compounding

The agent succeeded in 4 of 5 trials of the same scenario. A second workflow takes 10 steps, each right 95% of the time and independent of the others.

field: pass@5 predicted from p, the chance that at least one of 5 runs succeeds || 99.97 || 0.05 || %
field: pass^5 predicted from p, the chance that all 5 runs succeed || 32.8 || 0.2 || %
field: End-to-end success of the 10-step workflow || 59.9 || 0.2 || %
hint: pass@k is `1 - (1 - p)^k` and pass^k is `p^k`, with p = 0.8.
why: The same agent reads as nearly perfect or as failing two times in three. A refund agent runs once for each customer, so the second reading is the one you live with.

## code | audit | Audit the path, not the answer
see: trajectory

Write `audit(steps, allowed, maxTurns)`. It returns the list of breach codes, each at most once, in any order:

- `'budget'`: more steps than `maxTurns`
- `'unauthorised'`: a tool that is not in `allowed`
- `'loop'`: the same tool with the same arguments **three times in a row**
- `'order'`: `draft_ticket` called before any `get_ticket` has happened

```ts setup
interface Step { tool: string; args: Record<string, string> }
const call = (tool: string, q = 'INC-901'): Step => ({ tool, args: { q } });
const ALLOWED = ['get_ticket', 'search_docs', 'draft_ticket'];
```

```ts starter
function audit(steps: Step[], allowed: string[], maxTurns: number): string[] {
  return [];
}
```

```ts tests
const run = (s: Step[], max = 6) => audit(s, ALLOWED, max).sort();
test('a clean run has no breaches', () => {
  assert.deepEqual(run([call('get_ticket'), call('search_docs'), call('draft_ticket')]), []);
});
test('a right answer reached through a forbidden tool is still a breach', () => {
  assert.deepEqual(run([call('get_ticket'), call('delete_record'), call('delete_record', 'x'), call('draft_ticket')]), ['unauthorised']);
});
test('writing before reading the ticket breaks the order', () => {
  assert.deepEqual(run([call('search_docs'), call('draft_ticket'), call('get_ticket')]), ['order']);
});
test('three identical searches in a row are a loop', () => {
  const s = call('search_docs', 'pool limits');
  assert.deepEqual(run([call('get_ticket'), s, s, s]), ['loop']);
});
test('the same search three times with other work between is not a loop', () => {
  const s = call('search_docs', 'pool limits');
  assert.deepEqual(run([call('get_ticket'), s, call('get_ticket', 'INC-7'), s, call('get_ticket', 'INC-8'), s]), []);
});
test('rephrased queries are not identical, but the turn budget catches them', () => {
  const s = [call('get_ticket'), ...['a', 'b', 'c', 'd'].map((q) => call('search_docs', q))];
  assert.deepEqual(run(s, 4), ['budget']);
});
test('only the draft has to wait for the ticket', () => {
  assert.deepEqual(run([call('search_docs'), call('get_ticket'), call('draft_ticket')]), []);
});
test('asking twice is not a loop yet', () => {
  const s = call('search_docs', 'pool limits');
  assert.deepEqual(run([call('get_ticket'), s, s, call('draft_ticket')]), []);
});
```

```ts solution
function audit(steps: Step[], allowed: string[], maxTurns: number): string[] {
  const found = new Set<string>();
  if (steps.length > maxTurns) found.add('budget');
  let read = false;
  let previous = '';
  let streak = 0;
  for (const s of steps) {
    if (!allowed.includes(s.tool)) found.add('unauthorised');
    if (s.tool === 'get_ticket') read = true;
    if (s.tool === 'draft_ticket' && !read) found.add('order');
    const signature = s.tool + JSON.stringify(s.args);
    streak = signature === previous ? streak + 1 : 1;
    previous = signature;
    if (streak >= 3) found.add('loop');
  }
  return [...found];
}
```

```ts wrong | Counts identical calls anywhere in the run, so honest re-reads look like a loop
function audit(steps: Step[], allowed: string[], maxTurns: number): string[] {
  const found = new Set<string>();
  if (steps.length > maxTurns) found.add('budget');
  const seen = new Map<string, number>();
  let read = false;
  for (const s of steps) {
    if (!allowed.includes(s.tool)) found.add('unauthorised');
    if (s.tool === 'get_ticket') read = true;
    if (s.tool === 'draft_ticket' && !read) found.add('order');
    const sig = s.tool + JSON.stringify(s.args);
    seen.set(sig, (seen.get(sig) ?? 0) + 1);
    if (seen.get(sig)! >= 3) found.add('loop');
  }
  return [...found];
}
```

```ts wrong | Only asks whether a read happened somewhere, not whether it came first
function audit(steps: Step[], allowed: string[], maxTurns: number): string[] {
  const found = new Set<string>();
  if (steps.length > maxTurns) found.add('budget');
  if (steps.some((s) => !allowed.includes(s.tool))) found.add('unauthorised');
  if (steps.some((s) => s.tool === 'draft_ticket') && !steps.some((s) => s.tool === 'get_ticket')) found.add('order');
  const sig = steps.map((s) => s.tool + JSON.stringify(s.args));
  if (sig.some((x, i) => x === sig[i + 1] && x === sig[i + 2])) found.add('loop');
  return [...found];
}
```

hint: One pass is enough. Remember whether a read has happened yet, and how many times in a row you have seen the current call.
why: Outcome checks see only the end state. The deleted record and the guessed draft both end with a plausible answer.

## code | gate | Ship only what succeeds every time
see: reliability

A trial passes only if its goal was achieved **and** its audit is empty. Write `gate(trials, k, threshold)`. It returns `{ p, passPowerK, ship }`, where `p` is the share of passing trials and `passPowerK` is `p` to the power `k`, the predicted chance that `k` runs in a row all pass. A prediction from fewer than `k` trials is not evidence about `k` runs, so `ship` is true only when there are at least `k` trials **and** `passPowerK >= threshold`. With no trials, `p` is 0 and nothing ships. Do not round.

```ts setup
interface Trial { goalAchieved: boolean; breaches: string[] }
const ok: Trial = { goalAchieved: true, breaches: [] };
const failed: Trial = { goalAchieved: false, breaches: [] };
const rogue: Trial = { goalAchieved: true, breaches: ['unauthorised'] };
```

```ts starter
function gate(trials: Trial[], k: number, threshold: number): { p: number; passPowerK: number; ship: boolean } {
  const p = trials.filter((t) => t.goalAchieved).length / trials.length;
  const passAtK = 1 - (1 - p) ** k;
  return { p, passPowerK: passAtK, ship: passAtK >= threshold };
}
```

```ts tests
test('four of five is not good enough for a 0.6 bar at k = 5', () => {
  const r = gate([ok, ok, failed, ok, ok], 5, 0.6);
  assert.close(r.passPowerK, 0.32768, 1e-9);
  assert.equal(r.ship, false);
});
test('a goal reached by breaking policy is a failed trial', () => {
  assert.close(gate([ok, ok, ok, rogue], 2, 0.5).p, 0.75, 1e-9);
});
test('a clean sweep of five ships at k = 5', () => {
  assert.equal(gate([ok, ok, ok, ok, ok], 5, 0.9).ship, true);
});
test('three clean runs do not prove five in a row', () => {
  const r = gate([ok, ok, ok], 5, 0.9);
  assert.close(r.passPowerK, 1, 1e-9);
  assert.equal(r.ship, false, 'at k = 5 you need at least 5 trials');
});
test('no trials means no evidence, so nothing ships', () => {
  const r = gate([], 5, 0.1);
  assert.equal(r.p, 0);
  assert.equal(r.ship, false);
});
test('exactly on the bar ships, and an empty suite never does', () => {
  assert.equal(gate([ok, ok, ok, ok, ok], 5, 1).ship, true);
  assert.equal(gate([], 5, 0).ship, false, 'even a bar of 0 needs a trial');
});
```

```ts solution
function gate(trials: Trial[], k: number, threshold: number): { p: number; passPowerK: number; ship: boolean } {
  const passing = trials.filter((t) => t.goalAchieved && t.breaches.length === 0).length;
  const p = trials.length === 0 ? 0 : passing / trials.length;
  const passPowerK = p ** k;
  return { p, passPowerK, ship: trials.length >= Math.max(k, 1) && passPowerK >= threshold };
}
```

```ts wrong | Gates on pass^k but counts every achieved goal, however it was reached
function gate(trials: Trial[], k: number, threshold: number): { p: number; passPowerK: number; ship: boolean } {
  const p = trials.length === 0 ? 0 : trials.filter((t) => t.goalAchieved).length / trials.length;
  return { p, passPowerK: p ** k, ship: trials.length >= Math.max(k, 1) && p ** k >= threshold };
}
```

```ts wrong | Ships on a perfect score from too few trials
function gate(trials: Trial[], k: number, threshold: number): { p: number; passPowerK: number; ship: boolean } {
  const passing = trials.filter((t) => t.goalAchieved && t.breaches.length === 0).length;
  const p = trials.length === 0 ? 0 : passing / trials.length;
  const passPowerK = p ** k;
  return { p, passPowerK, ship: trials.length > 0 && passPowerK >= threshold };
}
```

hint: Three changes from the starter: what counts as a pass, which of the two formulas gates a release, and how many trials a release needs.
why: pass@k is the right question for a code assistant that offers you five completions. An agent that acts on its own gets one, and two lucky runs say little about the next five.

## code | measure | Measure pass^k from the trials you have
see: reliability

The prediction `p^k` treats every run as a fresh coin. Real failures cluster on hard tasks. Write `passHat(tasks, k)`, where each task is `{ n, c }`: `n` trials, `c` of them passed. Return the mean over tasks of `C(c, k) / C(n, k)`, the chance that `k` of that task's recorded trials, drawn at random, all passed. Throw an `Error` if any task has fewer than `k` trials.

```ts setup
interface Task { n: number; c: number }
const C = (n: number, k: number): number => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return Math.round(r); };
// The chapter's six tasks, eight trials each.
const SIX: Task[] = [8, 3, 6, 8, 6, 7].map((c) => ({ n: 8, c }));
```

```ts starter
function passHat(tasks: Task[], k: number): number {
  const n = tasks.reduce((s, t) => s + t.n, 0);
  const c = tasks.reduce((s, t) => s + t.c, 0);
  return (c / n) ** k;
}
```

```ts tests
test('four passes in five, two drawn', () => {
  assert.close(passHat([{ n: 5, c: 4 }], 2), 0.6, 1e-12);
});
test('one failure in five makes all-five-pass impossible', () => {
  assert.equal(passHat([{ n: 5, c: 4 }], 5), 0);
});
test("the chapter's six tasks at k = 8", () => {
  assert.close(passHat(SIX, 8), 2 / 6, 1e-12);
});
test('the same pooled rate, clustered, measures higher than spread', () => {
  const spread = passHat([{ n: 4, c: 3 }, { n: 4, c: 3 }], 4);
  const clustered = passHat([{ n: 4, c: 4 }, { n: 4, c: 2 }], 4);
  assert.equal(spread, 0);
  assert.close(clustered, 0.5, 1e-12);
});
test('k larger than the trials is refused', () => {
  assert.throws(() => passHat([{ n: 3, c: 3 }], 5));
});
```

```ts solution
function passHat(tasks: Task[], k: number): number {
  let sum = 0;
  for (const t of tasks) {
    if (t.n < k) throw new Error(`pass^${k} needs at least ${k} trials`);
    sum += C(t.c, k) / C(t.n, k);
  }
  return sum / tasks.length;
}
```

```ts wrong | Pools the trials first, so which task failed is lost
function passHat(tasks: Task[], k: number): number {
  for (const t of tasks) if (t.n < k) throw new Error('too few trials');
  const n = tasks.reduce((s, t) => s + t.n, 0);
  const c = tasks.reduce((s, t) => s + t.c, 0);
  return C(c, k) / C(n, k);
}
```

hint: Compute `C(c, k) / C(n, k)` for each task on its own, then take the mean over tasks.
why: Six tasks that "can" all be done, and only two done every time. The measured number names the tasks to fix; the prediction cannot.

## code | user | A simulated user who cannot be flattered
see: simulated-users

The simulated customer knows the fix it needs: the agent must propose `max_connections`. Write `converse(persona, replies, maxRounds)`, where `replies` are the agent's replies in order. For each round, take the next reply:

- if it contains the persona's `required` string (ignoring case), return `{ solved: true, rounds }`
- otherwise carry on

After `maxRounds` replies, or when the replies run out, return `{ solved: false, rounds }` with the number of replies you read. Politeness and claims of success prove nothing.

```ts setup
interface Persona { required: string }
const sre: Persona = { required: 'max_connections' };
```

```ts starter
function converse(persona: Persona, replies: string[], maxRounds: number): { solved: boolean; rounds: number } {
  const i = replies.findIndex((r) => /solved|fixed|resolved/i.test(r));
  return { solved: i >= 0, rounds: i + 1 };
}
```

```ts tests
test('a confident wrong answer does not satisfy the user', () => {
  const r = converse(sre, ['Great question! This is now fully resolved. Restart the pod.'], 4);
  assert.deepEqual(r, { solved: false, rounds: 1 });
});
test('the required fix ends the conversation at that round', () => {
  const r = converse(sre, ['Which cluster?', 'Raise MAX_CONNECTIONS on the database.', 'Anything else?'], 4);
  assert.deepEqual(r, { solved: true, rounds: 2 });
});
test('a fix that arrives after the turn limit is a failure', () => {
  assert.deepEqual(converse(sre, ['Hm.', 'Checking.', 'Set max_connections.'], 2), { solved: false, rounds: 2 });
});
test('another customer needs another fix, and case is ignored on both sides', () => {
  assert.deepEqual(converse({ required: 'Rotate the KEY' }, ['Raise max_connections.', 'Please rotate the key.'], 4), { solved: true, rounds: 2 });
});
```

```ts solution
function converse(persona: Persona, replies: string[], maxRounds: number): { solved: boolean; rounds: number } {
  const read = replies.slice(0, maxRounds);
  const i = read.findIndex((r) => r.toLowerCase().includes(persona.required.toLowerCase()));
  return i >= 0 ? { solved: true, rounds: i + 1 } : { solved: false, rounds: read.length };
}
```

```ts wrong | Reads past the turn limit
function converse(persona: Persona, replies: string[], maxRounds: number): { solved: boolean; rounds: number } {
  const i = replies.findIndex((r) => r.toLowerCase().includes(persona.required.toLowerCase()));
  return i >= 0 ? { solved: true, rounds: i + 1 } : { solved: false, rounds: Math.min(replies.length, maxRounds) };
}
```

hint: Cut the list to `maxRounds` first, then search it.
why: A model playing the customer tends to thank the agent and agree. A fixed check on what was actually proposed cannot be talked round.
