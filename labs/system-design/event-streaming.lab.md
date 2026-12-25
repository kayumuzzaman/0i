---
title: Run a log that loses nothing
minutes: 60
goal: Size a topic, write a consumer that survives crashes and poison records, share partitions while moving as few as possible, and decide when a record is safe.
---
A log keeps every record and lets each reader keep a number. That sounds as if nothing could get lost. In this lab, records are lost by a commit in the wrong place, by an acknowledgment that came too early, and by a consumer that counts instead of looking.

You will write the small pieces of code that prevent each of these.

## number | size | Size the topic before you create it
see: sizing

The photo app records every view: 20,000 records a second at the peak, 500 bytes each. Take the peak as the constant rate. Keep them for 3 days with 3 replicas. One consumer handles 800 records a second. Use 1 TB = 10¹² bytes.

Later, somebody raises the partition count of another topic from 12 to 18. The key's partition is `hash(key) % count`.

field: Incoming data || 10 || 1% || MB/s
field: Disk for the whole topic || 7.776 || 2% || TB
field: Partitions, at least || 25 || 0 || partitions
field: Keys whose partition changes from 12 to 18 || 66.67 || 1% || %

hint: Disk is bytes per second × 86,400 × days × replicas.
hint: A key stays only if both remainders are equal. The remainders of 12 and 18 repeat together every 36 numbers. For how many of the 36 are they equal?
why: Two keys in three move, although only a third of the partitions are new. For those keys, old records and new records now lie in different partitions, and their order is gone. That is why you choose a count with room to grow: here 36 or 48, and not 25.

## code | consume | Process, commit, and get past a poison record
see: offsets

Write `consume(log, deadLetters, handle)`. It reads one partition from the group's committed offset to the end. After a crash it is simply called again.

- `log.committed` is the offset to start from. `log.read(from, max)` returns up to `max` records whose offset is `from` or higher, and an empty list at the end.
- `handle(record)` does the work and returns `false` if it failed. Try a record up to 3 times in a row. After the third failure, call `deadLetters.send(record)` and carry on with the next one.
- `log.commit(offset)` stores the next offset to read. It is slow, so read 50 records at a time and commit once for each batch.

This topic is compacted, so offsets have gaps: after offset 7 the next record may have offset 12.

```ts setup
class Crash extends Error {}
class Machine {
  step = 0;
  constructor(public crashAt = 0) {}
  tick(what: string) { this.step += 1; if (this.step === this.crashAt) throw new Crash(what); }
}
interface LogRecord { offset: number; key: string; value: string }
class PartitionLog {
  committed = 0;
  commits = 0;
  constructor(private records: LogRecord[], private machine: Machine) {}
  read(from: number, max: number): LogRecord[] { this.machine.tick(`before reading from ${from}`); return this.records.filter((r) => r.offset >= from).slice(0, max); }
  commit(offset: number) {
    this.machine.tick(`before committing ${offset}`);
    this.committed = offset; this.commits += 1;
    this.machine.tick(`after committing ${offset}`);
  }
}
class DeadLetters {
  sent: number[] = [];
  constructor(private machine: Machine) {}
  send(record: LogRecord) { this.machine.tick(`before dead-lettering ${record.offset}`); this.sent.push(record.offset); this.machine.tick(`after dead-lettering ${record.offset}`); }
}
```

```ts starter
function consume(log: PartitionLog, deadLetters: DeadLetters, handle: (r: LogRecord) => boolean) {
  let batch = log.read(log.committed, 50);
  while (batch.length > 0) {
    log.commit(log.committed + batch.length);
    for (const record of batch) handle(record);
    batch = log.read(log.committed, 50);
  }
}
```

