---
title: Keep a search index in step with its database
minutes: 40
goal: Prove which changes a poller loses for good, write a sink that ends up right in any order, bring a new index up without a gap, and work out when a forgotten slot fills the disk.
---
The photo search index follows the `photos` table. When it drifts, no error is raised: weeks later somebody searches for a caption and the photo is not there. You will measure how the first idea fails, then build the parts of the one that works.

## code | poller | Prove which changes a poller loses for good
see: polling

A poller runs at the times in `polls`, in ascending order. Each run asks for rows whose `updated_at` is later than *the time of the previous run minus `overlap`*. The first run asks for everything. A run sees a row only if its transaction committed at or before that run.

Write `lost(changes, polls, overlap)`. It returns the IDs of the changes that no run has returned and that no later run ever will. A change that is still waiting for its first chance is not lost. Assume that the next run comes some time after the last one in the list.

```ts setup
interface Change { id: string; stampedAt: number; committedAt: number }   // ms; stampedAt is the value in updated_at
```

```ts starter
function lost(changes: Change[], polls: number[], overlap: number): string[] {
  // Says that polling is fine.
  return [];
}
```

```ts tests
const slow: Change = { id: 'slow', stampedAt: 500, committedAt: 2500 };
const quick: Change = { id: 'quick', stampedAt: 1600, committedAt: 1610 };
test('the transaction in the chapter is lost: stamped at 0.5 s, committed at 2.5 s, polls at 1.5 s and 3.5 s', () => {
  assert.deepEqual(lost([slow, quick], [1500, 3500], 0), ['slow']);
});
test('it is lost as soon as a run has gone past its stamp, even before the next run', () => {
  assert.deepEqual(lost([slow], [1500], 0), ['slow']);
});
test('a change that commits before the first run is found', () => {
  assert.deepEqual(lost([{ id: 'a', stampedAt: 100, committedAt: 1500 }], [1500, 3500], 0), []);
});
test('a change that no run has had the chance to see is waiting, not lost', () => {
  assert.deepEqual(lost([{ id: 'b', stampedAt: 3600, committedAt: 9000 }], [1500, 3500], 0), []);
});
test('the edges: a stamp equal to the last run is missed, and an overlap keeps the chance of the next run alive', () => {
  assert.deepEqual(lost([{ id: 'edge', stampedAt: 1500, committedAt: 1600 }], [1500, 3500], 0), ['edge'], 'the run asks for stamps later than 1500, and 1500 is not later');
  assert.deepEqual(lost([{ id: 'open', stampedAt: 2500, committedAt: 9000 }], [1500, 3500], 2000), [], 'the next run asks for everything after 1500, so it can still find a row stamped 2500');
});
test('an overlap of two seconds saves this row', () => {
  assert.deepEqual(lost([slow], [1500, 3500], 2000), []);
});
test('and loses the next one, which stayed open for longer', () => {
  assert.deepEqual(lost([{ id: 'report', stampedAt: 500, committedAt: 6000 }], [1500, 3500, 5500, 7500], 2000), ['report']);
});
```

```ts solution
function lost(changes: Change[], polls: number[], overlap: number): string[] {
  return changes.filter((c) => {
    const first = polls.findIndex((p) => p >= c.committedAt);     // the first run that can see it
    if (first === 0) return false;                                // that run asks for everything
    const previous = polls[(first < 0 ? polls.length : first) - 1];
    return previous !== undefined && c.stampedAt <= previous - overlap;
  }).map((c) => c.id);
}
```

```ts wrong | Compares the stamp with the run that sees the row, not with the one before it
function lost(changes: Change[], polls: number[], overlap: number): string[] {
  return changes.filter((c) => {
    const seen = polls.find((p) => p >= c.committedAt);
    return seen !== undefined && c.stampedAt <= seen - overlap;
  }).map((c) => c.id);
}
```

```ts wrong | Thinks that any later run will pick the row up
function lost(changes: Change[], polls: number[], overlap: number): string[] {
  const last = polls[polls.length - 1];
  return changes.filter((c) => c.committedAt > last && c.stampedAt <= last - overlap).map((c) => c.id);
}
```

```ts wrong | Forgets that the next run looks back as well
function lost(changes: Change[], polls: number[], overlap: number): string[] {
  if (!polls.length) return [];
  const seen = (c: Change) => polls.some((t, i) => c.committedAt <= t && (i === 0 || c.stampedAt > polls[i - 1] - overlap));
  return changes.filter((c) => !seen(c) && c.stampedAt <= polls[polls.length - 1]).map((c) => c.id);
}
```

