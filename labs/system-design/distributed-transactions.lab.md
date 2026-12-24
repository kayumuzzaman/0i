---
title: Crash between any two lines and still agree
minutes: 50
goal: Order the steps of a saga, publish events that are never lost, find two-phase commit's point of no return, and write an orchestrator that survives a crash at every step.
---
You are building the checkout of the photo app's print shop. The tests have one habit that production has too: they stop your program between two lines, start it again, and look at what the databases say.

A test that fails tells you after which step the crash happened.

## order | steps | Put the checkout in a safe order
see: sagas

These are the steps of one print order. Everything that follows is recorded against the order, so it has to exist first. Steps that are easy to undo come first, and nothing that cannot be undone may come before a step that can still fail.

step: Save the order with the status "pending"
step: Place a ten-minute hold on the print
step: Charge the card
step: Mark the order as confirmed
step: Hand the parcel to the courier
step: Email the customer that the parcel is on its way

why: A hold is released by itself, so it goes before the charge. A charge can be refunded, at a cost, so it goes before the courier. Once the parcel has left, the saga can only go forward: the email is retried until it is sent.

## code | outbox | Never lose an event, never invent one
see: outbox

The starter saves the order and then publishes the event. A crash between the two leaves an order that nobody hears about. Fix it with an outbox.

- `placeOrder(db, queue, orderId)` saves the order. It no longer needs the queue.
- `relay(db, queue)` publishes what has not been published yet. It runs again after every restart.

`db.transaction(work)` commits everything `work` inserts, or nothing. Inside it you have `tx.insertOrder(orderId)` and `tx.insertOutbox({ id, orderId })`. The relay has `db.unsent()`, `queue.publish(id, orderId)` and `db.markSent(id)`. An event may be published twice, but both copies must carry the same `id`.

```ts setup
class Crash extends Error {}
/** Counts steps and stops the program at the chosen one. 0 means never. */
class Machine {
  step = 0;
  constructor(public crashAt = 0) {}
  tick(what: string) { this.step += 1; if (this.step === this.crashAt) throw new Crash(what); }
}
interface Row { id: string; orderId: number; sent?: boolean }
interface Tx { insertOrder(orderId: number): void; insertOutbox(row: { id: string; orderId: number }): void }
class Db {
  orders: number[] = [];
  outbox: Row[] = [];
  constructor(public machine: Machine) {}
  transaction(work: (tx: Tx) => void) {
    const orders: number[] = [];
    const rows: Row[] = [];
    this.machine.tick('before the transaction');
    work({ insertOrder: (o) => { orders.push(o); }, insertOutbox: (r) => { rows.push({ ...r }); } });
    this.machine.tick('before the commit');
    this.orders.push(...orders);
    this.outbox.push(...rows);
    this.machine.tick('after the commit');
  }
  unsent(): Row[] { return this.outbox.filter((r) => !r.sent).map((r) => ({ ...r })); }
  markSent(id: string) {
    this.machine.tick('before marking the row as sent');
    for (const r of this.outbox) if (r.id === id) r.sent = true;
    this.machine.tick('after marking the row as sent');
  }
}
class Queue {
  messages: { id: string; orderId: number }[] = [];
  constructor(public machine: Machine) {}
  publish(id: string, orderId: number) {
    this.machine.tick('before the queue got the message');
    this.messages.push({ id, orderId });
    this.machine.tick('after the queue got the message');
  }
}
```

```ts starter
function placeOrder(db: Db, queue: Queue, orderId: number) {
  db.transaction((tx) => { tx.insertOrder(orderId); });
  queue.publish(`order-created-${orderId}`, orderId);
}

function relay(db: Db, queue: Queue) {
}
```

