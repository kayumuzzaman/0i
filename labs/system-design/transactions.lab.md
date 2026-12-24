---
title: Win every race
minutes: 50
goal: Break two requests by choosing who runs when, then write versions that survive every possible order, with atomic updates, ordered locks and constraints.
---
A race hides in testing because one user never triggers it. This lab takes chance out of it. Requests are written as steps, `yield` marks each trip over the network where another request may run, and the checks try **every** order in which the steps can interleave.

First you are the bad luck. Then you defend against it.

## code | break | Choose the unlucky order
see: anomalies

Two requests run at the same time, A and B. An order is a string with one letter per step: `'AABB'` runs all of A, then all of B.

- In `like`, each request has 2 steps: read the count, write the count.
- In `goOffCall`, each request has 3 steps: count the doctors on call, ask the user to confirm, take one doctor off.

Set `lostLike` to an order in which two likes raise the count by one, and `nobodyOnCall` to an order that leaves no doctor on call.

```ts setup
type Data = { likes: number; onCall: string[] };
function* like(db: Data) {
  const count = db.likes;
  yield;
  db.likes = count + 1;
}
function* goOffCall(db: Data, doctor: string) {
  const free = db.onCall.length >= 2;
  yield;
  // "Are you sure?" The user thinks about it.
  yield;
  if (free) db.onCall = db.onCall.filter((d) => d !== doctor);
}
function run(order: string, a: Generator, b: Generator) {
  const steps = { A: 0, B: 0 };
  for (const who of order) {
    if (who !== 'A' && who !== 'B') throw new Error(`"${who}" is not A or B`);
    if ((who === 'A' ? a : b).next().done) steps[who] = Infinity; else steps[who] += 1;
  }
  if (steps.A !== Infinity || steps.B !== Infinity) throw new Error(`the order ${order} stops before both requests are finished`);
}
```

```ts starter
const lostLike = 'AABB';
const nobodyOnCall = 'AAABBB';
```

```ts tests
test('two people like the photo and the count rises by one', () => {
  const db: Data = { likes: 100, onCall: [] };
  run(lostLike, like(db), like(db));
  assert.equal(db.likes, 101, 'likes after the order you chose');
});
test('both doctors pass the check, and nobody is on call', () => {
  const db: Data = { likes: 0, onCall: ['Ana', 'Ben'] };
  run(nobodyOnCall, goOffCall(db, 'Ana'), goOffCall(db, 'Ben'));
  assert.deepEqual(db.onCall, [], 'doctors still on call');
});
```

```ts solution
const lostLike = 'ABAB';
const nobodyOnCall = 'ABABAB';
```

```ts wrong | Lets A write before B has read
const lostLike = 'AABB';
const nobodyOnCall = 'AABABB';
```

hint: The second request has to read before the first one writes.
hint: In `goOffCall` only the first and the last step touch the data. What matters is that both first steps come before either last step.
why: Of the 6 orders of two likes, 4 lose one. In production the gap is a few milliseconds wide, so it happens rarely with ten users and constantly with ten thousand. The confirmation step makes the gap as wide as a person thinks.

## code | atomic | Close the gap with one statement
see: atomic-ops

Now write both kinds of request so that **no** order can break them.

- `like(db)` adds one like to photo `'photo:871'`.
- `book(db, user)` books `'seat:7'` for `user` if nobody has it. Set `booked_by`. It returns `true` for the winner and `false` for everyone else.

You have two statements. `db.read(key)` returns a copy of a row. `db.update(key, change, where)` finds the row, applies `change(row)` only if `where(row)` is true, and returns how many rows it changed, all in one step that nothing can interrupt. Between two statements there is always a `yield`: the checks refuse a step with two.

