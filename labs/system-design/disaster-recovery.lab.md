---
title: Bring back a deleted table
minutes: 40
goal: Replay a log to just before a mistake, find the backups a restore needs, and repair a backup plan an attacker could wipe out.
---
Someone ran a `DELETE` with no `WHERE` on production. Every replica copied it within milliseconds. What stands between the photo app and permanent loss is a backup, a log, and whether anyone checked that they work.

## code | replay | Recover to a point in time
see: pitr

Write `recover(base, log, target)`. `base` is the set of row ids in the base backup. The log records every later change, in order, each with a sequence number `seq` that increases by exactly 1, starting at 1. Apply the changes up to and including sequence number `target` and return the ids in ascending order.

If the archive has a **gap** before `target`, you cannot recover to it: throw an error.

```ts setup
type Change =
  | { seq: number; op: 'insert'; id: number }
  | { seq: number; op: 'delete'; id: number }
  | { seq: number; op: 'delete-all' };
```

```ts starter
function recover(base: number[], log: Change[], target: number): number[] {
  return base;
}
```

```ts tests
const log: Change[] = [
  { seq: 1, op: 'insert', id: 4 }, { seq: 2, op: 'delete', id: 2 }, { seq: 3, op: 'insert', id: 5 },
  { seq: 4, op: 'delete-all' }, { seq: 5, op: 'insert', id: 6 },
];
test('recovering to just before the mistake keeps everything up to it', () => {
  assert.deepEqual(recover([1, 2, 3], log, 3), [1, 3, 4, 5]);
});
test('replaying too far repeats the mistake', () => {
  assert.deepEqual(recover([1, 2, 3], log, 5), [6]);
});
test('target 0 is the base backup, and the backup itself is not changed', () => {
  const base = [1, 2, 3];
  recover(base, log, 5);
  assert.deepEqual(base, [1, 2, 3]);
  assert.deepEqual(recover(base, log, 0), [1, 2, 3]);
});
test('ids are sorted as numbers', () => {
  assert.deepEqual(recover([10, 9, 100], log, 1), [4, 9, 10, 100]);
});
test('a gap after the target does no harm', () => {
  assert.deepEqual(recover([1, 2, 3], log.filter((c) => c.seq !== 4), 3), [1, 3, 4, 5], 'everything up to 3 is in the archive');
});
test('a missing segment stops recovery loudly', () => {
  assert.throws(() => recover([1, 2, 3], log.filter((c) => c.seq !== 2), 3));
});
test('a log that ends before the target is a gap too', () => {
  assert.throws(() => recover([1, 2, 3], log.slice(0, 2), 3));
});
```

```ts solution
function recover(base: number[], log: Change[], target: number): number[] {
  const rows = new Set(base);
  let applied = 0;
  for (const change of log) {
    if (applied === target) break;
    if (change.seq !== applied + 1) throw new Error(`gap in the archive after ${applied}`);
    if (change.op === 'insert') rows.add(change.id);
    else if (change.op === 'delete') rows.delete(change.id);
    else rows.clear();
    applied = change.seq;
  }
  if (applied < target) throw new Error(`the archive ends at ${applied}`);
  return [...rows].sort((a, b) => a - b);
}
```

```ts wrong | Skips over a gap and returns data that never existed
function recover(base: number[], log: Change[], target: number): number[] {
  const rows = new Set(base);
  for (const change of log) {
    if (change.seq > target) break;
    if (change.op === 'insert') rows.add(change.id);
    else if (change.op === 'delete') rows.delete(change.id);
    else rows.clear();
  }
  return [...rows].sort((a, b) => a - b);
}
```

```ts wrong | Sorts the ids as text, so 10 comes before 9
function recover(base: number[], log: Change[], target: number): number[] {
  const rows = new Set(base);
  for (let s = 1; s <= target; s++) { const c = log.find((x) => x.seq === s); if (!c) throw new Error(`gap at ${s}`); if (c.op === 'insert') rows.add(c.id); else if (c.op === 'delete') rows.delete(c.id); else rows.clear(); }
  return [...rows].sort();
}
```

