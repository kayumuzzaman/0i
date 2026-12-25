---
title: Keep a hundred billion objects safe
minutes: 40
goal: Price a wider erasure code, place stripes so a lost rack loses nothing, collect garbage without eating uploads in flight, and undo a mistaken delete.
---
You run the store from the chapter. The disks fail, the racks fail, and on a bad day a colleague deletes the wrong prefix. Each task is one of the things that stands between those events and a lost object.

## number | wider-code | Price a wider code
see: durability

The team proposes **10 + 4** in place of 6 + 3. The store holds 100 PB of data on 20 TB disks, and 1.36% of disks fail each year.

field: Raw disk needed with 10 + 4 || 140 || 0 || PB
field: Disks needed || 7000 || 0 || disks
field: Data read across the cluster to rebuild one failed disk || 200 || 0 || TB

hint: The raw size is the data times (k + m) / k.
hint: Each rebuilt byte of a k + m stripe is computed from k others.
why: The wider code saves 500 disks and survives one more lost piece, and every failed disk now costs 200 TB of reads where 6 + 3 cost 120 TB.

## code | place | Place a stripe across racks
see: placement

Write `place(racks, pieces)`. `racks` is a list of racks, each a list of healthy disk names. Return `pieces` **different** disks such that the racks are used as evenly as possible: no rack holds two pieces while another rack with a free disk holds none, and so on for three and two. If there are fewer disks than pieces, throw. Leave `racks` as you found it: it is the cluster map, and the next stripe needs it too.

```ts starter
function place(racks: string[][], pieces: number): string[] {
  return racks.flat().slice(0, pieces);
}
```

```ts tests
const cluster = (racks: number, disks: number) => Array.from({ length: racks }, (_, r) => Array.from({ length: disks }, (_, d) => `r${r}d${d}`));
const perRack = (chosen: string[]) => {
  const count: Record<string, number> = {};
  for (const disk of chosen) count[disk.split('d')[0]] = (count[disk.split('d')[0]] ?? 0) + 1;
  return Object.values(count);
};

test('with twelve racks, nine pieces go to nine racks', () => {
  const chosen = place(cluster(12, 10), 9);
  assert.equal(new Set(chosen).size, 9);
  assert.equal(Math.max(...perRack(chosen)), 1, 'one rack lost must take at most one piece');
});
test('with four racks left, no rack holds more than three of nine', () => {
  const chosen = place(cluster(4, 10), 9);
  assert.equal(new Set(chosen).size, 9);
  assert.deepEqual(perRack(chosen).sort(), [2, 2, 2, 3], 'nine over four racks is 3, 2, 2, 2: no rack stays empty while another holds three');
});
test('a rack with few disks does not stop the others being used', () => {
  const chosen = place([['r0d0'], ...cluster(4, 10).slice(1)], 9);
  assert.equal(new Set(chosen).size, 9);
  assert.deepEqual(perRack(chosen).sort(), [1, 2, 3, 3]);
});
test('too few disks is an error, not a short stripe', () => {
  assert.throws(() => place(cluster(2, 3), 9));
});
test('the cluster map is still whole for the next stripe', () => {
  const map = cluster(4, 3);
  place(map, 9);
  assert.equal(place(map, 9).length, 9, 'the first stripe used up disks in the map itself');
});
```

```ts solution
function place(racks: string[][], pieces: number): string[] {
  const chosen: string[] = [];
  const deepest = Math.max(...racks.map((r) => r.length));
  for (let row = 0; row < deepest && chosen.length < pieces; row += 1) {
    for (const rack of racks) {
      if (row < rack.length && chosen.length < pieces) chosen.push(rack[row]);
    }
  }
  if (chosen.length < pieces) throw new Error('not enough disks');
  return chosen;
}
```