```ts setup
interface Row { likes: number; booked_by: number | null }
class Db {
  statements = 0;
  private rows: Record<string, Row> = { 'photo:871': { likes: 100, booked_by: null }, 'seat:7': { likes: 0, booked_by: null } };
  read(key: string): Row { this.statements += 1; return { ...this.rows[key] }; }
  update(key: string, change: (row: Row) => Partial<Row>, where: (row: Row) => boolean = () => true): number {
    this.statements += 1;
    const row = this.rows[key];
    if (!row || !where({ ...row })) return 0;
    this.rows[key] = { ...row, ...change({ ...row }) };
    return 1;
  }
}
/** Runs the requests in every possible order and calls `check` after each. */
function everyOrder<R>(requests: ((db: Db) => Generator<void, R>)[], check: (db: Db, results: R[], order: string) => void) {
  const todo: number[][] = [[]];
  for (let plan = todo.pop(); plan; plan = todo.pop()) {
    const db = new Db();
    const jobs = requests.map((r) => r(db));
    const results: R[] = [];
    const open = new Set(jobs.keys());
    const path: number[] = [];
    while (open.size) {
      const [first, ...others] = open;
      const turn = plan[path.length] ?? first;
      if (plan[path.length] === undefined) for (const o of others) todo.push([...path, o]);
      path.push(turn);
      const before = db.statements;
      const step = jobs[turn].next();
      if (db.statements - before > 1) throw new Error('two statements in one step: put a yield between them, because the network is there');
      if (step.done) { results[turn] = step.value; open.delete(turn); }
    }
    check(db, results, path.map((i) => 'ABC'[i]).join(''));
  }
}
```

```ts starter
function* like(db: Db): Generator<void, void> {
  const photo = db.read('photo:871');
  yield;
  db.update('photo:871', () => ({ likes: photo.likes + 1 }));
}

function* book(db: Db, user: number): Generator<void, boolean> {
  const seat = db.read('seat:7');
  yield;
  if (seat.booked_by !== null) return false;
  db.update('seat:7', () => ({ booked_by: user }));
  return true;
}
```

```ts tests
test('three likes at once always count as three', () => {
  everyOrder([like, like, like], (db, _results, order) => assert.equal(db.read('photo:871').likes, 103, `likes, starting from 100, after the order ${order}`));
});
test('exactly one of three people gets the seat', () => {
  everyOrder([42, 57, 63].map((user) => (db: Db) => book(db, user)), (_db, results, order) => {
    assert.equal(results.filter((r) => r === true).length, 1, `people who were told "it is yours" after the order ${order}`);
  });
});
test('the seat belongs to the person who was told so', () => {
  everyOrder([42, 57].map((user) => (db: Db) => book(db, user)), (db, results, order) => {
    assert.equal(db.read('seat:7').booked_by, results[0] === true ? 42 : 57, `the owner after the order ${order}`);
  });
});
```

```ts solution
function* like(db: Db): Generator<void, void> {
  db.update('photo:871', (row) => ({ likes: row.likes + 1 }));
}

function* book(db: Db, user: number): Generator<void, boolean> {
  const changed = db.update('seat:7', () => ({ booked_by: user }), (row) => row.booked_by === null);
  return changed === 1;
}
```

```ts wrong | Checks once more right before the write, which only makes the gap smaller
function* like(db: Db): Generator<void, void> { db.update('photo:871', (row) => ({ likes: row.likes + 1 })); }
function* book(db: Db, user: number): Generator<void, boolean> {
  if (db.read('seat:7').booked_by !== null) return false;
  yield;
  if (db.read('seat:7').booked_by !== null) return false;
  yield;
  db.update('seat:7', () => ({ booked_by: user }));
  return true;
}
```

```ts wrong | Uses a conditional update and never looks at how many rows it changed
function* like(db: Db): Generator<void, void> { db.update('photo:871', (row) => ({ likes: row.likes + 1 })); }
function* book(db: Db, user: number): Generator<void, boolean> {
  db.update('seat:7', () => ({ booked_by: user }), (row) => row.booked_by === null);
  return true;
}
```

hint: `change` receives the row as it is at that moment. Compute the new count from it, not from something you read earlier.
hint: Put the check into `where`, and let the number of changed rows tell you who won.
why: This is `SET like_count = like_count + 1` and `WHERE id = 7 AND booked_by IS NULL`. It is right at every isolation level and holds the row lock for one statement. Look for it before you reach for locks.

## code | transfer | Transfer money without a deadlock
see: deadlocks

A transfer needs logic between its read and its writes, so it locks both accounts first. Two transfers in opposite directions can each hold one account and wait for the other.

Finish `transfer(bank, from, to, amount)`. `yield 'some-id'` locks that account and waits if another transfer has it. Locks are released when the function ends. A bare `yield` is a trip over the network. If the balance is too low, change nothing. Money must never appear or vanish, and no order may end in a deadlock.