```ts wrong | Asks for stamps from the last run on, and not later than it
function lost(changes: Change[], polls: number[], overlap: number): string[] {
  if (!polls.length) return [];
  const seen = (c: Change) => polls.some((t, i) => c.committedAt <= t && (i === 0 || c.stampedAt >= polls[i - 1] - overlap));
  return changes.filter((c) => !seen(c) && c.stampedAt < polls[polls.length - 1] - overlap).map((c) => c.id);
}
```

hint: Find the first run at or after the commit. It is the first one that can see the row, and also the best chance the row will ever get.
hint: That run returns the row only if `stampedAt > previousRun - overlap`. If no run has come after the commit yet, the previous run is the last one in the list.
why: The stamp is set when the statement runs, and the row becomes visible at commit. Any overlap you choose is a bet on the longest transaction you will ever have, and one slow report wins that bet against you without raising an error.

## code | sink | Write a sink that is right in any order
see: guarantees

Finish `apply(event)` for the search index. Events come from the log at least once, and a late event may arrive after a newer one. Whatever the order, the index must end with the newest state of each row.

- Ignore an event that is not newer than what you have already applied for that key. `lsn` is the position in the log.
- A deleted photo stays deleted when an older update arrives late.
- Copy only the columns named in `COLUMNS`. The table also holds `owner_email`, which must not reach the index.

```ts setup
interface ChangeEvent { op: 'c' | 'u' | 'd' | 'r'; key: number; after: Record<string, unknown> | null; lsn: number }
const COLUMNS = ['caption', 'tags'];
```

```ts starter
class SearchIndex {
  docs = new Map<number, Record<string, unknown>>();

  apply(event: ChangeEvent): void {
    if (event.op === 'd') this.docs.delete(event.key);
    else this.docs.set(event.key, event.after!);
  }
}
```

```ts tests
const row = (caption: string) => ({ id: 0, caption, tags: ['sea'], owner_email: 'ana@example.com' });
const life: ChangeEvent[] = [
  { op: 'c', key: 871, after: row('Sunset'), lsn: 10 }, { op: 'u', key: 871, after: row('Sunrise'), lsn: 20 },
  { op: 'd', key: 871, after: null, lsn: 30 }, { op: 'c', key: 872, after: row('Boats'), lsn: 15 },
];
const orders = (list: ChangeEvent[]): ChangeEvent[][] =>
  (list.length < 2 ? [list] : list.flatMap((e, i) => orders(list.filter((_, j) => j !== i)).map((rest) => [e, ...rest])));
const after = (events: ChangeEvent[]) => { const index = new SearchIndex(); events.forEach((e) => index.apply(e)); return index.docs; };
test('in log order, an update replaces the caption', () => {
  assert.equal(after(life.slice(0, 2)).get(871)?.caption, 'Sunrise');
});
test('an older update that arrives late does not win', () => {
  assert.equal(after([life[1], life[0]]).get(871)?.caption, 'Sunrise');
});
test('all 24 orders, with every event delivered twice, end the same way', () => {
  for (const order of orders(life)) {
    const docs = after([...order, ...order].flatMap((e) => [e, e]));
    assert.deepEqual([...docs.keys()], [872], `rows in the index after ${order.map((e) => `${e.op}@${e.lsn}`).join(', ')}`);
  }
});
test('a row that is deleted and created again comes back', () => {
  const docs = after([life[2], { op: 'c', key: 871, after: row('Again'), lsn: 40 }, life[1]]);
  assert.equal(docs.get(871)?.caption, 'Again');
});
test('a snapshot row that arrives late does not win either', () => {
  assert.equal(after([life[1], { op: 'r', key: 871, after: row('Old copy'), lsn: 12 }]).get(871)?.caption, 'Sunrise', 'a row read for the snapshot has a position like every other event');
});
test('a value that was cleared is cleared in the index', () => {
  const docs = after([life[0], { op: 'u', key: 871, after: { ...row('Sunset'), tags: null }, lsn: 20 }]);
  assert.deepEqual(docs.get(871), { caption: 'Sunset', tags: null }, 'the event holds the whole row, so nothing of the old document is kept');
});
test('only the listed columns reach the index', () => {
  assert.deepEqual(after([life[3]]).get(872), { caption: 'Boats', tags: ['sea'] });
});
```