```ts tests
/** 120 records. With gaps, two of every three offsets were removed by compaction. */
const make = (crashAt = 0, gap = 1) => {
  const machine = new Machine(crashAt);
  const records = Array.from({ length: 120 }, (_, i) => ({ offset: i * gap, key: `k${i}`, value: `v${i}` }));
  const done: number[] = []; const tries = new Map<number, number>();
  /** `fails` says how often a record fails before it works. */
  const run = (fails: Record<number, number> = {}) => {
    const log = new PartitionLog(records, machine); const dead = new DeadLetters(machine);
    const handle = (r: LogRecord) => {
      machine.tick(`before handling ${r.offset}`);
      const n = (tries.get(r.offset) ?? 0) + 1; tries.set(r.offset, n);
      const ok = n > (fails[r.offset] ?? 0);
      if (ok) done.push(r.offset);
      machine.tick(`after handling ${r.offset}`);
      return ok;
    };
    let where = 'no crash';
    try { consume(log, dead, handle); } catch (e) { if (!(e instanceof Crash)) throw e; where = `crash ${e.message}`; machine.crashAt = 0; consume(log, dead, handle); }
    return { log, dead, done, tries, where };
  };
  return { records, run };
};
test('every record is handled once, in order, when nothing goes wrong', () => {
  const { records, run } = make();
  const { done, log } = run();
  assert.deepEqual(done, records.map((r) => r.offset));
  assert.equal(log.committed, 120, 'committed offset at the end');
  assert.ok(log.commits <= 3, `${log.commits} commits for three batches`);
});
test('gaps in the offsets lose nothing and repeat nothing', () => {
  const { records, run } = make(0, 3);
  assert.deepEqual(run().done, records.map((r) => r.offset));
});
test('a crash anywhere loses no record', () => {
  for (let at = 1; at <= 260; at += 1) {
    const { records, run } = make(at, 3);
    const { done, where } = run();
    const missing = records.filter((r) => !done.includes(r.offset)).map((r) => r.offset);
    assert.equal(missing.length, 0, `${where}: offsets that were never handled: ${missing.slice(0, 5).join(', ')}`);
    assert.ok(done.length - 120 <= 50, `${where}: ${done.length - 120} records were handled twice, more than one batch`);
  }
});
test('a poison record goes to the dead letters after 3 tries, and the rest continues', () => {
  const { run } = make();
  const { dead, done, tries, log } = run({ 60: Infinity });
  assert.deepEqual(dead.sent, [60]);
  assert.equal(tries.get(60), 3, 'tries for the poison record');
  assert.equal(done.length, 119, 'other records handled');
  assert.equal(log.committed, 120, 'committed offset at the end');
});
test('a record that works at the third try is not dead-lettered, and keeps its place', () => {
  const { records, run } = make();
  const { dead, done } = run({ 10: 2 });
  assert.deepEqual(dead.sent, []);
  assert.deepEqual(done, records.map((r) => r.offset), 'record 11 must wait for record 10: try three times in a row, or the order inside the partition is lost');
});
test('a crash anywhere loses no poison record either', () => {
  for (let at = 1; at <= 260; at += 1) {
    const { dead, where } = make(at).run({ 60: Infinity });
    assert.ok(dead.sent.includes(60), `${where}: record 60 was never handled and is not in the dead letters`);
  }
});
```

```ts solution
function consume(log: PartitionLog, deadLetters: DeadLetters, handle: (r: LogRecord) => boolean) {
  let batch = log.read(log.committed, 50);
  while (batch.length > 0) {
    for (const record of batch) {
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt += 1) ok = handle(record);
      if (!ok) deadLetters.send(record);
    }
    log.commit(batch[batch.length - 1].offset + 1);
    batch = log.read(log.committed, 50);
  }
}
```

```ts wrong | Commits before the work is done
function consume(log: PartitionLog, deadLetters: DeadLetters, handle: (r: LogRecord) => boolean) {
  for (let batch = log.read(log.committed, 50); batch.length > 0; batch = log.read(log.committed, 50)) {
    log.commit(batch[batch.length - 1].offset + 1);
    for (const record of batch) if (!handle(record) && !handle(record) && !handle(record)) deadLetters.send(record);
  }
}
```

```ts wrong | Counts records to find the next offset
function consume(log: PartitionLog, deadLetters: DeadLetters, handle: (r: LogRecord) => boolean) {
  for (let batch = log.read(log.committed, 50); batch.length > 0; batch = log.read(log.committed, 50)) {
    for (const record of batch) if (!handle(record) && !handle(record) && !handle(record)) deadLetters.send(record);
    log.commit(log.committed + batch.length);
  }
}
```

