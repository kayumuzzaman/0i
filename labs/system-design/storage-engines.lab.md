---
title: Build a small LSM engine and pull the plug on it
minutes: 45
goal: Recover a database from its log after a crash at any point, merge sorted files without bringing deleted data back, and read a key with as few disk reads as possible.
---
You will build three parts of a storage engine: crash recovery, compaction and the read path. The checks play the part of the hardware. They cut the power after every single record, and they count every file you read.

## code | recover | Recover after a crash
see: wal

The log holds one record per line, in the order the engine appended them. Every record belongs to a numbered transaction, and transactions that ran at the same time are mixed:

- `set 7 ana 15` and `del 7 ben` are changes made by transaction 7
- `commit 7` means transaction 7 was acknowledged to the client

Write `recover(log)`. It returns the data as a `Map` of key to value. Changes count only if their transaction committed, and they take effect at the moment of its commit record. A power cut can leave the last line half written. The engine ends every whole record with `;`, so a line without it did not reach the disk.

```ts setup
/** Two clients at work. Every record ends with a semicolon. */
const LOG = [
  'set 1 ana 12;', 'set 1 ben 7;', 'commit 1;',
  'set 2 ana 15;', 'set 3 chi 3;', 'commit 3;',
  'set 2 dina 20;', 'commit 2;',
  'del 4 ben;', 'set 5 chi 4;', 'commit 5;', 'set 4 ana 99;',
];
```

```ts starter
function recover(log: string[]): Map<string, string> {
  const data = new Map<string, string>();
  for (const line of log) {
    const [kind, , key, value] = line.replace(';', '').split(' ');
    if (kind === 'set') data.set(key, value);
    if (kind === 'del') data.delete(key);
  }
  return data;
}

console.log([...recover(LOG)]);
```

```ts tests
const after = (records: number) => Object.fromEntries(recover(LOG.slice(0, records)));
test('a committed transaction is there after the crash', () => {
  assert.deepEqual(after(3), { ana: '12', ben: '7' });
});
test('a transaction without a commit record leaves no trace', () => {
  assert.deepEqual(after(2), {}, 'power cut before "commit 1"');
  assert.deepEqual(after(7), { ana: '12', ben: '7', chi: '3' }, 'transaction 2 had written twice and not committed');
  assert.deepEqual(after(12), { ana: '15', ben: '7', chi: '4', dina: '20' }, 'transaction 4 deleted ben and changed ana, and never committed');
});
test('a commit record that is cut in half does not count', () => {
  assert.deepEqual(Object.fromEntries(recover([...LOG.slice(0, 7), 'commit 2'])), { ana: '12', ben: '7', chi: '3' }, 'the client was never told that transaction 2 succeeded');
  assert.deepEqual(Object.fromEntries(recover([...LOG.slice(0, 2), 'comm'])), {});
});
test('the later commit wins, not the later change', () => {
  const log = ['set 1 likes 5;', 'set 2 likes 6;', 'commit 2;', 'commit 1;'];
  assert.deepEqual(Object.fromEntries(recover(log)), { likes: '5' }, 'transaction 1 committed last');
});
test('a committed delete removes the key', () => {
  assert.deepEqual(Object.fromEntries(recover(['set 1 a 1;', 'commit 1;', 'del 2 a;', 'commit 2;'])), {});
  assert.deepEqual(Object.fromEntries(recover(['set 1 a 1;', 'commit 1;', 'del 2 a;', 'set 2 a 2;', 'commit 2;'])), { a: '2' }, 'inside a transaction the changes keep their order: deleted, then written again');
});
test('half of "commit 21" is not "commit 2"', () => {
  assert.deepEqual(Object.fromEntries(recover(['set 2 ana 15;', 'commit 21'])), {});
  assert.deepEqual(Object.fromEntries(recover(['set 2 ana 15;', 'commit 2'])), {});
});
```

```ts solution
function recover(log: string[]): Map<string, string> {
  const data = new Map<string, string>();
  const pending = new Map<string, string[][]>();
  for (const line of log) {
    if (!line.endsWith(';')) break;
    const [kind, tx, key, value] = line.slice(0, -1).split(' ');
    if (kind !== 'commit') {
      pending.set(tx, [...(pending.get(tx) ?? []), [kind, key, value]]);
      continue;
    }
    for (const [change, k, v] of pending.get(tx) ?? []) {
      if (change === 'set') data.set(k, v); else data.delete(k);
    }
    pending.delete(tx);
  }
  return data;
}
```