```ts solution
class SearchIndex {
  docs = new Map<number, Record<string, unknown>>();
  private applied = new Map<number, number>();     // key -> position of the last change, deletes included

  apply(event: ChangeEvent): void {
    if (event.lsn <= (this.applied.get(event.key) ?? -1)) return;
    this.applied.set(event.key, event.lsn);
    if (event.op === 'd' || !event.after) { this.docs.delete(event.key); return; }
    const row = event.after;
    this.docs.set(event.key, Object.fromEntries(COLUMNS.map((c) => [c, row[c]])));
  }
}
```

```ts wrong | Forgets where a row was deleted, so a late update brings it back
class SearchIndex {
  docs = new Map<number, Record<string, unknown>>();
  private applied = new Map<number, number>();
  apply(event: ChangeEvent): void {
    if (event.lsn <= (this.applied.get(event.key) ?? -1)) return;
    if (event.op === 'd') { this.docs.delete(event.key); this.applied.delete(event.key); return; }
    this.applied.set(event.key, event.lsn);
    this.docs.set(event.key, { caption: event.after!.caption, tags: event.after!.tags });
  }
}
```

```ts wrong | Copies the whole row, and personal data goes with it
class SearchIndex {
  docs = new Map<number, Record<string, unknown>>();
  private applied = new Map<number, number>();
  apply(event: ChangeEvent): void {
    if (event.lsn <= (this.applied.get(event.key) ?? -1)) return;
    this.applied.set(event.key, event.lsn);
    if (event.op === 'd') this.docs.delete(event.key); else this.docs.set(event.key, event.after!);
  }
}
```

```ts wrong | Merges into the old document, so a cleared value stays
class SearchIndex {
  docs = new Map<number, Record<string, unknown>>(); private seen = new Map<number, number>();
  apply(event: ChangeEvent): void {
    if (event.lsn <= (this.seen.get(event.key) ?? -1)) return;
    this.seen.set(event.key, event.lsn);
    if (event.op === 'd') { this.docs.delete(event.key); return; }
    this.docs.set(event.key, { ...this.docs.get(event.key), ...Object.fromEntries(COLUMNS.filter((c) => event.after![c] !== null).map((c) => [c, event.after![c]])) });
  }
}
```

```ts wrong | Trusts every row of a snapshot, however old
class SearchIndex {
  docs = new Map<number, Record<string, unknown>>(); private seen = new Map<number, number>();
  apply(event: ChangeEvent): void {
    if (event.op !== 'r' && event.lsn <= (this.seen.get(event.key) ?? -1)) return;
    this.seen.set(event.key, Math.max(event.lsn, this.seen.get(event.key) ?? -1));
    if (event.op === 'd') { this.docs.delete(event.key); return; }
    this.docs.set(event.key, Object.fromEntries(COLUMNS.map((c) => [c, event.after![c]])));
  }
}
```

hint: Remember the last position applied for each key, in a map of its own.
hint: When a row is deleted, remove the document and keep the position. The position is what stops the late update.
why: The log position works as a version that the database hands you for free. With it, at-least-once delivery and reordering stop mattering, and a crashed connector can simply send everything again. In production the remembered deletes can be dropped once they are older than any possible delay.

## code | bootstrap | Bring up a new index without a gap
see: snapshot

The index is new and the table already has rows. Old log files are gone, so the log alone is not enough. Write `bootstrap(source)`. It returns the finished index as a `Map` from photo ID to caption.

- `source.position()` is the current end of the log.
- `source.page(n, asOf)` returns page `n` (from 0) of the rows as the table stood at position `asOf`. An empty page means the end. Reading takes time, and people keep editing while you read.
- `source.changesAfter(position)` returns the later changes in order. `after` is `null` for a delete.

```ts setup
interface Row { id: number; caption: string }
interface Change { lsn: number; id: number; after: Row | null }
class Source {
  private log: Change[] = [];
  private base: Row[] = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, caption: `photo ${i + 1}` }));
  constructor(private edits: (source: Source, page: number) => void) {}
  position(): number { return 100 + this.log.length; }
  write(id: number, caption: string | null): void {
    this.log.push({ lsn: this.position() + 1, id, after: caption === null ? null : { id, caption } });
  }
  table(asOf = this.position()): Row[] {
    const rows = new Map(this.base.map((r) => [r.id, r]));
    for (const c of this.log) if (c.lsn <= asOf) { if (c.after) rows.set(c.id, c.after); else rows.delete(c.id); }
    return [...rows.values()].sort((a, b) => a.id - b.id);
  }
  page(n: number, asOf: number): Row[] {
    const rows = this.table(asOf).slice(n * 3, n * 3 + 3);
    this.edits(this, n);                                   // the world moves on while you read
    return rows;
  }
  changesAfter(position: number): Change[] {
    if (position < 100) throw new Error('that part of the log has been deleted: take a snapshot first');
    return this.log.filter((c) => c.lsn > position);
  }
}
```