```ts wrong | Skips a failed record without a trace
function consume(log: PartitionLog, deadLetters: DeadLetters, handle: (r: LogRecord) => boolean) {
  for (let batch = log.read(log.committed, 50); batch.length > 0; batch = log.read(log.committed, 50)) {
    for (const record of batch) if (!handle(record)) handle(record);
    log.commit(batch[batch.length - 1].offset + 1);
  }
}
```

```ts wrong | Sends the dead letters after the commit, so a crash in between loses them
function consume(log: PartitionLog, deadLetters: DeadLetters, handle: (r: LogRecord) => boolean) {
  for (;;) {
    const batch = log.read(log.committed, 50); if (!batch.length) return; const poison: LogRecord[] = [];
    for (const r of batch) { let ok = false; for (let i = 0; i < 3 && !ok; i++) ok = handle(r); if (!ok) poison.push(r); }
    log.commit(batch[batch.length - 1].offset + 1); for (const r of poison) deadLetters.send(r);
  }
}
```

```ts wrong | Tries failed records again at the end of the batch, out of order
function consume(log: PartitionLog, deadLetters: DeadLetters, handle: (r: LogRecord) => boolean) {
  for (;;) {
    const batch = log.read(log.committed, 50); if (!batch.length) return;
    let todo = batch; for (let i = 0; i < 3; i++) todo = todo.filter((r) => !handle(r));
    for (const r of todo) deadLetters.send(r);
    log.commit(batch[batch.length - 1].offset + 1);
  }
}
```

hint: The order is: handle all records of the batch, then commit, then read the next batch.
hint: The next offset is the offset of the last record plus one. Do not calculate it from how many records you got.
why: After a crash, up to one batch is handled again. That is the price of committing rarely, and the reason why the work itself must be repeatable. A larger batch means fewer commits and more repeats: you choose the balance.

## code | assign | Share the partitions and move as few as possible
see: consumers

A member joined or left the group. Write `assign(partitions, members, before)`. It returns a `Map` from each member to its list of partition numbers.

- Partitions are numbered from 0 to `partitions - 1`, and each goes to exactly one member.
- The numbers of partitions per member differ by at most one. With more members than partitions, some get an empty list.
- `before` is the old assignment, which may include members that have left. A partition that changes owner has to stop and start again, so move only as many as the first two rules require.

```ts starter
function assign(partitions: number, members: string[], before: Map<string, number[]>): Map<string, number[]> {
  const out = new Map<string, number[]>(members.map((m) => [m, []]));
  for (let p = 0; p < partitions; p += 1) out.get(members[p % members.length])!.push(p);
  return out;
}
```

