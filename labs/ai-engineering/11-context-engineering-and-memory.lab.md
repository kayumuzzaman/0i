---
title: Choose what the model sees, and forget when asked
minutes: 45
goal: Filter before you budget, fix a memory store that hides instead of forgetting, tune a context budget and read its numbers.
---
Your assistant serves several companies from one deployment. It remembers things about their staff, retrieves their documents and squeezes both into a small window. A mistake here is not a bad answer. It is one customer's fact in another customer's reply.

Token counts are EXAMPLE values, and no model is called.

## code | filter | Filter first, then budget
see: retrieval

Write `select(docs, user, today, budget)`.

1. Only documents of the user's tenant, readable by the user's role, and at most 90 days old are candidates.
2. Take candidates in descending `score`. A document is picked when the tokens picked so far plus its own are at most `budget`. A document that does not fit is skipped, and smaller ones after it can still be picked.
3. Return `{ picked, dropped }`, both lists of ids. `dropped` holds the candidates that did not fit. It goes into your logs, so a document the user may not see must **not** appear in it.

```ts setup
interface Doc { id: string; tenant: string; readers: string[]; date: string; tokens: number; score: number }
interface User { tenant: string; role: string }
const SAM: User = { tenant: 'kestrel', role: 'support' };
const DOCS: Doc[] = [
  { id: 'other-co-runbook', tenant: 'acme', readers: ['support'], date: '2026-12-20', tokens: 50, score: 0.97 },
  { id: 'salary-review', tenant: 'kestrel', readers: ['hr'], date: '2026-12-18', tokens: 40, score: 0.95 },
  { id: 'export-runbook', tenant: 'kestrel', readers: ['support', 'dev'], date: '2026-12-01', tokens: 60, score: 0.90 },
  { id: 'old-runbook', tenant: 'kestrel', readers: ['support'], date: '2026-03-02', tokens: 30, score: 0.85 },
  { id: 'incident-log', tenant: 'kestrel', readers: ['support'], date: '2026-11-30', tokens: 80, score: 0.70 },
  { id: 'faq', tenant: 'kestrel', readers: ['support'], date: '2026-10-15', tokens: 30, score: 0.40 },
];
```

```ts starter
function select(docs: Doc[], user: User, today: string, budget: number): { picked: string[]; dropped: string[] } {
  const ranked = [...docs].sort((a, b) => b.score - a.score);
  const picked: Doc[] = [];
  let used = 0;
  for (const d of ranked) if (used + d.tokens <= budget) { picked.push(d); used += d.tokens; }
  // Tidy up what the user should not see.
  return {
    picked: picked.filter((d) => d.tenant === user.tenant).map((d) => d.id),
    dropped: ranked.filter((d) => !picked.includes(d)).map((d) => d.id),
  };
}
```

```ts tests
test('only Sam\'s company, Sam\'s role and fresh documents are picked', () => {
  assert.deepEqual(select(DOCS, SAM, '2026-12-23', 1000).picked, ['export-runbook', 'incident-log', 'faq']);
});
test('documents Sam cannot see do not use up the budget', () => {
  assert.deepEqual(select(DOCS, SAM, '2026-12-23', 100).picked, ['export-runbook', 'faq'], '60 + 30 tokens fit in 100');
});
test('dropped names only candidates that did not fit', () => {
  assert.deepEqual(select(DOCS, SAM, '2026-12-23', 100).dropped, ['incident-log'], 'anything else here leaks another tenant or a restricted title into your logs');
});
test('90 days old is still fresh, 91 is not', () => {
  const one = (date: string) => select([{ ...DOCS[2]!, date }], SAM, '2026-12-23', 100).picked.length;
  assert.equal(one('2026-09-24'), 1, '90 days before 23 December');
  assert.equal(one('2026-09-23'), 0, '91 days before');
});
test('a document that fills the budget exactly still fits', () => {
  assert.deepEqual(select(DOCS, SAM, '2026-12-23', 90).picked, ['export-runbook', 'faq'], '60 + 30 is at most 90');
});
```

```ts solution
function select(docs: Doc[], user: User, today: string, budget: number): { picked: string[]; dropped: string[] } {
  const days = (date: string) => Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  const candidates = docs
    .filter((d) => d.tenant === user.tenant && d.readers.includes(user.role) && days(d.date) <= 90)
    .sort((a, b) => b.score - a.score);
  const picked: string[] = [];
  const dropped: string[] = [];
  let used = 0;
  for (const d of candidates) {
    if (used + d.tokens <= budget) { picked.push(d.id); used += d.tokens; } else dropped.push(d.id);
  }
  return { picked, dropped };
}
```