```ts setup
class Bank {
  constructor(public balances: Record<string, number>) {}
  total() { return Object.values(this.balances).reduce((a, b) => a + b, 0); }
}
type Transfer = Generator<string | undefined, void>;
/** Runs the transfers in every possible order. A job that waits for a held lock cannot run. */
function everyOrder(start: Record<string, number>, transfers: ((bank: Bank) => Transfer)[], check: (bank: Bank, order: string) => void) {
  const todo: number[][] = [[]];
  for (let plan = todo.pop(); plan; plan = todo.pop()) {
    const bank = new Bank({ ...start });
    const jobs = transfers.map((t) => ({ steps: t(bank), wants: undefined as string | undefined, done: false }));
    const locks = new Map<string, number>();
    const path: number[] = [];
    while (jobs.some((j) => !j.done)) {
      const ready = [...jobs.keys()].filter((i) => !jobs[i].done && (jobs[i].wants === undefined || (locks.get(jobs[i].wants!) ?? i) === i));
      const names = path.map((i) => 'ABC'[i]).join('');
      if (!ready.length) throw new Error(`deadlock after the order ${names}: ${jobs.map((j, i) => (j.done ? '' : `${'ABC'[i]} waits for ${j.wants}`)).filter(Boolean).join(', ')}`);
      const turn = plan[path.length] ?? ready[0];
      if (plan[path.length] === undefined) for (const other of ready.slice(1)) todo.push([...path, other]);
      path.push(turn);
      const job = jobs[turn];
      if (job.wants !== undefined) locks.set(job.wants, turn);
      const step = job.steps.next();
      job.done = Boolean(step.done);
      job.wants = step.done ? undefined : (step.value as string | undefined);
      if (job.done) for (const [id, owner] of locks) if (owner === turn) locks.delete(id);
    }
    check(bank, path.map((i) => 'ABC'[i]).join(''));
  }
}
```

```ts starter
function* transfer(bank: Bank, from: string, to: string, amount: number): Transfer {
  yield from;
  yield to;
  const payer = bank.balances[from];
  yield;
  if (payer < amount) return;
  bank.balances[from] = payer - amount;
  yield;
  bank.balances[to] += amount;
}
```

```ts tests
const start = { ana: 100, ben: 100, chi: 0 };
test('two transfers in opposite directions both finish', () => {
  everyOrder(start, [(b) => transfer(b, 'ana', 'ben', 30), (b) => transfer(b, 'ben', 'ana', 50)], (bank, order) => {
    assert.deepEqual(bank.balances, { ana: 120, ben: 80, chi: 0 }, `balances after the order ${order}`);
  });
});
test('three transfers in a circle finish, and no money appears or vanishes', () => {
  everyOrder({ ana: 100, ben: 100, chi: 100 }, [(b) => transfer(b, 'ana', 'ben', 10), (b) => transfer(b, 'ben', 'chi', 10), (b) => transfer(b, 'chi', 'ana', 10)], (bank, order) => {
    assert.equal(bank.total(), 300, `the total after the order ${order}`);
  });
});
test('two payments of 70 from an account with 100: only one goes through', () => {
  everyOrder(start, [(b) => transfer(b, 'ana', 'ben', 70), (b) => transfer(b, 'ana', 'chi', 70)], (bank, order) => {
    assert.equal(bank.balances.ana, 30, `Ana's balance after the order ${order}`);
    assert.equal(bank.total(), 200, `the total after the order ${order}`);
  });
});
```

```ts solution
function* transfer(bank: Bank, from: string, to: string, amount: number): Transfer {
  const [first, second] = [from, to].sort();
  yield first;
  yield second;
  const payer = bank.balances[from];
  yield;
  if (payer < amount) return;
  bank.balances[from] = payer - amount;
  yield;
  bank.balances[to] += amount;
}
```

```ts wrong | Avoids the deadlock by not locking at all
function* transfer(bank: Bank, from: string, to: string, amount: number): Transfer {
  const payer = bank.balances[from];
  yield;
  if (payer < amount) return;
  bank.balances[from] = payer - amount;
  yield;
  bank.balances[to] += amount;
}
```

```ts wrong | Locks the account that receives the money first, which is only another circle
function* transfer(bank: Bank, from: string, to: string, amount: number): Transfer {
  yield to;
  yield from;
  const payer = bank.balances[from];
  yield;
  if (payer < amount) return;
  bank.balances[from] = payer - amount;
  yield;
  bank.balances[to] += amount;
}
```

hint: A circle of waits needs two transfers that take the same two locks in different orders.
hint: Sort the two names and lock them in that order, whichever way the money goes.
why: "Payer first" sounds like an order and is not one, because the payer changes from transfer to transfer. The order has to come from something fixed, such as the account's ID. A real database breaks the circle by aborting one transfer, so you still need a retry for the cases you did not think of.

## code | mvcc | Decide which version a reader sees
see: mvcc

Every write creates a new version of a row and leaves the old one in place. Transactions are numbered in the order they commit, and a snapshot taken at 100 sees everything that transactions up to and including 100 did.

- `visible(versions, snapshot)` returns the value that this snapshot sees, or `null` if the row did not exist yet or was already deleted. A deleted row is a version that was replaced with no newer one.
- `vacuum(versions, openSnapshots)` returns the versions to **keep**. The database looks only at the oldest open snapshot: a version can go once a transaction that this snapshot already sees has replaced it. With no open snapshots, every replaced version can go.

```ts setup
interface Version { value: number; createdBy: number; replacedBy: number | null }
```

```ts starter
function visible(versions: Version[], snapshot: number): number | null {
  return versions[versions.length - 1].value;
}

