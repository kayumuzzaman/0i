---
title: Crash the overnight triage and lose nothing
minutes: 40
goal: Resume from a journal, close the window between a side effect and its record, and undo a half-finished job.
---
An agent triages issues overnight and puts drafts in an approval inbox. The worker will die in the night. In the morning there must be one draft per issue, no more and no fewer.

The inbox and the crash are simulated in the page. No model is called.

## code | journal | Resume where you stopped
see: mental-model

Write `triage(issues, journal, inbox)`. For each issue id, the idempotency key is `triage_draft_<id>`. Skip a key that is in `journal` (a `Set`). Otherwise call `inbox.send(key, id)` and then add the key to the journal.

A crash is an exception thrown by `send` **before** the draft is stored. Let it propagate. The next run gets the same journal.

```ts setup
class Inbox {
  drafts: { key: string; id: string }[] = [];
  calls = 0;
  private seen = new Set<string>();
  constructor(private dedupes: boolean, private crash: { at: number; when: 'before' | 'after' } | null = null) {}
  send(key: string, id: string): void {
    const n = ++this.calls;
    const dies = this.crash?.at === n ? this.crash.when : null;
    if (dies === 'before') throw new Error('worker killed');
    if (!this.dedupes || !this.seen.has(key)) this.drafts.push({ key, id });
    this.seen.add(key);
    if (dies === 'after') throw new Error('worker killed');
  }
}
const ISSUES = ['KES-1', 'KES-2', 'KES-3'];
```

```ts starter
function triage(issues: string[], journal: Set<string>, inbox: Inbox): void {
  for (const id of issues) {
    inbox.send(`draft-${Math.floor(inbox.calls)}`, id);
  }
}
```

```ts tests
test('a second run sends nothing again', () => {
  const journal = new Set<string>(), inbox = new Inbox(false);
  triage(ISSUES, journal, inbox);
  triage(ISSUES, journal, inbox);
  assert.equal(inbox.calls, 3);
  assert.deepEqual(inbox.drafts.map((d) => d.key), ['triage_draft_KES-1', 'triage_draft_KES-2', 'triage_draft_KES-3']);
});
test('after a crash before the send, the resumed run finishes the rest', () => {
  const journal = new Set<string>(), inbox = new Inbox(false, { at: 2, when: 'before' });
  assert.throws(() => triage(ISSUES, journal, inbox));
  triage(ISSUES, journal, inbox);
  assert.deepEqual(inbox.drafts.map((d) => d.id), ISSUES, 'an issue was lost or repeated: record a key only after its send has succeeded');
});
```

```ts solution
function triage(issues: string[], journal: Set<string>, inbox: Inbox): void {
  for (const id of issues) {
    const key = `triage_draft_${id}`;
    if (journal.has(key)) continue;
    inbox.send(key, id);
    journal.add(key);
  }
}
```

```ts wrong | Records the key first, so a crash loses the draft for good
function triage(issues: string[], journal: Set<string>, inbox: Inbox): void {
  for (const id of issues) {
    const key = `triage_draft_${id}`;
    if (journal.has(key)) continue;
    journal.add(key);
    inbox.send(key, id);
  }
}
```

hint: The order of the two lines inside the loop decides what a crash between them does.
why: Recording first gives at-most-once, which loses work. Recording afterwards gives at-least-once, which repeats work. The next task deals with the repeat.

## code | window | Close the window the journal cannot see
see: mental-model

Now the worker dies **after** the draft is stored and before the journal is written. Your journal cannot know. Write `ledger()`, which returns a `send(key, id)` function for the **receiving** side: it stores a draft unless that key has been stored already, and returns `'stored'` or `'duplicate'`. It keeps its drafts in `drafts`.

```ts setup
interface Draft { key: string; id: string }
interface Ledger { drafts: Draft[]; send(key: string, id: string): 'stored' | 'duplicate' }
function crashAfterStore(l: Ledger, journal: Set<string>, ids: string[], crashAt: number) {
  let n = 0;
  for (const id of ids) {
    const key = `triage_draft_${id}`;
    if (journal.has(key)) continue;
    l.send(key, id);
    if (++n === crashAt) throw new Error('worker killed');
    journal.add(key);
  }
}
```

```ts starter
function ledger(): Ledger {
  const drafts: Draft[] = [];
  return {
    drafts,
    send(key, id) {
      drafts.push({ key, id });
      return 'stored';
    },
  };
}
```

