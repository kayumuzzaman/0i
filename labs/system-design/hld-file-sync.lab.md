---
title: Sync a folder without losing an edit
minutes: 40
goal: Cut files where their content says, accept commits without overwriting anyone, decide what a client should do and delete only blocks that are safe to delete.
---
Two devices, one folder, a phone connection that keeps dropping. The bytes must be small, and no edit may disappear.

## code | chunker | Fix a chunker that re-uploads everything
see: chunking

`boundaries(data)` returns where each chunk ends. This one is meant to be content-defined, but inserting a few bytes near the start makes it upload the whole file again. Fix it, so that a boundary depends on the bytes near it and not on its position in the file.

End a chunk after byte `i` when `windowHash(data, i)` is divisible by 64. Keep every chunk at most 256 bytes. The last chunk ends at the end of the data.

```ts setup
// A hash of the 16 bytes ending at position i.
function windowHash(data: Uint8Array, i: number): number {
  let h = 2166136261;
  for (let k = Math.max(0, i - 15); k <= i; k += 1) h = Math.imul(h ^ data[k], 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}
```

```ts starter
function boundaries(data: Uint8Array): number[] {
  const out: number[] = [];
  for (let end = 64; end < data.length; end += 64) out.push(end);
  if (data.length > 0) out.push(data.length);
  return out;
}
```

```ts tests
const random = seeded(86);
const file = Uint8Array.from({ length: 20000 }, () => Math.floor(random() * 256));
const chunks = (data: Uint8Array) => {
  let start = 0;
  return boundaries(data).map((end) => { const c = data.slice(start, end).join(','); start = end; return c; });
};
const uploaded = (before: Uint8Array, after: Uint8Array) => {
  const have = new Set(chunks(before));
  return chunks(after).filter((c) => !have.has(c)).length;
};
test('the chunks add up to the file and none is over 256 bytes', () => {
  let start = 0;
  for (const end of boundaries(file)) {
    assert.ok(end > start && end - start <= 256, `a chunk from ${start} to ${end}`);
    start = end;
  }
  assert.equal(start, file.length);
});
test('10 bytes inserted at the start cost only a few new chunks', () => {
  const edited = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, ...file]);
  const n = uploaded(file, edited);
  assert.ok(n <= 3, `${n} chunks must be uploaded again`);
});
test('the chunks are small enough to be worth it', () => {
  const average = file.length / boundaries(file).length;
  assert.ok(average > 30 && average < 130, `average chunk of ${Math.round(average)} bytes`);
});
test('a long run of identical bytes is still cut', () => {
  assert.ok(boundaries(new Uint8Array(1000)).length >= 4);
});
test('without any natural boundary, a chunk is exactly 256 bytes and never more', () => {
  const same = new Uint8Array(1000);
  let start = 0;
  for (const end of boundaries(same)) { assert.ok(end - start <= 256, `a chunk from ${start} to ${end}`); start = end; }
});
```

```ts solution
function boundaries(data: Uint8Array): number[] {
  const out: number[] = [];
  let start = 0;
  for (let i = 0; i < data.length; i += 1) {
    if (windowHash(data, i) % 64 === 0 || i + 1 - start >= 256) {
      out.push(i + 1);
      start = i + 1;
    }
  }
  if (start < data.length) out.push(data.length);
  return out;
}
```

```ts wrong | Has no maximum, so a run of identical bytes makes one huge chunk
function boundaries(data: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < data.length; i += 1) if (windowHash(data, i) % 64 === 0) out.push(i + 1);
  if (out[out.length - 1] !== data.length && data.length > 0) out.push(data.length);
  return out;
}
```

```ts wrong | Looks at content only every 64 bytes, which is still a position
function boundaries(data: Uint8Array): number[] {
  const out: number[] = [];
  let start = 0;
  for (let i = 63; i < data.length; i += 64) if (windowHash(data, i) % 4 === 0 || i + 1 - start >= 256) { out.push(i + 1); start = i + 1; }
  if (start < data.length) out.push(data.length);
  return out;
}
```

hint: Visit every byte and ask whether a chunk ends here.
hint: Remember where the current chunk started, to force a boundary at 256 bytes.
why: Fixed boundaries are positions, so an insertion moves everything after it. A boundary chosen by content moves with the content, and the old chunks are found again within a chunk or two.

## code | commit | Commit without overwriting
see: conflicts

Write `Namespace.commit(req)`:

1. A request with a `key` seen before returns the first answer again.
2. If any block in `req.blocks` is not in `stored`, the blocks this namespace's account has uploaded, return `{ kind: 'need-blocks', missing }`. A block that only another account uploaded counts as missing: a hash alone must not let anyone use someone else's content.
3. If the file's current revision is not `req.parentRev` (`null` means "I am creating it"), return `{ kind: 'conflict', rev }` with the current revision.
4. Otherwise give the change the next revision of the **namespace** (1, 2, 3, …) and return `{ kind: 'ok', rev }`.

Only `'ok'` answers are remembered for the key: after uploading blocks, the client commits again with the same key.

```ts setup
type Commit = { key: string; fileId: string; parentRev: number | null; blocks: string[] };
type Result = { kind: 'ok'; rev: number } | { kind: 'conflict'; rev: number | null } | { kind: 'need-blocks'; missing: string[] };
```

```ts starter
class Namespace {
  stored = new Set<string>();
  private rev = 0;
  private current = new Map<string, number>();

  commit(req: Commit): Result {
    this.rev += 1;
    this.current.set(req.fileId, this.rev);
    return { kind: 'ok', rev: this.rev };
  }
}
```

```ts tests
const make = () => { const n = new Namespace(); n.stored.add('a'); n.stored.add('b'); return n; };
const req = (key: string, parentRev: number | null, fileId = 'notes', blocks = ['a']): Commit => ({ key, fileId, parentRev, blocks });
test('revisions number the whole namespace', () => {
  const n = make();
  assert.deepEqual(n.commit(req('k1', null)), { kind: 'ok', rev: 1 });
  assert.deepEqual(n.commit(req('k2', null, 'todo')), { kind: 'ok', rev: 2 });
  assert.deepEqual(n.commit(req('k3', 1)), { kind: 'ok', rev: 3 });
});
test('a second edit of the same parent is a conflict, not an overwrite', () => {
  const n = make();
  n.commit(req('k1', null));
  n.commit(req('laptop', 1));
  assert.deepEqual(n.commit(req('phone', 1)), { kind: 'conflict', rev: 2 });
});
test('a block this account has not uploaded is asked for, and the same key then works', () => {
  const n = make();
  assert.deepEqual(n.commit(req('k1', null, 'notes', ['a', 'z'])), { kind: 'need-blocks', missing: ['z'] });
  n.stored.add('z');
  assert.deepEqual(n.commit(req('k1', null, 'notes', ['a', 'z'])), { kind: 'ok', rev: 1 });
});
test('a retry after a lost response changes nothing', () => {
  const n = make();
  n.commit(req('k1', null));
  assert.deepEqual(n.commit(req('k1', null)), { kind: 'ok', rev: 1 });
  assert.deepEqual(n.commit(req('k2', 1)), { kind: 'ok', rev: 2 });
});
```

```ts solution
class Namespace {
  stored = new Set<string>();
  private rev = 0;
  private current = new Map<string, number>();
  private done = new Map<string, Result>();

  commit(req: Commit): Result {
    const before = this.done.get(req.key);
    if (before) return before;
    const missing = req.blocks.filter((b) => !this.stored.has(b));
    if (missing.length > 0) return { kind: 'need-blocks', missing };
    const rev = this.current.get(req.fileId) ?? null;
    if (rev !== req.parentRev) return { kind: 'conflict', rev };
    this.rev += 1;
    this.current.set(req.fileId, this.rev);
    const result: Result = { kind: 'ok', rev: this.rev };
    this.done.set(req.key, result);
    return result;
  }
}
```

```ts wrong | Checks the revision but forgets retries, so a lost response turns into a conflict
class Namespace {
  stored = new Set<string>();
  private rev = 0;
  private current = new Map<string, number>();
  commit(req: Commit): Result {
    const missing = req.blocks.filter((b) => !this.stored.has(b));
    if (missing.length > 0) return { kind: 'need-blocks', missing };
    const rev = this.current.get(req.fileId) ?? null;
    if (rev !== req.parentRev) return { kind: 'conflict', rev };
    this.current.set(req.fileId, ++this.rev);
    return { kind: 'ok', rev: this.rev };
  }
}
```

hint: Check the key first, then the blocks, then the parent revision.
why: The parent revision turns a silent lost update into a visible conflict, and the key turns a repeated request into the same answer instead of a false conflict with yourself.

## code | three-trees | Decide what the client should do
see: design