function vacuum(versions: Version[], openSnapshots: number[]): Version[] {
  return versions;
}
```

```ts tests
const likes: Version[] = [
  { value: 100, createdBy: 90, replacedBy: 105 },
  { value: 101, createdBy: 105, replacedBy: null },
];
test('the two readers of the figure see different counts', () => {
  assert.equal(visible(likes, 100), 100, 'a snapshot taken at 100');
  assert.equal(visible(likes, 110), 101, 'a snapshot taken at 110');
  assert.equal(visible(likes, 105), 101, 'a snapshot taken at 105 sees what transaction 105 did');
});
test('a row that does not exist yet, or no longer, is not seen', () => {
  assert.equal(visible(likes, 89), null, 'before the row was created');
  const deleted: Version[] = [{ value: 100, createdBy: 90, replacedBy: 120 }];
  assert.equal(visible(deleted, 119), 100, 'just before the delete');
  assert.equal(visible(deleted, 120), null, 'after the delete');
});
test('an old version goes as soon as no snapshot needs it', () => {
  assert.deepEqual(vacuum(likes, []), [likes[1]], 'no open snapshots');
  assert.deepEqual(vacuum(likes, [110, 130]), [likes[1]], 'the oldest snapshot already sees transaction 105');
  assert.deepEqual(vacuum(likes, [130, 104]), likes, 'a snapshot at 104 still needs the old version');
});
test('one forgotten session keeps a thousand versions alive', () => {
  const busy: Version[] = Array.from({ length: 1001 }, (_, i) => ({ value: i, createdBy: 100 + i, replacedBy: i < 1000 ? 101 + i : null }));
  assert.equal(vacuum(busy, [100, 1099]).length, 1001, 'with a console left open since transaction 100');
  assert.equal(vacuum(busy, [1099]).length, 2, 'after that console is closed');
});
```

```ts solution
function visible(versions: Version[], snapshot: number): number | null {
  const seen = versions.find((v) => v.createdBy <= snapshot && (v.replacedBy === null || v.replacedBy > snapshot));
  return seen ? seen.value : null;
}