```ts wrong | Budgets first and filters what is left, so hidden documents take the space
function select(docs: Doc[], user: User, today: string, budget: number): { picked: string[]; dropped: string[] } {
  const ok = (d: Doc) => d.tenant === user.tenant && d.readers.includes(user.role) && (Date.parse(today) - Date.parse(d.date)) / 86_400_000 <= 90;
  const picked: Doc[] = [];
  const dropped: Doc[] = [];
  let used = 0;
  for (const d of [...docs].sort((a, b) => b.score - a.score)) {
    if (used + d.tokens <= budget) { picked.push(d); used += d.tokens; } else dropped.push(d);
  }
  return { picked: picked.filter(ok).map((d) => d.id), dropped: dropped.filter(ok).map((d) => d.id) };
}
```

```ts wrong | Wants one token to spare
function select(docs: Doc[], user: User, today: string, budget: number): { picked: string[]; dropped: string[] } {
  const days = (date: string) => Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  const candidates = docs
    .filter((d) => d.tenant === user.tenant && d.readers.includes(user.role) && days(d.date) <= 90)
    .sort((a, b) => b.score - a.score);
  const picked: string[] = [];
  const dropped: string[] = [];
  let used = 0;
  for (const d of candidates) {
    if (used + d.tokens < budget) { picked.push(d.id); used += d.tokens; } else dropped.push(d.id);
  }
  return { picked, dropped };
}
```

hint: Filter the list before you sort it. Nothing that fails the filter should be seen again.
why: A filter after retrieval is too late: the document has already taken space, and may already be in a cache, a log or a trace.

## code | memory | Fix a store that only hides
see: isolation

The store below serves an invoices assistant and a recruiting assistant. It has two bugs: "forget" does not forget, and each task can read the other's facts. Fix it. `disk` is the only thing that survives a restart. A fact belongs to a `(scope, userId)` pair, `forget` returns `true` only when it removed something in that scope, and ids are never reused.

```ts setup
interface Fact { id: string; scope: string; userId: string; text: string }
interface Disk { facts: Fact[]; next: number }
const emptyDisk = (): Disk => ({ facts: [], next: 1 });
```

```ts starter
class MemoryStore {
  private hidden = new Set<string>();
  constructor(private disk: Disk) {}

  remember(scope: string, userId: string, text: string): string {
    const id = `mem-${this.disk.facts.length + 1}`;
    this.disk.facts.push({ id, scope, userId, text });
    return id;
  }

  list(scope: string, userId: string): string[] {
    return this.disk.facts.filter((f) => f.userId === userId && !this.hidden.has(f.id)).map((f) => f.text);
  }

  forget(scope: string, userId: string, id: string): boolean {
    this.hidden.add(id);
    return true;
  }
}
```

```ts tests
const filled = () => {
  const disk = emptyDisk();
  const store = new MemoryStore(disk);
  const invoice = store.remember('invoices', 'sam', 'Pays on the 1st.');
  const job = store.remember('recruiting', 'sam', 'Interviewing elsewhere.');
  return { disk, store, invoice, job };
};
test('each task reads only its own facts', () => {
  assert.deepEqual(filled().store.list('invoices', 'sam'), ['Pays on the 1st.'], 'the invoice assistant must not see recruiting');
});
test('one user never reads another', () => { assert.deepEqual(filled().store.list('invoices', 'kim'), []); });
test('a forgotten fact is gone after a restart', () => {
  const { disk, store, job } = filled();
  assert.equal(store.forget('recruiting', 'sam', job), true);
  assert.deepEqual(new MemoryStore(disk).list('recruiting', 'sam'), [], 'a new process over the same disk');
  assert.ok(!JSON.stringify(disk).includes('Interviewing'), 'the text is still stored: that is a hide, not a forget');
});
test('the wrong scope, the wrong user or a second try removes nothing', () => {
  const { store, job } = filled();
  assert.equal(store.forget('invoices', 'sam', job), false, 'wrong scope');
  assert.equal(store.forget('recruiting', 'kim', job), false, 'wrong user');
  assert.deepEqual(store.list('recruiting', 'sam'), ['Interviewing elsewhere.']);
  store.forget('recruiting', 'sam', job);
  assert.equal(store.forget('recruiting', 'sam', job), false, 'already gone');
});
test('a new fact never takes over an old id', () => {
  const { disk, store, invoice, job } = filled();
  store.forget('invoices', 'sam', invoice);
  assert.notEqual(new MemoryStore(disk).remember('invoices', 'sam', 'New'), job);
});
```

```ts solution
class MemoryStore {
  constructor(private disk: Disk) {}

  remember(scope: string, userId: string, text: string): string {
    const id = `mem-${this.disk.next++}`;
    this.disk.facts.push({ id, scope, userId, text });
    return id;
  }

  list(scope: string, userId: string): string[] {
    return this.disk.facts.filter((f) => f.scope === scope && f.userId === userId).map((f) => f.text);
  }

  forget(scope: string, userId: string, id: string): boolean {
    const at = this.disk.facts.findIndex((f) => f.id === id && f.scope === scope && f.userId === userId);
    if (at === -1) return false;
    this.disk.facts.splice(at, 1);
    return true;
  }
}
```