```ts tests
/** Places one order, crashes at the given step, restarts, and lets the relay run again. */
const day = (crashAt: number) => {
  const machine = new Machine(crashAt);
  const db = new Db(machine);
  const queue = new Queue(machine);
  let where = 'no crash';
  try { placeOrder(db, queue, 5512); relay(db, queue); } catch (e) {
    if (!(e instanceof Crash)) throw e;
    where = `crash ${e.message}`;
  }
  machine.crashAt = 0;
  relay(db, queue);
  return { db, queue, where };
};
test('without a crash, one order gives one event', () => {
  const { db, queue } = day(0);
  assert.deepEqual(db.orders, [5512]);
  assert.equal(queue.messages.length, 1, 'events published');
});
test('wherever it crashes, a saved order has its event', () => {
  for (let at = 1; at <= 12; at += 1) {
    const { db, queue, where } = day(at);
    if (db.orders.length) assert.ok(queue.messages.some((m) => m.orderId === 5512), `${where}: the order exists and nobody was told`);
  }
});
test('wherever it crashes, no event speaks of an order that does not exist', () => {
  for (let at = 1; at <= 12; at += 1) {
    const { db, queue, where } = day(at);
    if (!db.orders.length) assert.equal(queue.messages.length, 0, `${where}: an event was sent for an order that was never saved`);
  }
});
test('an event that is sent twice has the same id both times', () => {
  for (let at = 1; at <= 12; at += 1) {
    const { queue, where } = day(at);
    assert.ok(new Set(queue.messages.map((m) => m.id)).size <= 1, `${where}: the receiver cannot see that these are copies: ${queue.messages.map((m) => m.id).join(', ')}`);
  }
});
test('after everything was sent, the relay has nothing left to send', () => {
  const { db, queue } = day(0);
  relay(db, queue);
  assert.equal(queue.messages.length, 1);
});
```

```ts solution
function placeOrder(db: Db, queue: Queue, orderId: number) {
  db.transaction((tx) => {
    tx.insertOrder(orderId);
    tx.insertOutbox({ id: `order-created-${orderId}`, orderId });
  });
}

function relay(db: Db, queue: Queue) {
  for (const row of db.unsent()) {
    queue.publish(row.id, row.orderId);
    db.markSent(row.id);
  }
}
```

```ts wrong | Marks the row first and publishes afterward
function placeOrder(db: Db, queue: Queue, orderId: number) {
  db.transaction((tx) => { tx.insertOrder(orderId); tx.insertOutbox({ id: `order-created-${orderId}`, orderId }); });
}
function relay(db: Db, queue: Queue) {
  for (const row of db.unsent()) { db.markSent(row.id); queue.publish(row.id, row.orderId); }
}
```

```ts wrong | Uses an outbox, and writes it in a second transaction
function placeOrder(db: Db, queue: Queue, orderId: number) {
  db.transaction((tx) => { tx.insertOrder(orderId); });
  db.transaction((tx) => { tx.insertOutbox({ id: `order-created-${orderId}`, orderId }); });
}
function relay(db: Db, queue: Queue) {
  for (const row of db.unsent()) { queue.publish(row.id, row.orderId); db.markSent(row.id); }
}
```

```ts wrong | Publishes the event before saving the order
function placeOrder(db: Db, queue: Queue, orderId: number) {
  queue.publish(`order-created-${orderId}`, orderId);
  db.transaction((tx) => { tx.insertOrder(orderId); });
}
function relay(db: Db, queue: Queue) {}
```

hint: Both inserts go inside one `db.transaction` call.
hint: In the relay, ask what a crash between the two calls leaves behind. One order repeats a message, the other loses it. Only one of these can be repaired by the receiver.
why: Two writes became one, and everything after it can be repeated. The price is visible in your own runs: after some crashes the queue holds the event twice. The receiver must notice the repeated `id`, which is the subject of the next chapter.

## code | point-of-no-return | Recover a coordinator that died
see: 2pc

Two databases take part in a two-phase commit. Write both halves of the coordinator.

- `commitAll(participants, log)` asks every participant to `prepare()`, which returns the vote. Then it decides, writes the decision with `log.write('commit')` or `log.write('abort')`, and tells everyone with `commit()` or `abort()`.
- `recover(participants, log)` runs after a restart. `log.read()` returns `'commit'`, `'abort'`, or `null` if no decision was written. Bring every participant to an end.

A participant accepts the same instruction twice. It throws if you tell it to commit without a yes vote, or to change its mind.

```ts setup
class Crash extends Error {}
class Machine {
  step = 0;
  constructor(public crashAt = 0) {}
  tick(what: string) { this.step += 1; if (this.step === this.crashAt) throw new Crash(what); }
}
class Participant {
  state: 'working' | 'in doubt' | 'committed' | 'aborted' = 'working';
  constructor(public name: string, private vote: boolean, private machine: Machine) {}
  prepare(): boolean {
    this.machine.tick(`before ${this.name} voted`);
    this.state = this.vote ? 'in doubt' : 'aborted';
    this.machine.tick(`after ${this.name} voted`);
    return this.vote;
  }
  commit() { this.end('committed'); }
  abort() { this.end('aborted'); }
  private end(state: 'committed' | 'aborted') {
    this.machine.tick(`before ${this.name} was told`);
    if (this.state !== state) {
      if (state === 'committed' && this.state !== 'in doubt') throw new Error(`${this.name} was told to commit, but it is ${this.state}`);
      if (state === 'aborted' && this.state === 'committed') throw new Error(`${this.name} was told to abort after it had committed`);
      this.state = state;
    }
    this.machine.tick(`after ${this.name} was told`);
  }
}
class DecisionLog {
  private decision: 'commit' | 'abort' | null = null;
  constructor(private machine: Machine) {}
  write(decision: 'commit' | 'abort') { this.machine.tick('before the decision was logged'); this.decision = decision; this.machine.tick('after the decision was logged'); }
  read() { return this.decision; }
}
```