```ts wrong | Cycles over the racks but gives up on a rack that has run out, returning a short stripe
function place(racks: string[][], pieces: number): string[] {
  const chosen: string[] = [];
  for (let i = 0; i < pieces; i += 1) {
    const disk = racks[i % racks.length][Math.floor(i / racks.length)];
    if (disk) chosen.push(disk);
  }
  return chosen;
}
```

```ts wrong | Fills each rack to its share and leaves the last rack empty
function place(racks: string[][], pieces: number): string[] {
  const all = racks.flat();
  if (all.length < pieces) throw new Error('not enough disks');
  const share = Math.ceil(pieces / racks.length);
  const chosen = racks.flatMap((rack) => rack.slice(0, share));
  for (const disk of all) if (chosen.length < pieces && !chosen.includes(disk)) chosen.push(disk);
  return chosen.slice(0, pieces);
}
```

hint: Take one disk from each rack, then a second from each rack, and so on.
why: Placed at random, 0.262% of 6 + 3 objects died with one rack in the simulation. That is 262 million objects out of 100 billion, lost by a placement rule and not by the code.

## code | garbage | Collect garbage without eating uploads
see: design

A put writes its pieces first and commits the metadata last. So at any moment there are pieces nothing refers to: leftovers of failed puts, and pieces of puts that have **not committed yet**.

Write `collect(pieces, committed, now, grace)`. It returns the ids of pieces that are safe to delete: not referenced by any committed version, and written more than `grace` seconds ago. A version's delete marker refers to no pieces.

```ts setup
type Piece = { id: string; writtenAt: number };
type Version = { key: string; pieces: string[] };
```

```ts starter
function collect(pieces: Piece[], committed: Version[], now: number, grace: number): string[] {
  const used = new Set(committed.flatMap((v) => v.pieces));
  return pieces.filter((p) => !used.has(p.id)).map((p) => p.id);
}
```

```ts tests
const pieces: Piece[] = [
  { id: 'old-v1', writtenAt: 0 },
  { id: 'current', writtenAt: 100 },
  { id: 'crashed-put', writtenAt: 100 },
  { id: 'in-flight', writtenAt: 9_990 },
];
const committed: Version[] = [
  { key: 'cat.jpg', pieces: ['old-v1'] },
  { key: 'cat.jpg', pieces: ['current'] },
  { key: 'cat.jpg', pieces: [] },
];

test('the leftovers of a failed put are collected', () => {
  assert.ok(collect(pieces, committed, 10_000, 3600).includes('crashed-put'));
});
test('a put that has not committed yet keeps its pieces', () => {
  assert.ok(!collect(pieces, committed, 10_000, 3600).includes('in-flight'), 'the client is about to be told this object is stored');
});
test('every committed version keeps its pieces, old ones too', () => {
  assert.deepEqual(collect(pieces, committed, 10_000, 3600), ['crashed-put']);
});
test('a piece is kept until it is older than the grace period', () => {
  assert.deepEqual(collect([{ id: 'exactly', writtenAt: 6_400 }, { id: 'one-more', writtenAt: 6_399 }], [], 10_000, 3600), ['one-more'], 'more than grace seconds ago, not exactly grace');
});
```

```ts solution
function collect(pieces: Piece[], committed: Version[], now: number, grace: number): string[] {
  const used = new Set(committed.flatMap((v) => v.pieces));
  return pieces.filter((p) => !used.has(p.id) && now - p.writtenAt > grace).map((p) => p.id);
}
```

```ts wrong | Keeps only the newest version of each key, so old versions lose their bytes
function collect(pieces: Piece[], committed: Version[], now: number, grace: number): string[] {
  const latest = new Map(committed.map((v) => [v.key, v.pieces]));
  const used = new Set([...latest.values()].flat());
  return pieces.filter((p) => !used.has(p.id) && now - p.writtenAt > grace).map((p) => p.id);
}
```

hint: Two conditions, and a piece must meet both.
why: Writing bytes first means a crash leaves only garbage, never a visible object with missing pieces. The collector has to respect the same order: unreferenced does not yet mean abandoned.