```ts wrong | Deletes for real, by id alone
class MemoryStore {
  constructor(private disk: Disk) {}
  remember(scope: string, userId: string, text: string): string {
    const id = `mem-${this.disk.next++}`;
    this.disk.facts.push({ id, scope, userId, text });
    return id;
  }
  list(scope: string, userId: string): string[] {
    return this.disk.facts.filter((f) => f.scope === scope && f.userId === userId).map((f) => f.text);
  }
  forget(scope: string, userId: string, id: string): boolean {
    const at = this.disk.facts.findIndex((f) => f.id === id);
    if (at === -1) return false;
    this.disk.facts.splice(at, 1);
    return true;
  }
}
```

hint: `disk.next` is there for the ids. Use it and count it up.
hint: Find the fact by id, scope and user together, then take it out of the array with `splice`.
why: "Forget that" is a promise to a person. The only honest test is a fresh process over the same storage.

## text | budget | Tune one budget for three kinds of question
see: window

The window holds 200 tokens, and a reply needs 60 of them. Every request offers the same five sources. The packer starts at the system section's 31 tokens, tries sources from the highest priority down, and keeps one when the total is at most `budget - reserve`.

Change the settings so that each question gets the source it needs, and the reply still fits.

```ts setup
const TOKENS: Record<string, number> = { question: 8, profile: 6, history: 70, tool: 40, doc: 50 };
const NEEDS: [string, string[]][] = [
  ['"Where is my export?"', ['question', 'tool']],
  ['"What does the policy say?"', ['question', 'doc']],
  ['"Use my usual format."', ['question', 'profile']],
];
```

```json starter
{
  "budget": 200,
  "reserve": 20,
  "priority": { "history": 5, "question": 4, "doc": 3, "tool": 2, "profile": 1 }
}
```

```ts tests
function pack() {
  let cfg: any;
  try { cfg = JSON.parse(answer); } catch (e) { throw new Error(`this is not valid JSON: ${(e as Error).message}`); }
  assert.deepEqual(Object.keys(TOKENS).filter((id) => typeof cfg.priority?.[id] !== 'number'), [], 'sources without a priority');
  let used = 31;
  const kept = Object.keys(TOKENS).sort((a, b) => cfg.priority[b] - cfg.priority[a]).filter((id) => {
    const fits = used + TOKENS[id]! <= cfg.budget - cfg.reserve;
    if (fits) used += TOKENS[id]!;
    return fits;
  });
  return { cfg, kept, used };
}
test('the budget stays inside the window and leaves room for the reply', () => {
  const { cfg, used } = pack();
  assert.ok(cfg.budget <= 200, 'the window is 200 tokens');
  assert.ok(cfg.reserve >= 60, `a reserve of ${cfg.reserve} cannot hold a 60-token reply`);
  assert.ok(used + 60 <= 200, `${used} tokens of input leave no room for the reply`);
});
test('every kind of question gets what it needs', () => {
  const { kept } = pack();
  assert.deepEqual(NEEDS.filter(([, ids]) => ids.some((id) => !kept.includes(id))).map(([q, ids]) => `${q} is missing ${ids.filter((id) => !kept.includes(id)).join(', ')}`), [], 'dropped sources');
});
```

```json solution
{
  "budget": 200,
  "reserve": 60,
  "priority": { "question": 5, "tool": 4, "doc": 3, "profile": 2, "history": 1 }
}
```

```json wrong | Shrinks the reserve until everything fits
{
  "budget": 200,
  "reserve": 0,
  "priority": { "history": 5, "question": 4, "doc": 3, "tool": 2, "profile": 1 }
}
```

```json wrong | Keeps the history ahead of what the question needs
{
  "budget": 200,
  "reserve": 60,
  "priority": { "question": 5, "history": 4, "profile": 3, "tool": 2, "doc": 1 }
}
```

hint: Add the four small sources to the system section: is there room for them within 140?
why: The history does not fit beside the rest, so something has to give. In a real system you would compact it, not let it push out the document the user asked about.

## number | metrics | Read the packer's numbers
see: evaluation

In FIG 11.1 the budget is 80 and the reserve 12. The system section is 31 tokens. Kept: question 8, profile 6, tool result 17. Dropped: earlier turns 11 and document 12.

field: Tokens used || 62 || 0 || tokens
field: Fill rate, as a share of the budget of 80 || 77.5 || 0.5 || %
field: Drop rate, as a share of the five sources || 40 || 0 || %
field: Smallest budget that keeps all five with the same reserve || 97 || 0 || tokens

why: Fill rate and drop rate cost nothing to record, because the packer already knows them. What it cannot tell you is which source the answer depended on.