```ts starter
function commitAll(participants: Participant[], log: DecisionLog) {
  for (const p of participants) {
    if (p.prepare()) p.commit(); // it said yes, so commit it
  }
}

function recover(participants: Participant[], log: DecisionLog) {
}
```

```ts tests
const run = (votes: [boolean, boolean], crashAt: number) => {
  const machine = new Machine(crashAt);
  const participants = [new Participant('orders', votes[0], machine), new Participant('payments', votes[1], machine)];
  const log = new DecisionLog(machine);
  let where = 'no crash';
  try { commitAll(participants, log); } catch (e) {
    if (!(e instanceof Crash)) throw e;
    where = `crash ${e.message}`;
    machine.crashAt = 0;
    recover(participants, log);
  }
  return { states: participants.map((p) => p.state), where };
};
test('two yes votes commit both', () => { assert.deepEqual(run([true, true], 0).states, ['committed', 'committed']); });
test('one no vote aborts both', () => {
  assert.deepEqual(run([true, false], 0).states, ['aborted', 'aborted']);
  assert.deepEqual(run([false, true], 0).states, ['aborted', 'aborted']);
});
test('after a crash anywhere, nobody is left in doubt', () => {
  for (const votes of [[true, true], [true, false]] as [boolean, boolean][]) {
    for (let at = 1; at <= 14; at += 1) {
      const { states, where } = run(votes, at);
      assert.ok(!states.includes('in doubt'), `${where}: a participant still waits, holding its locks (${states.join(', ')})`);
    }
  }
});
test('after a crash anywhere, both ended the same way', () => {
  for (let at = 1; at <= 14; at += 1) {
    const { states, where } = run([true, true], at);
    const ends = new Set(states.map((s) => (s === 'working' ? 'aborted' : s)));
    assert.equal(ends.size, 1, `${where}: ${states.join(', ')}`);
  }
});
test('a crash during the recovery changes nothing: it runs again and ends the same way', () => {
  for (let first = 1; first <= 14; first += 1) {
    for (let second = 1; second <= 8; second += 1) {
      const machine = new Machine(first);
      const participants = [new Participant('orders', true, machine), new Participant('payments', true, machine)];
      const log = new DecisionLog(machine);
      const survive = (work: () => void) => {
        try { work(); return true; } catch (e) {
          if (!(e instanceof Crash)) throw e;
          return false;
        }
      };
      if (survive(() => commitAll(participants, log))) continue;
      machine.crashAt = machine.step + second;
      survive(() => recover(participants, log));
      machine.crashAt = 0;
      recover(participants, log);
      const states = participants.map((p) => p.state);
      const ends = new Set(states.map((s) => (s === 'working' ? 'aborted' : s)));
      assert.ok(ends.size === 1 && !states.includes('in doubt'), `crashes at steps ${first} and ${first + second}: ${states.join(', ')}`);
    }
  }
});
```

```ts solution
function commitAll(participants: Participant[], log: DecisionLog) {
  const votes = participants.map((p) => p.prepare());
  log.write(votes.every((yes) => yes) ? 'commit' : 'abort');
  recover(participants, log);
}

function recover(participants: Participant[], log: DecisionLog) {
  const commit = log.read() === 'commit';
  for (const p of participants) {
    if (commit) p.commit();
    else p.abort();
  }
}
```

```ts wrong | Tells the participants first and logs the decision afterward
function commitAll(participants: Participant[], log: DecisionLog) {
  const yes = participants.map((p) => p.prepare()).every((v) => v);
  for (const p of participants) { if (yes) p.commit(); else p.abort(); }
  log.write(yes ? 'commit' : 'abort');
}
function recover(participants: Participant[], log: DecisionLog) {
  for (const p of participants) { if (log.read() === 'commit') p.commit(); else p.abort(); }
}
```