```ts wrong | Accepts a commit record that was only half written
function recover(log: string[]): Map<string, string> {
  const data = new Map<string, string>();
  const pending = new Map<string, string[][]>();
  for (const line of log) {
    const [kind, tx, key, value] = line.replace(';', '').split(' ');
    if (kind !== 'commit') { pending.set(tx, [...(pending.get(tx) ?? []), [kind, key, value]]); continue; }
    for (const [change, k, v] of pending.get(tx) ?? []) { if (change === 'set') data.set(k, v); else data.delete(k); }
  }
  return data;
}
```

```ts wrong | Replays changes in log order and skips only the uncommitted ones
function recover(log: string[]): Map<string, string> {
  const whole = log.filter((l) => l.endsWith(';')).map((l) => l.slice(0, -1).split(' '));
  const committed = new Set(whole.filter(([kind]) => kind === 'commit').map(([, tx]) => tx));
  const data = new Map<string, string>();
  for (const [kind, tx, key, value] of whole) {
    if (!committed.has(tx)) continue;
    if (kind === 'set') data.set(key, value);
    if (kind === 'del') data.delete(key);
  }
  return data;
}
```

```ts wrong | Applies the writes of a transaction first and its deletes last
function recover(log: string[]): Map<string, string> {
  const data = new Map<string, string>(); const open = new Map<string, string[][]>();
  for (const line of log) {
    if (!line.endsWith(';')) continue;
    const [kind, tx, key, value] = line.slice(0, -1).split(' ');
    if (kind === 'commit') { const r = open.get(tx) ?? []; for (const [k, , a, b] of r) if (k === 'set') data.set(a, b); for (const [k, , a] of r) if (k === 'del') data.delete(a); open.delete(tx); }
    else open.set(tx, [...(open.get(tx) ?? []), [kind, tx, key, value]]);
  }
  return data;
}
```

hint: Keep the changes of each transaction in a list, and touch the data only when you meet its commit record.
hint: Only the last line can be incomplete, because the log is only ever appended to.
why: The client was told "committed" at the moment the commit record was on disk, so that record alone decides. Nothing else on the disk has to be right. That is why a database can write its data files late and in any order.

## code | compact | Merge two sorted files
see: lsm

Compaction merges a newer and an older file, both sorted by key, into one sorted file. Write `compact(newer, older, oldestLevel)`.

- Each key appears once in the result. The newer file wins.
- A tombstone (`value: null`) hides older values of its key. It can be dropped only when nothing older is left, which is when `oldestLevel` is `true`. Otherwise it has to stay in the result.

```ts setup
interface Entry { key: string; value: string | null }
const entries = (text: string): Entry[] => text.split(' ').filter(Boolean).map((pair) => {
  const [key, value] = pair.split('=');
  return { key, value: value === 'X' ? null : value };
});
const text = (file: Entry[]) => file.map((e) => `${e.key}=${e.value ?? 'X'}`).join(' ');
```

```ts starter
function compact(newer: Entry[], older: Entry[], oldestLevel: boolean): Entry[] {
  return [...older, ...newer];
}
```

```ts tests
test('the two files of the figure merge into a, b, e and f', () => {
  assert.equal(text(compact(entries('b=7 d=X f=3'), entries('a=1 b=2 d=9 e=5'), true)), 'a=1 b=7 e=5 f=3', 'X marks a deleted key');
});
test('the result is sorted when either file runs out first', () => {
  assert.equal(text(compact(entries('a=1'), entries('b=2 c=3 d=4'), true)), 'a=1 b=2 c=3 d=4');
  assert.equal(text(compact(entries('b=2 c=3 d=4'), entries('a=1'), true)), 'a=1 b=2 c=3 d=4');
  assert.equal(text(compact([], entries('a=1'), true)), 'a=1');
});
test('a deleted key does not come back from a deeper level', () => {
  const level2 = entries('d=9');
  const level1 = compact(entries('d=X'), entries('c=3'), false);
  assert.equal(text(level1), 'c=3 d=X', 'level 2 still holds d=9, so the tombstone has to stay');
  assert.equal(text(compact(level1, level2, true)), 'c=3', 'after the last merge both are gone');
  assert.equal(text(compact(entries('a=1'), entries('d=X'), false)), 'a=1 d=X', 'a tombstone in the older file still hides what lies below it');
});
test('an empty value is a value, and the input files stay as they are', () => {
  const newer = entries('b= c=X'); const older = entries('a=1 c=2');
  assert.equal(text(compact(newer, older, true)), 'a=1 b=', 'b was set to an empty text, not deleted');
  assert.equal(`${text(newer)} | ${text(older)}`, 'b= c=X | a=1 c=2', 'files on disk are never changed: a query may still be reading them');
});
test('two files of 20,000 entries merge in one pass', () => {
  const file = (offset: number) => Array.from({ length: 20000 }, (_, i) => ({ key: String(2 * i + offset).padStart(6, '0'), value: 'x' }));
  const merged = compact(file(1), file(0), true);
  assert.equal(merged.length, 40000);
  assert.ok(merged.every((e, i) => i === 0 || merged[i - 1].key < e.key), 'the result must be sorted by key');
});
```