```ts tests
const none = new Map<string, number[]>();
const sizes = (a: Map<string, number[]>) => [...a.values()].map((list) => list.length).sort((x, y) => x - y);
const check = (partitions: number, members: string[], before: Map<string, number[]>, label: string) => {
  const after = assign(partitions, members, before);
  assert.deepEqual([...after.keys()].sort(), [...members].sort(), `${label}: members in the result`);
  assert.deepEqual([...after.values()].flat().sort((a, b) => a - b), Array.from({ length: partitions }, (_, i) => i), `${label}: every partition exactly once`);
  const s = sizes(after);
  assert.ok(s[s.length - 1] - s[0] <= 1, `${label}: partitions per member: ${s.join(', ')}`);
  return after;
};
/** Partitions that stayed with a member that is still there. */
const kept = (before: Map<string, number[]>, after: Map<string, number[]>) => [...after].reduce((n, [m, list]) => n + list.filter((p) => before.get(m)?.includes(p)).length, 0);
test('a new group shares four partitions evenly', () => { assert.deepEqual(sizes(check(4, ['c1', 'c2'], none, 'new group')), [2, 2]); });
test('a third consumer joins, and only one partition moves', () => {
  const before = new Map([['c1', [0, 1]], ['c2', [2, 3]]]);
  const after = check(4, ['c1', 'c2', 'c3'], before, 'third joins');
  assert.equal(kept(before, after), 3, 'partitions that stay where they are, out of 4');
});
test('a member leaves, and only its partitions move', () => {
  const before = new Map([['c1', [0, 1, 2, 3]], ['c2', [4, 5, 6, 7]], ['c3', [8, 9, 10, 11]]]);
  const after = check(12, ['c1', 'c3'], before, 'c2 left');
  assert.equal(kept(before, after), 8, 'partitions that stay where they are, out of 8 that could');
});
test('a fifth consumer on four partitions gets nothing, and nothing moves', () => {
  const before = new Map([['c1', [0]], ['c2', [1]], ['c3', [2]], ['c4', [3]]]);
  const after = check(4, ['c5', 'c1', 'c2', 'c3', 'c4'], before, 'fifth joins');
  assert.equal(kept(before, after), 4);
  assert.deepEqual(after.get('c5'), []);
});
test('an uneven share stays where it is', () => {
  const before = new Map([['c1', [0, 1, 2]], ['c2', [3, 4, 5, 6]]]);
  assert.equal(kept(before, check(7, ['c1', 'c2'], before, 'nobody changed')), 7, 'nobody joined or left, so nothing may move');
});
test('many joins and departures in a row stay even and cheap', () => {
  const random = seeded(2);
  let members = ['m0', 'm1']; let now = check(24, members, none, 'start');
  for (let i = 2; i < 60; i += 1) {
    members = members.length > 2 && random() < 0.45 ? members.filter((_, j) => j !== Math.floor(random() * 100) % members.length) : [...members, `m${i}`];
    const next = check(24, members, now, `change ${i}`);
    const small = Math.floor(24 / members.length); const large = 24 % members.length;
    const had = members.map((m) => now.get(m)?.length ?? 0).sort((a, b) => b - a);
    const best = had.reduce((n, h, j) => n + Math.min(h, small + (j < large ? 1 : 0)), 0);
    assert.equal(kept(now, next), best, `change ${i}, now ${members.length} members: partitions that stay, and the most that could`);
    now = next;
  }
});
```

```ts solution
function assign(partitions: number, members: string[], before: Map<string, number[]>): Map<string, number[]> {
  const small = Math.floor(partitions / members.length);
  const larger = partitions % members.length; // this many members get one more
  const byLoad = [...members].sort((a, b) => (before.get(b)?.length ?? 0) - (before.get(a)?.length ?? 0));
  const quota = (i: number) => small + (i < larger ? 1 : 0);
  const out = new Map<string, number[]>();
  byLoad.forEach((m, i) => out.set(m, (before.get(m) ?? []).slice(0, quota(i))));
  const taken = new Set([...out.values()].flat());
  const free = Array.from({ length: partitions }, (_, p) => p).filter((p) => !taken.has(p));
  byLoad.forEach((m, i) => {
    const mine = out.get(m)!;
    while (mine.length < quota(i)) mine.push(free.pop()!);
  });
  return out;
}
```

```ts wrong | Keeps everything and gives the newcomers what is left over
function assign(partitions: number, members: string[], before: Map<string, number[]>): Map<string, number[]> {
  const out = new Map<string, number[]>(members.map((m) => [m, [...(before.get(m) ?? [])]]));
  const taken = new Set([...out.values()].flat());
  for (let p = 0; p < partitions; p += 1) {
    if (taken.has(p)) continue;
    [...out.values()].reduce((a, b) => (b.length < a.length ? b : a)).push(p);
  }
  return out;
}
```

```ts wrong | Gives the extra partition to whoever is named first, not to whoever has it
function assign(partitions: number, members: string[], before: Map<string, number[]>): Map<string, number[]> {
  const small = Math.floor(partitions / members.length); const larger = partitions % members.length;
  const quota = (i: number) => small + (i < larger ? 1 : 0);
  const out = new Map<string, number[]>(members.map((m, i) => [m, (before.get(m) ?? []).slice(0, quota(i))]));
  const taken = new Set([...out.values()].flat());
  const free = Array.from({ length: partitions }, (_, p) => p).filter((p) => !taken.has(p));
  members.forEach((m, i) => { const mine = out.get(m)!; while (mine.length < quota(i)) mine.push(free.pop()!); });
  return out;
}
```