## code | undelete | Undo a mistaken delete
see: versions

At time `since`, a script started deleting keys under the wrong prefix. The bucket is versioned, so every delete added a marker. Write `undelete(bucket, prefix, since)`: for each key that starts with `prefix`, remove the delete markers added at or after `since` from the **end** of its version list. Stop at the first version that is not such a marker. Return the keys you changed, sorted.

Versions are listed oldest first. Do not remove data versions, and do not touch deletes made before `since`.

```ts setup
type Version = { at: number; deleteMarker: boolean };
type Bucket = Map<string, Version[]>;
```

```ts starter
function undelete(bucket: Bucket, prefix: string, since: number): string[] {
  return [];
}
```

```ts tests
const data = (at: number): Version => ({ at, deleteMarker: false });
const marker = (at: number): Version => ({ at, deleteMarker: true });
const make = (): Bucket => new Map([
  ['cats/tom.jpg', [data(1), marker(50)]],
  ['cats/twice.jpg', [data(2), marker(51), marker(52)]],
  ['cats/gone-before.jpg', [data(3), marker(10)]],
  ['cats/both.jpg', [data(4), marker(10), marker(53)]],
  ['cats/reuploaded.jpg', [data(5), marker(54), data(60)]],
  ['cats/first.jpg', [data(7), marker(40)]],
  ['dogs/rex.jpg', [data(6), marker(55)]],
  ['old/cats/rex.jpg', [data(8), marker(56)]],
]);
const run = () => { const b = make(); const keys = undelete(b, 'cats/', 40); return { b, keys }; };

test('a deleted key comes back', () => {
  assert.deepEqual(run().b.get('cats/tom.jpg'), [data(1)]);
  assert.deepEqual(run().b.get('cats/first.jpg'), [data(7)], 'the first delete happened at exactly since');
});
test('a key the script deleted twice comes back too', () => {
  assert.deepEqual(run().b.get('cats/twice.jpg'), [data(2)]);
});
test('a delete made on purpose, before the accident, stands', () => {
  const { b } = run();
  assert.deepEqual(b.get('cats/gone-before.jpg'), [data(3), marker(10)]);
  assert.deepEqual(b.get('cats/both.jpg'), [data(4), marker(10)]);
});
test('a newer upload and other prefixes are left alone', () => {
  const { b, keys } = run();
  assert.equal(b.get('cats/reuploaded.jpg')!.length, 3);
  assert.equal(b.get('dogs/rex.jpg')!.length, 2);
  assert.equal(b.get('old/cats/rex.jpg')!.length, 2, 'this key contains cats/ and does not start with it');
  assert.deepEqual(keys, ['cats/both.jpg', 'cats/first.jpg', 'cats/tom.jpg', 'cats/twice.jpg']);
});
```

```ts solution
function undelete(bucket: Bucket, prefix: string, since: number): string[] {
  const changed: string[] = [];
  for (const [key, versions] of bucket) {
    if (!key.startsWith(prefix)) continue;
    const before = versions.length;
    while (versions.length && versions[versions.length - 1].deleteMarker && versions[versions.length - 1].at >= since) versions.pop();
    if (versions.length < before) changed.push(key);
  }
  return changed.sort();
}
```

```ts wrong | Removes every delete marker under the prefix
function undelete(bucket: Bucket, prefix: string, since: number): string[] {
  const changed: string[] = [];
  for (const [key, versions] of bucket) {
    if (!key.startsWith(prefix)) continue;
    const kept = versions.filter((v) => !v.deleteMarker);
    if (kept.length < versions.length) { bucket.set(key, kept); changed.push(key); }
  }
  return changed.sort();
}
```

hint: Look at the last version. While it is a marker from the accident, pop it.
why: A delete in a versioned bucket frees nothing, so recovery is a metadata operation: no bytes move. It works only until a lifecycle rule expires the old versions, so the clock starts at the mistake.