```ts solution
function compact(newer: Entry[], older: Entry[], oldestLevel: boolean): Entry[] {
  const out: Entry[] = [];
  let n = 0;
  let o = 0;
  while (n < newer.length || o < older.length) {
    let entry: Entry;
    if (o >= older.length || (n < newer.length && newer[n].key <= older[o].key)) {
      entry = newer[n];
      if (o < older.length && older[o].key === entry.key) o += 1;
      n += 1;
    } else {
      entry = older[o];
      o += 1;
    }
    if (entry.value !== null || !oldestLevel) out.push(entry);
  }
  return out;
}
```

```ts wrong | Drops every tombstone, so the value on a deeper level comes back to life
function compact(newer: Entry[], older: Entry[], oldestLevel: boolean): Entry[] {
  const merged = new Map([...older, ...newer].map((e) => [e.key, e]));
  return [...merged.values()].filter((e) => e.value !== null).sort((a, b) => (a.key < b.key ? -1 : 1));
}
```

```ts wrong | Lets the older file win when both have the key
function compact(newer: Entry[], older: Entry[], oldestLevel: boolean): Entry[] {
  const merged = new Map([...newer, ...older].map((e) => [e.key, e]));
  return [...merged.values()].filter((e) => e.value !== null || !oldestLevel).sort((a, b) => (a.key < b.key ? -1 : 1));
}
```

```ts wrong | Drops the tombstones of the older file too early
function compact(newer: Entry[], older: Entry[], oldestLevel: boolean): Entry[] {
  const m = new Map<string, Entry>(); for (const e of older) if (e.value !== null) m.set(e.key, e); for (const e of newer) m.set(e.key, e);
  return [...m.values()].filter((e) => !oldestLevel || e.value !== null).sort((a, b) => (a.key < b.key ? -1 : 1));
}
```

```ts wrong | Takes an empty value for a tombstone
function compact(newer: Entry[], older: Entry[], oldestLevel: boolean): Entry[] {
  const m = new Map<string, Entry>(); for (const e of older) m.set(e.key, e); for (const e of newer) m.set(e.key, e);
  return [...m.values()].filter((e) => !oldestLevel || !!e.value).sort((a, b) => (a.key < b.key ? -1 : 1));
}
```

```ts wrong | Empties the input files while it merges
function compact(newer: Entry[], older: Entry[], oldestLevel: boolean): Entry[] {
  const out: Entry[] = [];
  while (newer.length || older.length) { const e = !older.length || (newer.length && newer[0].key <= older[0].key) ? newer.shift()! : older.shift()!; if (older[0]?.key === e.key) older.shift(); if (e.value !== null || !oldestLevel) out.push(e); }
  return out;
}
```

hint: Keep one position in each file. Compare the two keys, take the smaller one, and move that position on.
hint: When the keys are equal, take the newer entry and move **both** positions.
why: Both files are read once from front to back, which is the cheapest thing a disk does. The tombstone rule is why deleting data makes an LSM store larger for a while, and why a table used as a queue fills with markers that every read has to step over.

## code | read | Find a key without reading every file
see: lsm

Write `get(engine, key)`. It returns the value, or `null` if the key was never written or has been deleted.

`engine.memtable` is a `Map` in memory. `engine.files` is ordered from **newest to oldest**. Each file has two methods. `file.mightContain(key)` asks its Bloom filter, which is in memory: `false` means the key is certainly not in the file, and `true` means it may be. `file.read(key)` goes to the disk and returns the value, `null` for a tombstone, or `undefined` if the key is not in the file.

Use as few disk reads as possible.

```ts setup
type Found = string | null | undefined;
class SortedFile {
  reads = 0;
  constructor(private data: Record<string, string | null>, private falseAlarms: string[] = []) {}
  mightContain(key: string): boolean { return key in this.data || this.falseAlarms.includes(key); }
  read(key: string): Found { this.reads += 1; return key in this.data ? this.data[key] : undefined; }
}
interface Engine { memtable: Map<string, string | null>; files: SortedFile[] }
/** Newest first. The filter of the first file gives a false alarm for "ben". */
const engine = (): Engine => ({
  memtable: new Map<string, string | null>([['ana', '15'], ['emil', null]]),
  files: [
    new SortedFile({ chi: '4', dina: null }, ['ben', 'zoe']),
    new SortedFile({ chi: '3', ana: '12' }),
    new SortedFile({ ben: '7', dina: '9', emil: '5' }),
  ],
});
const diskReads = (e: Engine) => e.files.reduce((sum, f) => sum + f.reads, 0);
```