hint: Work out how many partitions each member may have first. Everyone gets `floor(partitions / members)`, and the remainder goes one each to some of them.
hint: Which members should get the larger share? The ones that hold the most already, because then nothing has to be taken from them.
hint: Let every member keep what fits its share. Then hand out the partitions that nobody holds.
why: The starter is balanced as well, but when one consumer joins or leaves it reshuffles nearly everything, and all of those partitions stop and start for nothing. Your version moves only what balance requires. No assignment can help the fifth consumer: with four partitions it stays idle, whatever you write.

## code | in-sync | Decide when a record is safe
see: replication

Write the bookkeeping of a partition leader. Positions are counts: a replica at position 6 has the records 0 to 5. At the start all followers are in sync, and the leader itself always is.

- `append()` stores a record on the leader and returns its offset. It returns `null`, and stores nothing, if fewer than `minInSync` replicas are in sync, counting the leader.
- `fetched(follower, position)` reports how far a follower has copied. A follower that was dropped is in sync again once it has everything the leader has.
- `drop(follower)` removes a follower from the in-sync set because it is too slow.
- `highWatermark()` returns how many records are on **every** in-sync replica. Consumers may read those.
- `acknowledged(offset)` tells whether an `acks=all` producer may hear "done": the record is below the high watermark, and at least `minInSync` replicas are in sync.

```ts starter
class PartitionLeader {
  private end = 0;
  constructor(private followers: string[], private minInSync: number) {}

  append(): number | null {
    this.end += 1;
    return this.end - 1;
  }
  fetched(follower: string, position: number) {}
  drop(follower: string) {}
  highWatermark(): number {
    return this.end;
  }
  acknowledged(offset: number): boolean {
    return offset < this.end;
  }
}
```

```ts tests
const withRecords = (n: number, min = 2) => { const p = new PartitionLeader(['b2', 'b3'], min); for (let i = 0; i < n; i += 1) p.append(); return p; };
test('in the chapter’s figure, records 0 to 5 are committed', () => {
  const p = withRecords(8);
  p.fetched('b2', 7); p.fetched('b3', 6);
  assert.equal(p.highWatermark(), 6);
  assert.deepEqual([p.acknowledged(5), p.acknowledged(6)], [true, false], 'offsets 5 and 6');
});
test('a slow follower that is dropped no longer holds the others back', () => {
  const p = withRecords(8);
  p.fetched('b2', 8); p.fetched('b3', 2);
  assert.equal(p.highWatermark(), 2);
  p.drop('b3');
  assert.equal(p.highWatermark(), 8);
});
test('with the leader alone in sync, writes are refused and nothing is acknowledged', () => {
  const p = withRecords(3);
  p.fetched('b2', 2); p.fetched('b3', 2);
  p.drop('b2'); p.drop('b3');
  assert.equal(p.append(), null, 'append with one replica in sync, when two are required');
  assert.equal(p.acknowledged(2), false, 'record 2 exists on the leader only');
});
test('a refused record is not stored', () => {
  const p = withRecords(1);
  p.drop('b2'); p.drop('b3');
  p.append(); p.append();
  p.fetched('b2', 1);
  assert.equal(p.append(), 1, 'the offset of the next record after two refusals');
});
test('a follower on its way back counts only when it has caught up', () => {
  const p = withRecords(8);
  p.fetched('b2', 8); p.fetched('b3', 2); p.drop('b3');
  p.fetched('b3', 5);
  assert.equal(p.highWatermark(), 8, 'the high watermark must not go back while b3 is copying');
  p.fetched('b3', 8); p.append();
  assert.equal(p.highWatermark(), 8, 'b3 is in sync again, so record 8 must wait for it as well');
});
test('in 20,000 random events, every acknowledged record is on two replicas', () => {
  const random = seeded(8);
  const p = new PartitionLeader(['b2', 'b3'], 2);
  const at: Record<string, number> = { b2: 0, b3: 0 };
  let end = 0;
  for (let i = 0; i < 20000; i += 1) {
    const f = random() < 0.5 ? 'b2' : 'b3';
    const roll = random();
    if (roll < 0.45) { if (p.append() !== null) end += 1; } else if (roll < 0.95) { at[f] = Math.min(end, at[f] + Math.ceil(random() * 3)); p.fetched(f, at[f]); } else p.drop(f);
    const safe = Math.max(at.b2, at.b3); // records on the leader and at least one follower
    if (end > safe) assert.equal(p.acknowledged(safe), false, `event ${i}: record ${safe} is on the leader only, and the producer was told it is safe`);
  }
  assert.ok(end > 1000, `only ${end} records were accepted: a follower that caught up must count again`);
});
test('one follower and the leader are two replicas, and a follower that has not reported has nothing', () => {
  const p = new PartitionLeader(['b2'], 2);
  p.append();
  assert.equal(p.highWatermark(), 0, 'b2 has not fetched anything yet');
  p.fetched('b2', 1);
  assert.equal(p.acknowledged(0), true, 'the leader counts as a replica');
});
```

