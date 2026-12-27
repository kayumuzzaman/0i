---
title: Write the coordinator of a Dynamo-style store
minutes: 40
goal: Size the cluster, route writes around failed nodes with hints, merge replica answers and repair the stale ones, and keep deleted keys deleted.
---
The store takes writes while nodes are failing, which means somebody has to decide where a write goes, what a read returns, and when a delete may be forgotten. In this lab that somebody is you.

## number | size | Size a bigger cluster
see: estimates

The store grows to **200 TB** of data before copies, three copies of everything, on nodes that hold **4 TB** each. The peak is **2 million** operations a second, half of them reads. A coordinator sends every read and every write to all three replicas.

field: Nodes needed for the data || 150 || 0 || nodes
field: Operations a second on each node at peak || 40000 || 1% || ops/s

hint: Nodes come from the stored bytes, copies included.
hint: Each client operation becomes three node operations.
why: Disk decides the number of nodes. Sending to all three and waiting for two costs three node operations per request and buys a 99th percentile that hides one slow replica.

## code | preference | Pick the nodes for a write
see: quorums

`ring` lists the nodes in clockwise order, starting at the key's position. The first `n` are the key's **home** replicas. Write `targets(ring, n, down)`, which returns where a sloppy quorum sends the write:

- every home replica that is up, as `{ node }`;
- for each home replica that is down, the next node after the home replicas that is up and not already used, as `{ node, hintFor }`.

If there are no spare nodes left, leave that copy out. Order does not matter.

There is no starter code: write it from the rules above. The checks call `targets`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Target = { node: string; hintFor?: string };
```

```ts starter
// There is no starter code. Write targets(ring: string[], n: number, down: Set<string>): Target[].
```

```ts tests
const ring = ['B', 'C', 'D', 'E', 'F', 'G'];
const show = (ts: Target[]) => ts.map((t) => (t.hintFor ? `${t.node} for ${t.hintFor}` : t.node)).sort();

test('with everything up, the three home replicas', () => {
  assert.deepEqual(show(targets(ring, 3, new Set())), ['B', 'C', 'D']);
});
test('a node that is down is replaced, with a hint naming it', () => {
  assert.deepEqual(show(targets(ring, 3, new Set(['D']))), ['B', 'C', 'E for D']);
});
test('two nodes down get two different stand-ins', () => {
  assert.deepEqual(show(targets(ring, 3, new Set(['B', 'C']))), ['D', 'E for B', 'F for C']);
});
test('a stand-in that is down is skipped', () => {
  assert.deepEqual(show(targets(ring, 3, new Set(['D', 'E']))), ['B', 'C', 'F for D']);
});
test('with no spare left, fewer copies are written', () => {
  assert.deepEqual(show(targets(['A', 'B', 'C'], 3, new Set(['C']))), ['A', 'B']);
});
```

```ts solution
function targets(ring: string[], n: number, down: Set<string>): Target[] {
  const spares = ring.slice(n).filter((node) => !down.has(node));
  const out: Target[] = [];
  for (const home of ring.slice(0, n)) {
    if (!down.has(home)) out.push({ node: home });
    else {
      const spare = spares.shift();
      if (spare) out.push({ node: spare, hintFor: home });
    }
  }
  return out;
}
```

```ts wrong | Gives every missing replica the same stand-in
function targets(ring: string[], n: number, down: Set<string>): Target[] {
  const spare = ring.slice(n).find((node) => !down.has(node));
  const out: Target[] = [];
  for (const home of ring.slice(0, n)) {
    if (!down.has(home)) out.push({ node: home });
    else if (spare) out.push({ node: spare, hintFor: home });
  }
  return out;
}
```

```ts wrong | Sends to the home replicas even when they are down
function targets(ring: string[], n: number, down: Set<string>): Target[] {
  return ring.slice(0, n).map((node) => ({ node }));
}
```

hint: Make a list of healthy spares first, and take one from the front each time you need it.
why: The write is accepted with two of its three homes unreachable, and each hint records who is owed the data. The price is that a read of the home replicas may miss it until the hint arrives.

## code | reconcile | Merge the replies to a read
see: conflicts

Replicas answer a read with a value and its version vector. Version `a` **replaces** `b` if every counter in `b` is matched or exceeded in `a` and the two are not equal.

Write `reconcile(replies)` returning:

- `values`: the values that no other reply replaces, each version once (these are the siblings);
- `context`: the merged vector, holding the highest count seen for each writer;
- `repair`: the names of replicas that are missing at least one of the surviving versions, sorted.

```ts setup
type Vector = Record<string, number>;
type Reply = { replica: string; versions: { value: string; vv: Vector }[] };
type Read = { values: string[]; context: Vector; repair: string[] };
```

```ts starter
function reconcile(replies: Reply[]): Read {
  // Takes whatever the first replica said.
  const first = replies[0].versions;
  return { values: first.map((v) => v.value), context: first[0]?.vv ?? {}, repair: [] };
}
```

```ts tests
const v = (value: string, vv: Vector) => ({ value, vv });
const sorted = (r: Read) => ({ ...r, values: [...r.values].sort() });