```ts wrong | Refuses to recover because of a gap that lies after the target
function recover(base: number[], log: Change[], target: number): number[] {
  log.forEach((c, i) => { if (c.seq !== i + 1) throw new Error('gap'); });
  if (log.length < target) throw new Error('gap');
  const rows = new Set(base);
  for (const c of log) { if (c.seq > target) break; if (c.op === 'insert') rows.add(c.id); else if (c.op === 'delete') rows.delete(c.id); else rows.clear(); }
  return [...rows].sort((a, b) => a - b);
}
```

hint: Keep the number of the last change you applied. The next one must be exactly one more.
why: The archive is part of the backup. Recovery ends at the first missing piece, so a job that archives the log needs monitoring as much as the backup does.

## code | chain | Which backups does the restore need
see: backups

Backups are `full`, `incremental` (changes since the previous backup) or `differential` (changes since the last full one). Write `restoreSet(backups, day)`: the days of the backups you must read, in order, to restore the state at the end of `day`. The list of backups may be in any order.

```ts setup
type Backup = { day: number; kind: 'full' | 'incremental' | 'differential' };
```

```ts starter
function restoreSet(backups: Backup[], day: number): number[] {
  return backups.filter((b) => b.day <= day).map((b) => b.day);
}
```

```ts tests
const week = (kind: Backup['kind']): Backup[] =>
  [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, kind: d === 0 ? 'full' : kind }));
test('incrementals need the whole chain', () => {
  assert.deepEqual(restoreSet(week('incremental'), 4), [0, 1, 2, 3, 4]);
});
test('a differential needs only the full backup and itself', () => {
  assert.deepEqual(restoreSet(week('differential'), 4), [0, 4]);
});
test('a newer full backup starts a new chain', () => {
  const two: Backup[] = [...week('incremental'), { day: 7, kind: 'full' }, { day: 8, kind: 'incremental' }];
  assert.deepEqual(restoreSet(two, 8), [7, 8]);
});
test('after a differential, later incrementals are still needed', () => {
  const mixed: Backup[] = [{ day: 0, kind: 'full' }, { day: 1, kind: 'incremental' }, { day: 2, kind: 'differential' }, { day: 3, kind: 'incremental' }];
  assert.deepEqual(restoreSet(mixed, 3), [0, 2, 3]);
});
test('a differential after a newer full backup needs that one, not the first', () => {
  const two: Backup[] = [{ day: 0, kind: 'full' }, { day: 3, kind: 'incremental' }, { day: 7, kind: 'full' }, { day: 9, kind: 'differential' }];
  assert.deepEqual(restoreSet(two, 9), [7, 9]);
});
test('a differential from before the newer full backup is history', () => {
  const list: Backup[] = [{ day: 0, kind: 'full' }, { day: 3, kind: 'differential' }, { day: 7, kind: 'full' }, { day: 8, kind: 'incremental' }];
  assert.deepEqual(restoreSet(list, 8), [7, 8]);
  assert.deepEqual(restoreSet([...list].reverse(), 8), [7, 8], 'the same list, newest first, as many tools print it');
});
```

```ts solution
function restoreSet(backups: Backup[], day: number): number[] {
  const upTo = backups.filter((b) => b.day <= day).sort((a, b) => a.day - b.day);
  let set: number[] = [];
  let full = 0;
  for (const b of upTo) {
    if (b.kind === 'full') { full = b.day; set = [b.day]; }
    else if (b.kind === 'differential') set = [full, b.day];
    else set.push(b.day);
  }
  return set;
}
```

```ts wrong | Treats a differential like one more link in the chain
function restoreSet(backups: Backup[], day: number): number[] {
  let set: number[] = [];
  for (const b of backups.filter((x) => x.day <= day)) set = b.kind === 'full' ? [b.day] : [...set, b.day];
  return set;
}
```

```ts wrong | Adds the latest differential even if a newer full backup replaced it
function restoreSet(backups: Backup[], day: number): number[] {
  const past = backups.filter((b) => b.day <= day); const full = past.findLastIndex((b) => b.kind === 'full'); const diff = past.findLastIndex((b) => b.kind === 'differential');
  return diff >= 0 ? [past[full].day, past[diff].day, ...past.slice(Math.max(full, diff) + 1).map((b) => b.day)] : past.slice(full).map((b) => b.day);
}
```