```ts wrong | Leaves the transaction alone when no decision was logged
function commitAll(participants: Participant[], log: DecisionLog) {
  const yes = participants.map((p) => p.prepare()).every((v) => v);
  log.write(yes ? 'commit' : 'abort');
  recover(participants, log);
}
function recover(participants: Participant[], log: DecisionLog) {
  const decision = log.read();
  if (decision === null) return;
  for (const p of participants) { if (decision === 'commit') p.commit(); else p.abort(); }
}
```
```ts wrong | decides again from who is in doubt and does not write that decision down
function commitAll(participants: Participant[], log: DecisionLog) {
  let ok = true;
  for (const p of participants) if (!p.prepare()) { ok = false; break; }
  const d = ok ? 'commit' : 'abort';
  log.write(d);
  for (const p of participants) d === 'commit' ? p.commit() : p.abort();
}
function recover(participants: Participant[], log: DecisionLog) {
  let d = log.read();
  if (d === null) { d = participants.every((p) => p.state === 'in doubt') ? 'commit' : 'abort'; }
  for (const p of participants) d === 'commit' ? p.commit() : p.abort();
}
```
hint: Nobody may hear "commit" before the decision is in the log. If the coordinator dies in between, the log is all that its successor knows.
hint: If no decision was written, nobody can have been told to commit. So aborting is safe.
why: One line in the log separates "we may still abort" from "we must commit". Between a yes vote and that line reaching them, the participants can only wait. In this lab the coordinator restarts at once. In production it may take an hour, and the locks are held for all of it.

## code | saga | Write an orchestrator that can die at any step
see: coordination

The chapter's `runSaga` keeps its progress in memory. Yours keeps it in a journal that survives. Write `drive(steps, journal)`. After every crash it is called again with the same journal, until it returns `'done'` (all steps took effect) or `'undone'` (none did).

Each step has `name`, `run()` and `undo()`. Both can be repeated without harm, and undoing a step that never happened does nothing. They return:

- `'ok'`: it took effect.
- `'no'`: refused, with no effect.
- `'unknown'`: no answer came. It may have taken effect.

If a `run` returns anything but `'ok'`, undo the steps in reverse order, including one whose result is unknown. Repeat each `undo` until it returns `'ok'`. Once you have started to undo, never go forward again. `journal.write(line)` saves any text you like and `journal.has(line)` finds it.

```ts setup
class Crash extends Error {}
class Machine {
  step = 0;
  constructor(public crashAt = 0) {}
  tick(what: string) { this.step += 1; if (this.step === this.crashAt) throw new Crash(what); if (this.step > 5000) throw new Error('5,000 steps and still not finished'); }
}
type Reply = 'ok' | 'no' | 'unknown';
interface Step { name: string; run(): Reply; undo(): Reply }
class Journal {
  lines: string[] = [];
  constructor(private machine: Machine) {}
  write(line: string) { this.machine.tick(`before writing "${line}"`); this.lines.push(line); this.machine.tick(`after writing "${line}"`); }
  has(line: string): boolean { return this.lines.includes(line); }
}
/** A service whose first replies are given. Later replies are "ok". */
class Service implements Step {
  effect = false;
  constructor(public name: string, private machine: Machine, private history: string[], private runs: { reply: Reply; happened: boolean }[] = [], private undos: Reply[] = []) {}
  run(): Reply {
    this.machine.tick(`before "${this.name}" ran`);
    const { reply, happened } = this.runs.shift() ?? { reply: 'ok' as Reply, happened: true };
    if (happened) this.effect = true;
    this.machine.tick(`after "${this.name}" ran`);
    return reply;
  }
  undo(): Reply {
    this.machine.tick(`before "${this.name}" was undone`);
    const reply = this.undos.shift() ?? 'ok';
    if (reply === 'ok') { this.effect = false; this.history.push(this.name); }
    this.machine.tick(`after "${this.name}" was undone`);
    return reply;
  }
}
```

```ts starter
function drive(steps: Step[], journal: Journal): 'done' | 'undone' {
  const completed: Step[] = []; // forgotten in a crash
  for (const step of steps) {
    if (step.run() !== 'ok') {
      for (const s of completed.reverse()) s.undo();
      return 'undone';
    }
    completed.push(step);
  }
  return 'done';
}
```