test('a newer version replaces an older one, and the old replica is repaired', () => {
  const r = reconcile([
    { replica: 'D', versions: [v('socks', { a: 1 })] },
    { replica: 'B', versions: [v('socks tea', { a: 2 })] },
  ]);
  assert.deepEqual(r, { values: ['socks tea'], context: { a: 2 }, repair: ['D'] });
});
test('concurrent writes are both kept, and both replicas need the other one', () => {
  const r = sorted(reconcile([
    { replica: 'B', versions: [v('tea', { a: 1, b: 1 })] },
    { replica: 'C', versions: [v('pens', { a: 2 })] },
  ]));
  assert.deepEqual(r, { values: ['pens', 'tea'], context: { a: 2, b: 1 }, repair: ['B', 'C'] });
});
test('replicas that agree give one value and no repair', () => {
  const same = [v('socks', { a: 1, b: 3 })];
  const r = reconcile([{ replica: 'B', versions: same }, { replica: 'C', versions: [v('socks', { b: 3, a: 1 })] }]);
  assert.deepEqual(r, { values: ['socks'], context: { a: 1, b: 3 }, repair: [] });
});
test('a replica that already holds both siblings needs nothing', () => {
  const r = reconcile([
    { replica: 'B', versions: [v('tea', { b: 1 }), v('pens', { a: 1 })] },
    { replica: 'C', versions: [v('pens', { a: 1 })] },
  ]);
  assert.deepEqual(r.repair, ['C']);
});
test('two concurrent writes of the same value are still two versions', () => {
  const read = reconcile([
    { replica: 'A', versions: [{ value: 'tea', vv: { a: 1 } }] },
    { replica: 'B', versions: [{ value: 'tea', vv: { b: 1 } }] },
  ]);
  assert.deepEqual(read.values, ['tea', 'tea'], 'a version is told apart by its vector, not by its value');
  assert.deepEqual(read.repair, ['A', 'B']);
});
```

```ts solution
function reconcile(replies: Reply[]): Read {
  const covers = (a: Vector, b: Vector) => Object.entries(b).every(([w, n]) => (a[w] ?? 0) >= n);
  const same = (a: Vector, b: Vector) => covers(a, b) && covers(b, a);
  const all = replies.flatMap((r) => r.versions);
  const live = all.filter(
    (x, i) => !all.some((y) => covers(y.vv, x.vv) && !same(y.vv, x.vv)) && all.findIndex((y) => same(y.vv, x.vv)) === i,
  );
  const context: Vector = {};
  for (const x of all) for (const [w, n] of Object.entries(x.vv)) context[w] = Math.max(context[w] ?? 0, n);
  const repair = replies
    .filter((r) => live.some((x) => !r.versions.some((y) => same(x.vv, y.vv))))
    .map((r) => r.replica)
    .sort();
  return { values: live.map((x) => x.value), context, repair };
}
```

```ts wrong | Keeps only the version with the largest total, which is last write wins in disguise
function reconcile(replies: Reply[]): Read {
  const total = (vv: Vector) => Object.values(vv).reduce((a, b) => a + b, 0);
  const all = replies.flatMap((r) => r.versions);
  const best = all.reduce((a, b) => (total(b.vv) > total(a.vv) ? b : a));
  const context: Vector = {};
  for (const x of all) for (const [w, n] of Object.entries(x.vv)) context[w] = Math.max(context[w] ?? 0, n);
  const repair = replies.filter((r) => !r.versions.some((y) => y.value === best.value)).map((r) => r.replica).sort();
  return { values: [best.value], context, repair };
}
```

```ts wrong | Tells versions apart by their value
function reconcile(replies: Reply[]): Read {
  const covers = (a: Vector, b: Vector) => Object.entries(b).every(([k, n]) => (a[k] ?? 0) >= n);
  const all = replies.flatMap((r) => r.versions);
  const keep: Reply['versions'] = [];
  for (const v of all) {
    if (all.some((o) => covers(o.vv, v.vv) && !covers(v.vv, o.vv))) continue;
    if (!keep.some((k) => k.value === v.value)) keep.push(v);
  }
  const context: Vector = {};
  for (const v of all) for (const [k, n] of Object.entries(v.vv)) context[k] = Math.max(context[k] ?? 0, n);
  const repair = replies.filter((r) => keep.some((k) => !r.versions.some((v) => v.value === k.value))).map((r) => r.replica).sort();
  return { values: keep.map((k) => k.value), context, repair };
}
```

hint: Write one helper, `covers(a, b)`. Equal means each covers the other; replaces means covers and not equal.
hint: Gather every version from every reply, then filter out the replaced ones and the duplicates.
why: Two vectors where neither covers the other are two writes that did not see each other. Keeping both is what saved all 1,000 cart items where last write wins kept 630.

## code | tombstones | Keep deleted keys deleted
see: repair

Each copy maps a key to a record with a version number. A delete is a record with `deleted: true`, the tombstone. Write two functions:

- `repair(a, b)` makes the two copies equal: for each key in either, both get the record with the higher version.
- `purge(copy, now, keepFor, lastRepair)` removes a tombstone only if it is older than `keepFor` **and** the key range was repaired after the delete happened (`lastRepair > deletedAt`).

```ts setup
type Rec = { version: number; value?: string; deleted?: boolean; deletedAt?: number };
type Copy = Map<string, Rec>;
```

```ts starter
function repair(a: Copy, b: Copy) {
  for (const [key, rec] of a) if (!b.has(key)) b.set(key, rec);
  for (const [key, rec] of b) if (!a.has(key)) a.set(key, rec);
}