```ts wrong | Relies on the list being sorted by day
function restoreSet(backups: Backup[], day: number): number[] {
  const past = backups.filter((b) => b.day <= day); const full = past.findLastIndex((b) => b.kind === 'full'); const diff = past.findLastIndex((b) => b.kind === 'differential');
  return diff > full ? [past[full].day, ...past.slice(diff).map((b) => b.day)] : past.slice(full).map((b) => b.day);
}
```

hint: Walk forward in time. A full backup resets the list, and a differential replaces everything after the full one.
why: One unreadable incremental breaks every restore that follows it in the chain. A short restore set is worth some extra storage.

## number | restore-time | Will it meet the objective
see: restore-time

A 2 TB (2,048 GB) database restores at 80 MB a second, with 1 GB = 1,024 MB. Noticing, deciding, provisioning and verifying take another 45 minutes. The objective is to be back within 2 hours.

field: Hours to copy the data back || 7.28 || 2% || hours
field: Hours until service returns, ignoring log replay || 8.03 || 2% || hours
field: Speed needed to finish within 2 hours, ignoring log replay || 466 || 2% || MB/s

hint: The copy must fit in what is left of the 2 hours after the other 45 minutes.
why: Restore time grows with the data while the objective stays put. When it no longer fits you need a faster path, smaller units to restore, or a standby that is already running.

## text | plan | Make the backups survive an attacker
see: 321

An intruder now has administrator access to the production account. With this plan they can delete everything. Edit the JSON so that the remote copy is separate in **place** (another region), separate in **authority** (another account), cannot be removed for at least 30 days, is proven by a restore at least every 7 days, and raises an alert when a backup is missing. Production may only `write` new backups there.

```json starter
{
  "replica": { "region": "A" },
  "backup": {
    "account": "production",
    "region": "A",
    "productionAccess": "full",
    "lockDays": 0,
    "restoreTestEveryDays": null,
    "alertIfMissing": false
  }
}
```

```ts tests
const b = (JSON.parse(answer) as { backup: Record<string, unknown> }).backup;
test('the copy survives the loss of the region', () => {
  assert.ok(typeof b.region === 'string' && b.region !== '' && b.region !== 'A', 'name a region other than A');
});
test('the copy survives the loss of the production account', () => {
  assert.ok(typeof b.account === 'string' && b.account !== '' && b.account !== 'production', 'two regions under one account are two places and one authority');
});
test('production can add backups but not read, change or delete them', () => {
  assert.equal(b.productionAccess, 'write');
});
test('nobody can delete a backup for 30 days', () => {
  assert.ok(Number(b.lockDays) >= 30, 'an attacker goes for the backups first: lock them');
});
test('a restore is tested at least weekly', () => {
  const days = b.restoreTestEveryDays;
  assert.ok(typeof days === 'number' && days > 0 && days <= 7, 'a backup is not proven until it is restored');
});
test('a backup that never ran raises an alert', () => {
  assert.equal(b.alertIfMissing, true, 'a job that never ran reports no error');
});
```

```json solution
{
  "replica": { "region": "A" },
  "backup": { "account": "backup-vault", "region": "B", "productionAccess": "write", "lockDays": 30, "restoreTestEveryDays": 7, "alertIfMissing": true }
}
```

```json wrong | Moves the copy to another region but keeps it in the production account
{
  "backup": { "account": "production", "region": "B", "productionAccess": "write", "lockDays": 30, "restoreTestEveryDays": 7, "alertIfMissing": true }
}
```

```json wrong | Separates the account but never tests a restore
{
  "backup": { "account": "backup-vault", "region": "B", "productionAccess": "write", "lockDays": 30, "restoreTestEveryDays": null, "alertIfMissing": true }
}
```

```json wrong | Empties the account instead of naming another one
{ "replica": { "region": "A" }, "backup": { "account": "", "region": "B", "productionAccess": "write", "lockDays": 35, "restoreTestEveryDays": 7, "alertIfMissing": true } }
```

hint: A replica is not one of your copies: it receives the same mistakes.
why: At GitLab in 2017 the copy that saved the day was one outside the failed system, taken for another purpose. At UniSuper in 2024 it was backups in object storage and with a different provider.