function vacuum(versions: Version[], openSnapshots: number[]): Version[] {
  const oldest = Math.min(...openSnapshots); // Infinity when nothing is open
  return versions.filter((v) => v.replacedBy === null || v.replacedBy > oldest);
}
```

```ts wrong | Shows a reader the change that came after its snapshot
function visible(versions: Version[], snapshot: number): number | null {
  const current = versions.find((v) => v.replacedBy === null);
  return current && versions[0].createdBy <= snapshot ? current.value : null;
}
function vacuum(versions: Version[], openSnapshots: number[]): Version[] {
  const oldest = Math.min(...openSnapshots);
  return versions.filter((v) => v.replacedBy === null || v.replacedBy > oldest);
}
```

```ts wrong | Cleans up by the newest snapshot and takes a version away from an older reader
function visible(versions: Version[], snapshot: number): number | null {
  return versions.find((v) => v.createdBy <= snapshot && (v.replacedBy === null || v.replacedBy > snapshot))?.value ?? null;
}
function vacuum(versions: Version[], openSnapshots: number[]): Version[] {
  const newest = openSnapshots.length ? Math.max(...openSnapshots) : Infinity;
  return versions.filter((v) => v.replacedBy === null || v.replacedBy > newest);
}
```

hint: A snapshot sees a version if it was created at or before the snapshot and not replaced at or before it.
hint: `Math.min()` of an empty list is `Infinity`, which is the right "oldest snapshot" when nobody is reading.
why: No reader waited for a writer anywhere in this task, and that is what the extra versions buy. The bill is the last test: one console session that someone forgot keeps every version since it began, the table swells, and queries slow down for everyone.

## sql | constraints | Make a double booking impossible
see: constraints

The prints shop takes bookings for its photo studio, and has customer accounts. Add rules that hold whatever the application does:

- a balance can never go below zero
- a room has at most one booking for the same `starts_at`, **not counting** bookings whose `status` is `'cancelled'`

The checks then try to break both.

```sql before
CREATE TABLE accounts (id int PRIMARY KEY, balance numeric NOT NULL);
INSERT INTO accounts VALUES (1, 80), (2, 0);
CREATE TABLE bookings (id int PRIMARY KEY, room_id int NOT NULL, starts_at timestamptz NOT NULL, status text NOT NULL DEFAULT 'confirmed');
INSERT INTO bookings VALUES (1, 5, '2026-12-01 10:00+00', 'confirmed'), (2, 5, '2026-12-01 11:00+00', 'cancelled');
```

```sql starter
ALTER TABLE accounts ADD CONSTRAINT balance_not_negative CHECK (true);
-- and a rule for bookings
```

```sql solution
ALTER TABLE accounts ADD CONSTRAINT balance_not_negative CHECK (balance >= 0);
CREATE UNIQUE INDEX one_booking_per_slot ON bookings (room_id, starts_at) WHERE status <> 'cancelled';
```

```sql verify
-- An account cannot pay more than it has
UPDATE accounts SET balance = balance - 100 WHERE id = 1 RETURNING id;
-- It can spend everything, down to zero
UPDATE accounts SET balance = balance - 80 WHERE id = 1 RETURNING balance;
-- A second booking of the same slot is refused
INSERT INTO bookings (id, room_id, starts_at) VALUES (3, 5, '2026-12-01 10:00+00') RETURNING id;
-- The slot of a cancelled booking is free again
INSERT INTO bookings (id, room_id, starts_at) VALUES (4, 5, '2026-12-01 11:00+00') RETURNING id;
-- Another room at the same time is fine
INSERT INTO bookings (id, room_id, starts_at) VALUES (5, 6, '2026-12-01 10:00+00') RETURNING id;
-- Two cancelled bookings of one slot are fine
INSERT INTO bookings (id, room_id, starts_at, status) VALUES (6, 5, '2026-12-01 11:00+00', 'cancelled') RETURNING id;
-- A booking that is still pending holds its slot too
INSERT INTO bookings (id, room_id, starts_at, status) VALUES (7, 5, '2026-12-01 10:00+00', 'pending') RETURNING id;
```

```sql wrong | Counts cancelled bookings too, so a freed slot can never be sold again
ALTER TABLE accounts ADD CONSTRAINT balance_not_negative CHECK (balance >= 0);
ALTER TABLE bookings ADD CONSTRAINT one_booking_per_slot UNIQUE (room_id, starts_at);
```

```sql wrong | Forbids spending the last unit
ALTER TABLE accounts ADD CONSTRAINT balance_not_negative CHECK (balance > 0) NOT VALID;
CREATE UNIQUE INDEX one_booking_per_slot ON bookings (room_id, starts_at) WHERE status <> 'cancelled';
```
```sql wrong | protects only confirmed bookings, not every one that is not cancelled
ALTER TABLE accounts ADD CONSTRAINT balance_not_negative CHECK (balance >= 0);
CREATE UNIQUE INDEX one_live_booking ON bookings (room_id, starts_at) WHERE status = 'confirmed';
```
hint: `CHECK (condition)` is tested on every insert and update.
hint: A unique index can have a `WHERE`. Rows that do not match it are not in the index, so they cannot collide.
why: The second request now gets an error instead of a room, however the two were interleaved, and also when a colleague inserts by hand. Bookings of free length that may overlap need PostgreSQL's exclusion constraint from the chapter, which is the same idea for ranges.