function purge(copy: Copy, now: number, keepFor: number, lastRepair: number) {
  for (const [key, rec] of copy) if (rec.deleted) copy.delete(key);
}
```

```ts tests
const live: Rec = { version: 1, value: 'socks' };
const dead: Rec = { version: 2, deleted: true, deletedAt: 100 };

test('repair carries the delete to the copy that missed it', () => {
  const a: Copy = new Map([['k', dead]]);
  const b: Copy = new Map([['k', live]]);
  repair(a, b);
  assert.equal(b.get('k')?.deleted, true);
  assert.equal(a.get('k')?.deleted, true);
});
test('repair also copies keys one side never saw', () => {
  const a: Copy = new Map([['x', live]]);
  const b: Copy = new Map([['y', live]]);
  repair(a, b);
  assert.deepEqual([...a.keys()].sort(), ['x', 'y']);
  assert.deepEqual([...b.keys()].sort(), ['x', 'y']);
});
test('an old, repaired tombstone is removed and live keys stay', () => {
  const a: Copy = new Map([['k', dead], ['x', live]]);
  purge(a, 1000, 500, 300);
  assert.deepEqual([...a.keys()], ['x']);
});
test('a young tombstone stays', () => {
  const a: Copy = new Map([['k', dead]]);
  purge(a, 400, 500, 300);
  assert.equal(a.size, 1);
});
test('however old, a tombstone stays until a repair has run since the delete', () => {
  const a: Copy = new Map([['k', dead]]);
  const b: Copy = new Map([['k', live]]); // b missed the delete
  purge(a, 100_000, 500, 50);
  repair(a, b);
  assert.equal(a.get('k')?.deleted, true, 'the deleted value came back from the other copy');
});
test('repair works in both directions', () => {
  const a: Copy = new Map([['k', live]]);
  const b: Copy = new Map([['k', dead]]);
  repair(a, b);
  assert.equal(a.get('k')?.deleted, true, 'the newer record was in the second copy');
  assert.equal(b.get('k')?.deleted, true);
});
```

```ts solution
function repair(a: Copy, b: Copy) {
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key);
    const y = b.get(key);
    const newest = !y || (x && x.version >= y.version) ? x! : y;
    a.set(key, newest);
    b.set(key, newest);
  }
}

function purge(copy: Copy, now: number, keepFor: number, lastRepair: number) {
  for (const [key, rec] of copy) {
    if (rec.deleted && now - rec.deletedAt! > keepFor && lastRepair > rec.deletedAt!) copy.delete(key);
  }
}
```

```ts wrong | Purges by age alone, trusting that repair has run
function repair(a: Copy, b: Copy) {
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key);
    const y = b.get(key);
    const newest = !y || (x && x.version >= y.version) ? x! : y;
    a.set(key, newest);
    b.set(key, newest);
  }
}
function purge(copy: Copy, now: number, keepFor: number, lastRepair: number) {
  for (const [key, rec] of copy) if (rec.deleted && now - rec.deletedAt! > keepFor) copy.delete(key);
}
```

hint: Take the union of both sets of keys, then pick the record with the higher version for each.
why: A copy that missed a delete looks exactly like a copy holding data the others lack. Only the tombstone tells them apart, so it may go only after every copy has had the chance to see it.