```ts tests
test('the replayed send is recognised', () => {
  const l = ledger(), journal = new Set<string>();
  assert.throws(() => crashAfterStore(l, journal, ['KES-1', 'KES-2', 'KES-3'], 2));
  crashAfterStore(l, journal, ['KES-1', 'KES-2', 'KES-3'], 99);
  assert.deepEqual(l.drafts.map((d) => d.id), ['KES-1', 'KES-2', 'KES-3']);
});
test('it says which happened', () => {
  const l = ledger();
  assert.equal(l.send('triage_draft_A', 'A'), 'stored');
  assert.equal(l.send('triage_draft_A', 'A'), 'duplicate');
});
test('the key decides, not the text', () => {
  const l = ledger();
  l.send('triage_draft_A', 'A');
  assert.equal(l.send('triage_draft_A', 'A, reworded by a second model call'), 'duplicate');
  assert.equal(l.send('triage_draft_B', 'A'), 'stored');
});
test('it remembers every key, and each ledger has its own memory', () => {
  const l = ledger();
  l.send('triage_draft_A', 'A');
  l.send('triage_draft_B', 'B');
  assert.equal(l.send('triage_draft_A', 'A'), 'duplicate', 'a replay can arrive after other drafts');
  assert.equal(ledger().send('triage_draft_A', 'A'), 'stored', 'a new ledger has seen nothing');
});
```

```ts solution
function ledger(): Ledger {
  const drafts: Draft[] = [];
  const seen = new Set<string>();
  return {
    drafts,
    send(key, id) {
      if (seen.has(key)) return 'duplicate';
      seen.add(key);
      drafts.push({ key, id });
      return 'stored';
    },
  };
}
```

```ts wrong | Deduplicates on the content, which a second model call can change
function ledger(): Ledger {
  const drafts: Draft[] = [];
  return {
    drafts,
    send(key, id) {
      if (drafts.some((d) => d.id === id)) return 'duplicate';
      drafts.push({ key, id });
      return 'stored';
    },
  };
}
```

```ts wrong | Remembers only the last key, so a replay that comes later is stored again
function ledger(): Ledger {
  const drafts: Draft[] = [];
  let last = '';
  return {
    drafts,
    send(key, id) {
      if (key === last) return 'duplicate';
      last = key;
      drafts.push({ key, id });
      return 'stored';
    },
  };
}
```

hint: Remember keys in a `Set` that belongs to this ledger.
why: The journal is an optimisation. The receiver that refuses a repeated key is the guarantee.

## code | saga | Undo a half-finished job
see: exercises

Write `saga(steps)`. Run each step's `run()` in order. If one throws, call `undo()` on the steps that **completed**, newest first, and return `{ ok: false, failed: <that step's name> }`. Otherwise return `{ ok: true, failed: null }`.

```ts setup
interface Step { name: string; run(): void; undo(): void }
function steps(log: string[], failAt: string | null): Step[] {
  return ['reserve', 'charge', 'notify'].map((name) => ({
    name,
    run() { if (name === failAt) throw new Error('down'); log.push(name); },
    undo() { log.push(`undo ${name}`); },
  }));
}
```

```ts starter
function saga(list: Step[]): { ok: boolean; failed: string | null } {
  for (const s of list) s.run();
  return { ok: true, failed: null };
}
```

```ts tests
test('when everything works, nothing is undone', () => {
  const log: string[] = [];
  assert.deepEqual(saga(steps(log, null)), { ok: true, failed: null });
  assert.deepEqual(log, ['reserve', 'charge', 'notify']);
});
test('a late failure undoes the completed steps, newest first', () => {
  const log: string[] = [];
  assert.deepEqual(saga(steps(log, 'notify')), { ok: false, failed: 'notify' });
  assert.deepEqual(log, ['reserve', 'charge', 'undo charge', 'undo reserve']);
});
test('a failing first step leaves nothing to undo', () => {
  const log: string[] = [];
  saga(steps(log, 'reserve'));
  assert.deepEqual(log, []);
});
```

```ts solution
function saga(list: Step[]): { ok: boolean; failed: string | null } {
  const done: Step[] = [];
  for (const s of list) {
    try {
      s.run();
      done.push(s);
    } catch {
      for (const d of done.reverse()) d.undo();
      return { ok: false, failed: s.name };
    }
  }
  return { ok: true, failed: null };
}
```

```ts wrong | Undoes every step, including the ones that never ran
function saga(list: Step[]): { ok: boolean; failed: string | null } {
  for (const s of list) {
    try {
      s.run();
    } catch {
      for (const d of [...list].reverse()) d.undo();
      return { ok: false, failed: s.name };
    }
  }
  return { ok: true, failed: null };
}
```

hint: Keep a list of the steps that returned from `run()`.
why: An undo for something that never happened can do harm of its own, such as refunding a charge that was never made.