```ts starter
function get(engine: Engine, key: string): string | null {
  for (const file of engine.files) {
    const value = file.read(key);
    if (value) return value;
  }
  return null;
}
```

```ts tests
const look = (key: string) => { const e = engine(); const value = get(e, key); return { value, reads: diskReads(e) }; };
test('the newest value wins, and the memtable costs no disk read', () => {
  assert.deepEqual(look('ana'), { value: '15', reads: 0 });
});
test('the search stops at the first file that has the key', () => {
  assert.deepEqual(look('chi'), { value: '4', reads: 1 });
});
test('a deleted key stays deleted, although an older file still has a value', () => {
  assert.equal(look('dina').value, null, 'the newest file holds a tombstone for dina');
  assert.equal(look('emil').value, null, 'the memtable holds a tombstone for emil');
  assert.equal(look('dina').reads, 1, 'disk reads for dina: the tombstone is the answer');
  assert.equal(look('emil').reads, 0, 'disk reads for emil');
});
test('after a false alarm of the Bloom filter the search goes on', () => {
  assert.deepEqual(look('ben'), { value: '7', reads: 2 }, 'one wasted read, then the right file');
});
test('an empty text is a value too', () => {
  const files = [new SortedFile({ note: '' }), new SortedFile({ note: 'old', bio: 'older' })];
  assert.equal(get({ memtable: new Map([['bio', '']]), files }, 'note'), '', 'the newest file says that note is empty');
  assert.equal(get({ memtable: new Map([['bio', '']]), files }, 'bio'), '', 'the memtable says that bio is empty');
});
test('a key that was never written costs almost nothing', () => {
  assert.deepEqual(look('omar'), { value: null, reads: 0 }, 'all three filters say no');
  assert.deepEqual(look('zoe'), { value: null, reads: 1 }, 'one filter gives a false alarm');
});
```

```ts solution
function get(engine: Engine, key: string): string | null {
  const recent = engine.memtable.get(key);
  if (recent !== undefined) return recent;
  for (const file of engine.files) {
    if (!file.mightContain(key)) continue;
    const value = file.read(key);
    if (value !== undefined) return value;
  }
  return null;
}
```

```ts wrong | Treats a tombstone as "not found" and digs up the old value
function get(engine: Engine, key: string): string | null {
  const recent = engine.memtable.get(key);
  if (recent) return recent;
  for (const file of engine.files) {
    if (!file.mightContain(key)) continue;
    const value = file.read(key);
    if (value) return value;
  }
  return null;
}
```

```ts wrong | Trusts a "maybe" from the Bloom filter as if it were a yes
function get(engine: Engine, key: string): string | null {
  const recent = engine.memtable.get(key);
  if (recent !== undefined) return recent;
  const file = engine.files.find((f) => f.mightContain(key));
  return file?.read(key) ?? null;
}
```

```ts wrong | Skips an empty value and brings back the text the user had deleted
function get(engine: Engine, key: string): string | null {
  if (engine.memtable.has(key)) return engine.memtable.get(key) || null;
  for (const f of engine.files) { if (!f.mightContain(key)) continue; const v = f.read(key); if (v === undefined || v === '') continue; return v; }
  return null;
}
```

hint: `undefined` means "keep looking" and `null` means "deleted, stop here". A plain `if (value)` cannot tell them apart.
hint: Ask the filter before every read, and skip the file when it says no.
why: Without filters, a key that does not exist is the most expensive read of all, because every file has to be checked before you can say no. With them it is nearly free, and that matters for a check such as "is this username taken?".

## number | flushes | Count what the disk really does
see: using

An import writes 1,000,000 rows. One flush of the log takes 3 ms. A second job changes 100 bytes in each of 10,000 rows, and every row is on a different 8 KB page of a B-tree engine (take 8 KB as 8,000 bytes). Count only the pages in the data files.

field: Flushing time when every row is its own commit || 50 || 1% || minutes
field: Flushing time in batches of 1,000 rows || 3 || 1% || seconds
field: Data written by the second job || 80 || 1% || MB
field: Its write amplification || 80 || 1% || times

hint: One flush per commit. Batches of 1,000 rows need 1,000 commits.
hint: The second job changes 1 MB of data, and each change dirties a whole page.
why: Neither number is about how much data you have. The import is slow because it waits, and one line of code fixes it. The updates are heavy because they are scattered, which is the cost that an LSM engine moves to the background.