```ts tests
type Plan = { reply: Reply; happened: boolean }[];
const checkout = (crashAt: number, charge: Plan = [], refund: Reply[] = [], release: Reply[] = []) => {
  const machine = new Machine(crashAt);
  const undone: string[] = [];
  const steps = [
    new Service('create order', machine, undone),
    new Service('reserve stock', machine, undone, [], release),
    new Service('charge card', machine, undone, [...charge], [...refund]),
    new Service('confirm order', machine, undone),
  ];
  const journal = new Journal(machine);
  let where = 'no crash';
  let result = '';
  while (!result) {
    try { result = drive(steps, journal); } catch (e) {
      if (!(e instanceof Crash)) throw e;
      where = `crash ${e.message}`;
      machine.crashAt = 0;
    }
  }
  return { result, where, undone, effects: steps.filter((s) => s.effect).map((s) => s.name) };
};
const consistent = (r: ReturnType<typeof checkout>) => {
  const expected = r.result === 'done' ? 4 : 0;
  assert.equal(r.effects.length, expected, `${r.where}: the saga says "${r.result}", and these steps are in effect: ${r.effects.join(', ') || 'none'}`);
};
const declined: Plan = [{ reply: 'no', happened: false }];
test('four steps that work are done', () => { assert.equal(checkout(0).result, 'done'); consistent(checkout(0)); });
test('a declined card releases the stock first, then cancels the order', () => {
  const r = checkout(0, declined);
  assert.equal(r.result, 'undone');
  consistent(r);
  assert.deepEqual(r.undone.filter((n) => n === 'reserve stock' || n === 'create order'), ['reserve stock', 'create order']);
});
test('a charge with no answer is refunded, because it may have happened', () => {
  const r = checkout(0, [{ reply: 'unknown', happened: true }]);
  assert.equal(r.result, 'undone');
  consistent(r);
});
test('an undo that fails is repeated until it works', () => {
  consistent(checkout(0, [{ reply: 'unknown', happened: true }], ['no', 'unknown'], ['unknown']));
});
test('a crash at any step of a good checkout still ends well', () => {
  for (let at = 1; at <= 40; at += 1) consistent(checkout(at));
});
test('a crash while undoing never sends the saga forward again', () => {
  // The card is refused once and would work on a second try.
  for (let at = 1; at <= 60; at += 1) consistent(checkout(at, declined));
  for (let at = 1; at <= 60; at += 1) consistent(checkout(at, [{ reply: 'unknown', happened: true }]));
});
```

```ts solution
function drive(steps: Step[], journal: Journal): 'done' | 'undone' {
  for (const step of steps) {
    if (journal.has('undoing')) break;
    if (journal.has(`did ${step.name}`)) continue;
    journal.write(step.run() === 'ok' ? `did ${step.name}` : 'undoing');
  }
  if (!journal.has('undoing')) return 'done';
  for (const step of [...steps].reverse()) {
    if (journal.has(`undid ${step.name}`)) continue;
    while (step.undo() !== 'ok') { /* a compensation must succeed in the end */ }
    journal.write(`undid ${step.name}`);
  }
  return 'undone';
}
```

```ts wrong | Records finished steps, and forgets that it had started to undo
function drive(steps: Step[], journal: Journal): 'done' | 'undone' {
  for (const step of steps) {
    if (journal.has(`did ${step.name}`)) continue;
    if (step.run() === 'ok') { journal.write(`did ${step.name}`); continue; }
    for (const s of [...steps].reverse()) while (s.undo() !== 'ok');
    return 'undone';
  }
  return 'done';
}
```

```ts wrong | Treats "no answer" as "it did not happen"
function drive(steps: Step[], journal: Journal): 'done' | 'undone' {
  for (const step of steps) {
    if (journal.has('undoing')) break;
    if (journal.has(`did ${step.name}`)) continue;
    journal.write(step.run() === 'ok' ? `did ${step.name}` : 'undoing');
  }
  if (!journal.has('undoing')) return 'done';
  for (const step of [...steps].reverse()) {
    if (!journal.has(`did ${step.name}`)) continue;
    while (step.undo() !== 'ok');
  }
  return 'undone';
}
```

```ts wrong | Tries each undo once
function drive(steps: Step[], journal: Journal): 'done' | 'undone' {
  for (const step of steps) {
    if (journal.has('undoing')) break;
    if (journal.has(`did ${step.name}`)) continue;
    journal.write(step.run() === 'ok' ? `did ${step.name}` : 'undoing');
  }
  if (!journal.has('undoing')) return 'done';
  for (const step of [...steps].reverse()) step.undo();
  return 'undone';
}
```

hint: Three kinds of line are enough: this step is done, we are undoing, this step is undone.
hint: Write "undoing" before the first undo. Without it, a restarted saga sees two finished steps and carries on with the third, after the stock was already released.
hint: Undoing a step that never happened is harmless here, so when in doubt, undo it.
why: You have written the heart of a workflow engine: a journal, repeated steps, and a decision that is saved before anyone acts on it. The journal cannot tell whether a step ran just before the crash, so every step runs again. That works only because `run` and `undo` may be repeated.