```ts starter
function bootstrap(source: Source): Map<number, string> {
  const index = new Map<number, string>();
  for (const row of source.page(0, source.position())) index.set(row.id, row.caption);
  return index;
}
```

```ts tests
const truth = (s: Source) => new Map(s.table().map((r) => [r.id, r.caption]));
test('on a quiet table, every row is copied', () => {
  const s = new Source(() => {});
  assert.equal(bootstrap(s).size, 10, 'rows in the index');
});
test('an edit to a row that was already copied is not missed', () => {
  const s = new Source((db, page) => { if (page === 2) db.write(1, 'edited during the snapshot'); });
  assert.equal(bootstrap(s).get(1), 'edited during the snapshot');
});
test('a row deleted during the snapshot is not left behind', () => {
  const s = new Source((db, page) => { if (page === 1) db.write(2, null); });
  assert.ok(!bootstrap(s).has(2), 'photo 2 was deleted and is still in the index');
});
test('a delete does not shift the pages so that another row is skipped', () => {
  const s = new Source((db, page) => { if (page === 0) db.write(1, null); });
  assert.ok(bootstrap(s).has(4), 'photo 4 was never touched and is missing from the index');
});
test('after a busy snapshot the index equals the table', () => {
  const s = new Source((db, page) => { db.write(page + 1, null); db.write(20 + page, `new ${page}`); db.write(9, `v${page}`); });
  assert.deepEqual(bootstrap(s), truth(s));
});
```

```ts solution
function bootstrap(source: Source): Map<number, string> {
  const index = new Map<number, string>();
  const start = source.position();                     // noted before the first row is read
  for (let n = 0; ; n += 1) {
    const rows = source.page(n, start);
    if (rows.length === 0) break;
    for (const row of rows) index.set(row.id, row.caption);
  }
  for (const change of source.changesAfter(start)) {
    if (change.after) index.set(change.id, change.after.caption);
    else index.delete(change.id);
  }
  return index;
}
```

```ts wrong | Notes the position when the snapshot ends, so changes made during it are lost
function bootstrap(source: Source): Map<number, string> {
  const index = new Map<number, string>();
  const start = source.position();
  for (let n = 0; ; n += 1) {
    const rows = source.page(n, start);
    if (rows.length === 0) break;
    for (const row of rows) index.set(row.id, row.caption);
  }
  for (const c of source.changesAfter(source.position())) if (c.after) index.set(c.id, c.after.caption); else index.delete(c.id);
  return index;
}
```

```ts wrong | Reads each page at a new position, so a delete shifts the pages and a row is skipped
function bootstrap(source: Source): Map<number, string> {
  const index = new Map<number, string>();
  const start = source.position();
  for (let n = 0; ; n += 1) {
    const rows = source.page(n, source.position());
    if (rows.length === 0) break;
    for (const row of rows) index.set(row.id, row.caption);
  }
  for (const c of source.changesAfter(start)) if (c.after) index.set(c.id, c.after.caption); else index.delete(c.id);
  return index;
}
```

hint: Call `position()` once, before you read any page, and use that one number for the pages and for the stream.
hint: A change made during the snapshot lies after that position, so the stream delivers it. Seeing a row twice does no harm.
why: Two rules make this safe: the whole snapshot is taken at one position, and the stream starts at that same position. The same procedure rebuilds a damaged index and moves data to a new database without downtime, which is why it pays to rehearse it.

## number | slot | Work out when a forgotten slot fills the disk
see: operations

Someone made a replication slot for an experiment and went home. Nothing reads from it. The primary writes 12 MB of log a second and has 500 GB of free disk. Use 1 GB = 1,000 MB.

First, how long until the disk is full? Then suppose `max_slot_wal_keep_size` had been set to 100 GB: how long until the slot is invalidated? Last, on-call needs 6 hours of warning before the disk is full. At how many GB of retained log must the alert fire?

field: Time until the disk is full || 11.574 || 2% || hours
field: Time until the capped slot is invalidated || 2.315 || 2% || hours
field: Retained log at which to alert || 240.8 || 2% || GB

hint: Divide the free space by the write rate, then turn seconds into hours.
hint: In 6 hours the database writes 12 × 21,600 MB. Leave that much room under 500 GB.
why: The slot was made at the end of a working day and the primary stops accepting writes before the next one begins. With the cap, the worst case is a consumer that needs a new snapshot, which you have just seen how to take.
