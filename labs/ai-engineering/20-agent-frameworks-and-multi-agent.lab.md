---
title: Run a team of agents without it running away
minutes: 40
goal: Count what forwarding costs, share a blackboard instead, stop two agents arguing forever and take a vote that means something.
---
A supervisor, a researcher, a coder and a reviewer can do more than one agent with every tool. They can also pay to read each other's chatter many times over.

Token counts are EXAMPLE values and every agent is a function in the page. No model is called.

## number | cost | What forwarding costs
see: mental-model
Four agents work in turn, for three rounds: twelve turns in all. Each turn writes 500 tokens. The only other text is a 1,000 token task that every turn reads.

In design A, each turn reads the task and **everything written before it**. In design B, each turn reads the task and a blackboard that holds only the **latest entry of each of the four agents** (an agent's new entry replaces its old one).

field: Input tokens over all twelve turns, design A || 45000 || 0 || tokens
field: Input tokens over all twelve turns, design B || 31000 || 0 || tokens
hint: In A, turn n reads 1000 + 500 × (n − 1). In B, the blackboard grows for the first four turns and then stays at four entries.
why: With forwarding, the total grows with the square of the number of turns. A blackboard of fixed keys caps what each turn reads.

## code | board | Give each specialist only what it needs
see: mental-model

Write `view(entries, reads)`. `entries` are `{ key, author, value }` in the order they were published. Return one line `key: value` for each key in `reads` that has been published, using the **latest** value of that key, in the order of `reads`.

```ts setup
interface Entry { key: string; author: string; value: string }
const ENTRIES: Entry[] = [
  { key: 'spec', author: 'researcher', value: 'GET /issues' },
  { key: 'code', author: 'coder', value: 'app.ts v1' },
  { key: 'notes', author: 'researcher', value: '40 pages of search results' },
  { key: 'code', author: 'coder', value: 'app.ts v2' },
];
```

```ts starter
function view(entries: Entry[], reads: string[]): string[] {
  return entries.map((e) => `${e.key}: ${e.value}`);
}
```

```ts tests
test('a reader gets only the keys it asked for, in its own order', () => {
  assert.deepEqual(view(ENTRIES, ['code', 'spec']), ['code: app.ts v2', 'spec: GET /issues']);
});
test('a key nobody has published is left out', () => {
  assert.deepEqual(view(ENTRIES, ['tests', 'spec']), ['spec: GET /issues']);
});
```

```ts solution
function view(entries: Entry[], reads: string[]): string[] {
  const latest = new Map(entries.map((e) => [e.key, e.value]));
  return reads.filter((k) => latest.has(k)).map((k) => `${k}: ${latest.get(k)}`);
}
```

```ts wrong | Filters by key but shows every old version
function view(entries: Entry[], reads: string[]): string[] {
  return reads.flatMap((k) => entries.filter((e) => e.key === k).map((e) => `${e.key}: ${e.value}`));
}
```

hint: Put the entries into a `Map` in order. A later entry replaces an earlier one.
why: The coder never sees forty pages of the researcher's notes, so they cost nothing and cannot distract it.

## code | supervise | Stop the ping-pong
see: failure-modes

Write `reviewLoop(write, review, maxRounds)`. Each round calls `write(feedback)` (feedback is `null` the first time), then `review(draft)`, which returns `null` to approve or a string asking for a change.

- Approved: return `{ status: 'approved', draft, rounds }`.
- Not approved after `maxRounds` rounds: **fail closed** with `{ status: 'needs_human', draft, rounds }`.

```ts setup
type Write = (feedback: string | null) => string;
type Review = (draft: string) => string | null;
```

```ts starter
function reviewLoop(write: Write, review: Review, maxRounds: number) {
  let draft = write(null);
  let feedback = review(draft);
  let rounds = 1;
  while (feedback !== null) {
    draft = write(feedback);
    feedback = review(draft);
    rounds++;
  }
  return { status: 'approved', draft, rounds };
}
```

```ts tests
test('feedback reaches the writer and an approval ends the loop', () => {
  const r = reviewLoop((f) => (f ? 'with tests' : 'code only'), (d) => (d === 'with tests' ? null : 'add tests'), 5);
  assert.deepEqual(r, { status: 'approved', draft: 'with tests', rounds: 2 });
});
test('two agents who never agree are stopped and handed to a person', () => {
  let n = 0;
  const r = reviewLoop(() => { if (++n > 20) throw new Error('still arguing'); return `v${n}`; }, () => 'again', 5);
  assert.deepEqual(r, { status: 'needs_human', draft: 'v5', rounds: 5 });
});
```

```ts solution
function reviewLoop(write: Write, review: Review, maxRounds: number) {
  let feedback: string | null = null;
  let draft = '';
  for (let rounds = 1; rounds <= maxRounds; rounds++) {
    draft = write(feedback);
    feedback = review(draft);
    if (feedback === null) return { status: 'approved', draft, rounds };
  }
  return { status: 'needs_human', draft, rounds: maxRounds };
}
```

```ts wrong | Caps the rounds and then ships the last draft as approved
function reviewLoop(write: Write, review: Review, maxRounds: number) {
  let feedback: string | null = null;
  let draft = '';
  let rounds = 0;
  do {
    draft = write(feedback);
    feedback = review(draft);
    rounds++;
  } while (feedback !== null && rounds < maxRounds);
  return { status: 'approved', draft, rounds };
}
```

hint: A `for` loop with a return inside it, and a different return after it.
why: A turn limit that approves whatever it has when time runs out turns a stuck review into a bad release.

## code | vote | A vote with a quorum
see: exercises

Exercise 20.3 counts the share of approvals among the votes cast. Alone, that lets one approval and nine abstentions pass. Write `consensus(votes, threshold, quorum)`:

- if fewer than `quorum` agents voted `approve` or `reject`, return `'no_quorum'`,
- otherwise `'approved'` when approvals ÷ votes cast is at least `threshold`, else `'rejected'`.

```ts setup
type Vote = 'approve' | 'reject' | 'abstain';
```

```ts starter
function consensus(votes: Vote[], threshold: number, quorum: number): string {
  const yes = votes.filter((v) => v === 'approve').length;
  return yes / votes.length >= threshold ? 'approved' : 'rejected';
}
```

```ts tests
test('one approval and nine abstentions decide nothing', () => {
  assert.equal(consensus(['approve', ...Array<Vote>(9).fill('abstain')], 0.5, 3), 'no_quorum');
});
test('abstentions do not count against a proposal', () => {
  assert.equal(consensus(['approve', 'approve', 'reject', 'abstain', 'abstain'], 0.6, 3), 'approved');
});
test('below the threshold is rejected', () => {
  assert.equal(consensus(['approve', 'reject', 'reject'], 0.5, 3), 'rejected');
});
test('an empty panel has no quorum', () => {
  assert.equal(consensus([], 0.5, 1), 'no_quorum');
});
test('a share exactly at the threshold approves', () => {
  assert.equal(consensus(['approve', 'reject'], 0.5, 2), 'approved', 'at least the threshold');
});
```

```ts solution
function consensus(votes: Vote[], threshold: number, quorum: number): string {
  const yes = votes.filter((v) => v === 'approve').length;
  const cast = yes + votes.filter((v) => v === 'reject').length;
  if (cast < quorum) return 'no_quorum';
  return yes / cast >= threshold ? 'approved' : 'rejected';
}
```

```ts wrong | Counts abstentions towards the quorum
function consensus(votes: Vote[], threshold: number, quorum: number): string {
  if (votes.length < quorum) return 'no_quorum';
  const yes = votes.filter((v) => v === 'approve').length;
  const cast = yes + votes.filter((v) => v === 'reject').length;
  return yes / cast >= threshold ? 'approved' : 'rejected';
}
```

```ts wrong | Wants more than the threshold
function consensus(votes: Vote[], threshold: number, quorum: number): string {
  const yes = votes.filter((v) => v === 'approve').length;
  const cast = yes + votes.filter((v) => v === 'reject').length;
  if (cast < quorum) return 'no_quorum';
  return yes / cast > threshold ? 'approved' : 'rejected';
}
```

hint: Count approvals and rejections first. The quorum is about them, not about the size of the panel.
why: A threshold says how much agreement you need. A quorum says how many opinions make that agreement worth anything.