```ts solution
class PartitionLeader {
  private end = 0;
  private positions = new Map<string, number>();
  private inSync: Set<string>;
  constructor(followers: string[], private minInSync: number) {
    this.inSync = new Set(followers);
  }

  append(): number | null {
    if (this.inSync.size + 1 < this.minInSync) return null;
    this.end += 1;
    return this.end - 1;
  }
  fetched(follower: string, position: number) {
    this.positions.set(follower, position);
    if (position >= this.end) this.inSync.add(follower);
  }
  drop(follower: string) {
    this.inSync.delete(follower);
  }
  highWatermark(): number {
    return Math.min(this.end, ...[...this.inSync].map((f) => this.positions.get(f) ?? 0));
  }
  acknowledged(offset: number): boolean {
    return offset < this.highWatermark() && this.inSync.size + 1 >= this.minInSync;
  }
}
```

```ts wrong | Acknowledges with the leader alone, as acks=all does without a minimum
class PartitionLeader {
  private end = 0;
  private positions = new Map<string, number>();
  private inSync: Set<string>;
  constructor(followers: string[], private minInSync: number) { this.inSync = new Set(followers); }
  append(): number | null { this.end += 1; return this.end - 1; }
  fetched(follower: string, position: number) { this.positions.set(follower, position); if (position >= this.end) this.inSync.add(follower); }
  drop(follower: string) { this.inSync.delete(follower); }
  highWatermark(): number { return Math.min(this.end, ...[...this.inSync].map((f) => this.positions.get(f) ?? 0)); }
  acknowledged(offset: number): boolean { return offset < this.highWatermark(); }
}
```

```ts wrong | Lets a dropped follower back in as soon as it copies anything
class PartitionLeader {
  private end = 0;
  private positions = new Map<string, number>();
  private inSync: Set<string>;
  constructor(followers: string[], private minInSync: number) { this.inSync = new Set(followers); }
  append(): number | null { if (this.inSync.size + 1 < this.minInSync) return null; this.end += 1; return this.end - 1; }
  fetched(follower: string, position: number) { this.positions.set(follower, position); this.inSync.add(follower); }
  drop(follower: string) { this.inSync.delete(follower); }
  highWatermark(): number { return Math.min(this.end, ...[...this.inSync].map((f) => this.positions.get(f) ?? 0)); }
  acknowledged(offset: number): boolean { return offset < this.highWatermark() && this.inSync.size + 1 >= this.minInSync; }
}
```

hint: You need three things: the leader's end, the last known position of each follower, and a set of the followers that are in sync.
hint: The high watermark is the smallest position in the in-sync set, and the leader's own end belongs to that set.
hint: Dropping a follower changes only the set. Remember its position, because it will come back.
why: Look at what each rule protects. The high watermark protects readers from a record that a failover would take back. The minimum protects writers from an in-sync set that has shrunk to one. The chapter's question about lost records with `acks=all` is answered by the third test: without the minimum, that write would have been called safe.