The client compares three hashes of one file: `synced` (the last state both sides agreed on), `local` (on disk now) and `remote` (on the server now). `null` means the file does not exist there. Write `plan` returning:

- `'nothing'` when local and remote are the same;
- `'upload'` when only the local side changed (including a deletion);
- `'download'` when only the remote side changed (including a deletion);
- `'conflict'` when both changed, differently. If one side deleted the file and the other edited it, keep the edit: `'upload'` or `'download'`.

```ts starter
type Hash = string | null;
function plan(synced: Hash, local: Hash, remote: Hash): 'nothing' | 'upload' | 'download' | 'conflict' {
  if (local === remote) return 'nothing';
  return local === null ? 'download' : 'upload';
}
```

```ts tests
test('a file deleted here is deleted on the server', () => {
  assert.equal(plan('v1', null, 'v1'), 'upload');
});
test('a file added there is downloaded', () => {
  assert.equal(plan(null, null, 'v1'), 'download');
});
test('one-sided edits go one way', () => {
  assert.equal(plan('v1', 'v2', 'v1'), 'upload');
  assert.equal(plan('v1', 'v1', 'v2'), 'download');
  assert.equal(plan('v1', 'v1', null), 'download');
});
test('the same content on both sides needs nothing', () => {
  assert.equal(plan('v1', 'v2', 'v2'), 'nothing');
});
test('two different edits are a conflict', () => {
  assert.equal(plan('v1', 'v2', 'v3'), 'conflict');
  assert.equal(plan(null, 'mine', 'theirs'), 'conflict');
});
test('an edit beats a deletion', () => {
  assert.equal(plan('v1', 'v2', null), 'upload');
  assert.equal(plan('v1', null, 'v2'), 'download');
});
```

```ts solution
type Hash = string | null;
function plan(synced: Hash, local: Hash, remote: Hash): 'nothing' | 'upload' | 'download' | 'conflict' {
  if (local === remote) return 'nothing';
  if (remote === synced) return 'upload';
  if (local === synced) return 'download';
  if (local === null) return 'download';
  if (remote === null) return 'upload';
  return 'conflict';
}
```

```ts wrong | Treats every delete-versus-edit as a conflict
type Hash = string | null;
function plan(synced: Hash, local: Hash, remote: Hash): 'nothing' | 'upload' | 'download' | 'conflict' {
  if (local === remote) return 'nothing';
  if (remote === synced) return 'upload';
  if (local === synced) return 'download';
  return 'conflict';
}
```

hint: Compare each side with `synced` to learn which side changed.
why: With only two states, "deleted here" and "added there" look the same. The third tree is the merge base that tells them apart.

## code | collect | Collect garbage without losing data
see: dedup

Write `garbage(blocks, versions, now)`: the hashes of the blocks that may be deleted. A block is safe to delete only if no version lists it **and** it was last uploaded or looked up (`touched`) at least 7 days ago.

```ts setup
type Block = { hash: string; touched: number };   // days
type Version = { file: string; blocks: string[] };
```

```ts starter
function garbage(blocks: Block[], versions: Version[], now: number): string[] {
  return [];
}
```

```ts tests
const blocks: Block[] = [{ hash: 'shared', touched: 0 }, { hash: 'old', touched: 0 }, { hash: 'fresh', touched: 28 }];
test('an unused old block is collected', () => {
  assert.deepEqual(garbage(blocks, [{ file: 'a', blocks: ['shared'] }, { file: 'b', blocks: ['shared'] }], 30), ['old']);
});
test('a block uploaded a moment before its commit survives', () => {
  assert.ok(!garbage(blocks, [], 30).includes('fresh'));
});
test('it goes once the grace period has passed', () => {
  assert.ok(garbage(blocks, [], 35).includes('fresh'));
});
```

```ts solution
function garbage(blocks: Block[], versions: Version[], now: number): string[] {
  const used = new Set(versions.flatMap((v) => v.blocks));
  return blocks.filter((b) => !used.has(b.hash) && now - b.touched >= 7).map((b) => b.hash);
}
```

```ts wrong | Deletes any block with no reference, with no grace period
function garbage(blocks: Block[], versions: Version[], now: number): string[] {
  const used = new Set(versions.flatMap((v) => v.blocks));
  return blocks.filter((b) => !used.has(b.hash)).map((b) => b.hash);
}
```

hint: Put every referenced hash in a set first.
why: Uploading blocks and committing the version are two steps. The grace period covers the moment between them, and without it a commit can succeed with a block that is already gone.
