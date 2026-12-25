---
title: Make scheduled work survive the night
minutes: 45
goal: Repair a crontab, turn a schedule into runs that no failover can double, build a timing wheel, and make a workflow that can crash after any step without charging twice.
---
Nobody is waiting for this work, so nobody notices when it is skipped, doubled or left half done. You will repair four things in the photo app that ran at the wrong time, ran twice, or never finished.

## text | crontab | Repair the crontab
see: cron

Every line of this crontab is wrong. The server's clock is UTC. The jobs should run like this:

- `usage-report`: every day at 02:20. Midnight and the full hour are crowded.
- `cleanup`: every 15 minutes.
- `digest`: at 09:00 from Monday to Friday.
- `invoices`: at midnight on the first of each month.
- `rebuild-index`: at 03:30 every Sunday.

Keep one job on each line: five fields, then the name. The checks run your crontab through the first three months of 2027.

```text starter
* 2 * * *     usage-report
15 * * * *    cleanup
0 9 * * 0-5   digest
0 0 1 1 *     invoices
30 3 0 * *    rebuild-index
```

```ts tests
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function expand(field: string, low: number, high: number): Set<number> {
  const out = new Set<number>();
  const num = (s: string) => (DAYS.includes(s.toLowerCase()) ? DAYS.indexOf(s.toLowerCase()) : Number(s));
  for (const part of field.split(',')) {
    const [range, every = '1'] = part.split('/');
    const [a, b] = range === '*' ? [low, high] : range.split('-').map(num);
    for (let v = a; v <= (b ?? (part.includes('/') ? high : a)); v += Number(every) || 1) out.add(v);
  }
  return out;
}
const lines = answer.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/));
function check(name: string, wanted: (t: Date) => boolean) {
  const mine = lines.filter((l) => l[5] === name);
  assert.equal(mine.length, 1, `lines for ${name}`);
  const f = mine[0];
  const [min, hour, dom, month, dow] = [expand(f[0], 0, 59), expand(f[1], 0, 23), expand(f[2], 1, 31), expand(f[3], 1, 12), expand(f[4], 0, 7)];
  if (dow.has(7)) dow.add(0);
  for (let ms = Date.UTC(2027, 0, 1); ms < Date.UTC(2027, 3, 1); ms += 60_000) {
    const t = new Date(ms);
    const byDom = dom.has(t.getUTCDate()); const byDow = dow.has(t.getUTCDay());
    const day = f[2] !== '*' && f[4] !== '*' ? byDom || byDow : byDom && byDow;
    const runs = min.has(t.getUTCMinutes()) && hour.has(t.getUTCHours()) && month.has(t.getUTCMonth() + 1) && day;
    const when = `${DAYS[t.getUTCDay()]} ${t.toISOString().slice(0, 16).replace('T', ' ')}`;
    if (runs !== wanted(t)) assert.ok(false, runs ? `it runs on ${when}, and it should not` : `it does not run on ${when}, and it should`);
  }
}
const at = (t: Date, h: number, m: number) => t.getUTCHours() === h && t.getUTCMinutes() === m;
test('usage-report runs once a day, at 02:20', () => check('usage-report', (t) => at(t, 2, 20)));
test('cleanup runs every 15 minutes', () => check('cleanup', (t) => t.getUTCMinutes() % 15 === 0));
test('digest runs at 09:00 on working days only', () => check('digest', (t) => at(t, 9, 0) && t.getUTCDay() >= 1 && t.getUTCDay() <= 5));
test('invoices run at midnight on the first of every month', () => check('invoices', (t) => at(t, 0, 0) && t.getUTCDate() === 1));
test('rebuild-index runs at 03:30 on Sundays', () => check('rebuild-index', (t) => at(t, 3, 30) && t.getUTCDay() === 0));
```

```text solution
20 2 * * *     usage-report
*/15 * * * *   cleanup
0 9 * * 1-5    digest
0 0 1 * *      invoices
30 3 * * 0     rebuild-index
```

```text wrong | Leaves a star in the minute field, so the report runs sixty times
* 2 * * *      usage-report
*/15 * * * *   cleanup
0 9 * * 1-5    digest
0 0 1 * *      invoices
30 3 * * 0     rebuild-index
```

```text wrong | Reads 15 in the minute field as "every 15 minutes"
20 2 * * *     usage-report
15 * * * *     cleanup
0 9 * * 1-5    digest
0 0 1 * *      invoices
30 3 * * 0     rebuild-index
```

hint: The fields are minute, hour, day of month, month, day of week. Sunday is 0.
hint: `15` means "at minute 15". `*/15` means "every 15 minutes".
why: A star in the minute field is the classic mistake: the job is right once and wrong 59 times. A job that is safe to repeat turns that into wasted work. One that is not sends sixty reports.

## code | trigger | Turn a schedule into runs that nobody can double
see: distributed-cron

A leader calls `trigger(table, job, since, now)` every few seconds. `since` is the time up to which runs have already been decided. Write it. A run is due at each multiple of `job.every` that is later than `since` and not later than `now`. `job.missed` says which of them to start:

- `'catch-up'`: all of them.
- `'run-once'`: only the latest.
- `'skip'`: only the latest, and only if it was due no more than `job.grace` ms ago.

Start a run with `table.insert(key, dueAt)`, with the job's name and the *due* time in the key. It returns `false` if that key exists. Return the due times that this call inserted, in ascending order.

```ts setup
interface Job { name: string; every: number; missed: 'catch-up' | 'run-once' | 'skip'; grace: number }
class RunsTable {
  rows = new Map<string, number>();                          // unique key -> the scheduled time handed to the worker
  insert(key: string, dueAt: number): boolean {
    if (this.rows.has(key)) return false;                    // ON CONFLICT DO NOTHING
    this.rows.set(key, dueAt);
    return true;
  }
}
const HOUR = 3_600_000;
```

```ts starter
function trigger(table: RunsTable, job: Job, since: number, now: number): number[] {
  if (Math.floor(now / job.every) === Math.floor(since / job.every)) return [];
  table.insert(`${job.name}/${new Date(now).toISOString()}`, now);
  return [now];
}
```

```ts tests
const report: Job = { name: 'daily-report', every: HOUR, missed: 'catch-up', grace: 0 };
const h = (hours: number, seconds = 0) => Date.UTC(2026, 9, 10) + hours * HOUR + seconds * 1000;
const hours = (times: number[]) => times.map((t) => (t - h(0)) / HOUR);
test('nothing is due between two full hours', () => {
  assert.deepEqual(trigger(new RunsTable(), report, h(2), h(2, 3500)), []);
});
test('a standby that takes over four seconds late still starts the 02:00 run, stamped 02:00', () => {
  const table = new RunsTable();
  assert.deepEqual(hours(trigger(table, report, h(1, 3595), h(2, 4))), [2]);
  assert.deepEqual([...table.rows.values()], [h(2)], 'the scheduled time in the table');
});
test('the old leader and the new one both try, and there is one run', () => {
  const table = new RunsTable();
  trigger(table, report, h(1, 3595), h(2, 1));
  assert.deepEqual(trigger(table, report, h(1, 3595), h(2, 4)), [], 'the second leader inserted a run as well');
  assert.equal(table.rows.size, 1, 'runs for 02:00');
});
test('after four missed hours, catch-up starts four runs', () => {
  assert.deepEqual(hours(trigger(new RunsTable(), report, h(1), h(5, 30))), [2, 3, 4, 5]);
});
test('run-once starts only the latest', () => {
  assert.deepEqual(hours(trigger(new RunsTable(), { ...report, missed: 'run-once' }, h(1), h(5, 30))), [5]);
});
test('skip starts the latest only while it is still worth it', () => {
  const reminder: Job = { ...report, name: 'reminder', missed: 'skip', grace: 60_000 };
  assert.deepEqual(hours(trigger(new RunsTable(), reminder, h(1), h(5, 60))), [5]);
  assert.deepEqual(trigger(new RunsTable(), reminder, h(1), h(5, 61)), []);
  assert.deepEqual(hours(trigger(new RunsTable(), { ...reminder, grace: 3 * HOUR }, h(1), h(5, 30))), [5], 'only the latest, also when older ones lie within the grace time');
});
test('two jobs due at the same time do not block each other', () => {
  const table = new RunsTable();
  trigger(table, report, h(1), h(2));
  assert.equal(trigger(table, { ...report, name: 'invoices' }, h(1), h(2)).length, 1);
});
```

```ts solution
function trigger(table: RunsTable, job: Job, since: number, now: number): number[] {
  let due: number[] = [];
  for (let t = (Math.floor(since / job.every) + 1) * job.every; t <= now; t += job.every) due.push(t);
  if (job.missed !== 'catch-up') due = due.slice(-1);
  if (job.missed === 'skip') due = due.filter((t) => now - t <= job.grace);
  return due.filter((t) => table.insert(`${job.name}/${new Date(t).toISOString()}`, t));
}
```

```ts wrong | Puts the current time in the key, so two leaders make two different runs
function trigger(table: RunsTable, job: Job, since: number, now: number): number[] {
  let due: number[] = [];
  for (let t = (Math.floor(since / job.every) + 1) * job.every; t <= now; t += job.every) due.push(t);
  if (job.missed !== 'catch-up') due = due.slice(-1);
  if (job.missed === 'skip') due = due.filter((t) => now - t <= job.grace);
  return due.filter((t) => table.insert(`${job.name}/${t}/${now}`, t));
}
```

```ts wrong | Always catches up, so a reminder goes out four hours after the meeting
function trigger(table: RunsTable, job: Job, since: number, now: number): number[] {
  const due: number[] = [];
  for (let t = (Math.floor(since / job.every) + 1) * job.every; t <= now; t += job.every) due.push(t);
  return due.filter((t) => table.insert(`${job.name}/${new Date(t).toISOString()}`, t));
}
```

```ts wrong | Starts every missed run that is still within the grace time
function trigger(table: RunsTable, job: Job, since: number, now: number): number[] {
  const due: number[] = [];
  for (let t = (Math.floor(since / job.every) + 1) * job.every; t <= now; t += job.every) due.push(t);
  const pick = job.missed === 'catch-up' ? due : job.missed === 'run-once' ? due.slice(-1) : due.filter((t) => now - t <= job.grace);
  return pick.filter((t) => table.insert(`${job.name}/${t}`, t));
}
```

hint: The first due time after `since` is `(Math.floor(since / job.every) + 1) * job.every`.
hint: Build the list of due times first, cut it down by the policy, and insert last.
why: The key names the run that was intended, whenever it really starts. Two leaders therefore agree on it without talking to each other, and the unique constraint does the rest. The due time goes to the worker too, so a report for 02:00 is the same report at 02:40.

## code | wheel | Build a timing wheel
see: wheel

Write a wheel with 12 one-second slots. `add(name, delay)` sets a timer that is due in `delay` whole seconds, at least 1. `tick()` moves the pointer one slot and returns the names of the timers that are due, in any order. `cancel(name)` removes a timer that has not fired.

Do not sort, and look at only one slot in each tick. A timer that is further away than one lap waits in its slot.

```ts starter
class Wheel {
  private slots: { name: string; laps: number }[][] = Array.from({ length: 12 }, () => []);
  private pointer = 3;                 // as in the chapter's figure

  add(name: string, delay: number): void {
    this.slots[(this.pointer + delay) % 12].push({ name, laps: 0 });
  }

  tick(): string[] {
    this.pointer = (this.pointer + 1) % 12;
    return [];
  }

  cancel(name: string): void {}
}
```

```ts tests
const firedAt = (wheel: Wheel, seconds: number) => {
  const out: Record<string, number> = {};
  for (let s = 1; s <= seconds; s += 1) for (const name of wheel.tick()) out[name] = out[name] ? NaN : s;
  return out;
};
test('the timers in the figure fire after 2, 9 and 14 seconds', () => {
  const w = new Wheel();
  w.add('A', 2); w.add('B', 9); w.add('C', 14);
  assert.deepEqual(firedAt(w, 40), { A: 2, B: 9, C: 14 });
});
test('a delay of exactly one lap fires after 12 seconds, not at once and not after 24', () => {
  const w = new Wheel();
  w.add('lap', 12); w.add('two laps', 24);
  assert.deepEqual(firedAt(w, 60), { lap: 12, 'two laps': 24 });
});
test('every delay from 1 to 100 fires on time, and once', () => {
  const w = new Wheel();
  const expected: Record<string, number> = {};
  for (let d = 1; d <= 100; d += 1) { w.add(`t${d}`, d); expected[`t${d}`] = d; }
  assert.deepEqual(firedAt(w, 130), expected);
});
test('a timer can be added while the wheel is turning', () => {
  const w = new Wheel();
  firedAt(w, 7);
  w.add('later', 20);
  assert.deepEqual(firedAt(w, 40), { later: 20 });
});
test('a canceled timer does not fire', () => {
  const w = new Wheel();
  w.add('keep', 14); w.add('drop', 14); w.cancel('drop');
  assert.deepEqual(firedAt(w, 40), { keep: 14 });
});
test('a name can be used again after it was canceled', () => {
  const w = new Wheel();
  w.add('session 7', 5); w.cancel('session 7'); w.add('session 7', 9);
  assert.deepEqual(firedAt(w, 40), { 'session 7': 9 }, 'the user came back, and the session got a new timer');
});
```

```ts solution
class Wheel {
  private slots: { name: string; laps: number }[][] = Array.from({ length: 12 }, () => []);
  private pointer = 3;

  add(name: string, delay: number): void {
    this.slots[(this.pointer + delay) % 12].push({ name, laps: Math.floor((delay - 1) / 12) });
  }

  tick(): string[] {
    this.pointer = (this.pointer + 1) % 12;
    const slot = this.slots[this.pointer];
    const due = slot.filter((t) => t.laps === 0).map((t) => t.name);
    this.slots[this.pointer] = slot.filter((t) => t.laps > 0).map((t) => ({ ...t, laps: t.laps - 1 }));
    return due;
  }

  cancel(name: string): void {
    this.slots = this.slots.map((slot) => slot.filter((t) => t.name !== name));
  }
}
```

```ts wrong | Counts laps as delay / 12, so a delay of exactly one lap waits for two
class Wheel {
  private slots: { name: string; laps: number }[][] = Array.from({ length: 12 }, () => []);
  private pointer = 3;
  add(name: string, delay: number): void { this.slots[(this.pointer + delay) % 12].push({ name, laps: Math.floor(delay / 12) }); }
  tick(): string[] {
    this.pointer = (this.pointer + 1) % 12;
    const slot = this.slots[this.pointer];
    this.slots[this.pointer] = slot.filter((t) => t.laps > 0).map((t) => ({ ...t, laps: t.laps - 1 }));
    return slot.filter((t) => t.laps === 0).map((t) => t.name);
  }
  cancel(name: string): void { this.slots = this.slots.map((slot) => slot.filter((t) => t.name !== name)); }
}
```

```ts wrong | Has no laps, so a timer due in 14 seconds fires after 2
class Wheel {
  private slots: string[][] = Array.from({ length: 12 }, () => []);
  private pointer = 3;
  add(name: string, delay: number): void { this.slots[(this.pointer + delay) % 12].push(name); }
  tick(): string[] { this.pointer = (this.pointer + 1) % 12; return this.slots[this.pointer].splice(0); }
  cancel(name: string): void { this.slots = this.slots.map((slot) => slot.filter((n) => n !== name)); }
}
```

```ts wrong | Remembers canceled names for ever, so a new timer with the same name never fires
class Wheel {
  private slots: { name: string; laps: number }[][] = Array.from({ length: 12 }, () => []); private pointer = 3; private dead = new Set<string>();
  add(name: string, delay: number): void { this.slots[(this.pointer + delay) % 12].push({ name, laps: Math.ceil(delay / 12) - 1 }); }
  tick(): string[] {
    this.pointer = (this.pointer + 1) % 12; const out: string[] = []; const stay = [];
    for (const t of this.slots[this.pointer]) if (t.laps === 0) out.push(t.name); else { t.laps--; stay.push(t); }
    this.slots[this.pointer] = stay; return out.filter((n) => !this.dead.has(n));
  }
  cancel(name: string): void { this.dead.add(name); }
}
```

hint: When the pointer reaches a slot, a timer with no laps left fires. Any other loses one lap and stays.
hint: Try the edge by hand. With a delay of 12, the pointer comes back to the same slot after 12 ticks, and the timer must fire at that visit. So it has 0 laps to wait.
why: Adding and firing cost the same with ten timers and with ten million, because nothing is ever sorted. The wheel lives in memory, though. A reminder for next week belongs in a table with a `run_at` column, and the wheel holds only what is due in the next minute.

## code | workflow | Make a workflow that may crash after any step
see: determinism

`printPhotoBook` works until a worker dies. Then it charges twice, or refuses to continue because the code takes another path than the history. Fix it. The engine is the chapter's: finished steps are read back, and everything else runs again from the top.

In the tests, a worker dies after a step has had its effect and *before* its result is saved. The next worker starts a few minutes later. Orders placed before 18:00 go by express, for $31.00, and all others cost $25.00. An order counts as placed when its first worker starts, before anything else is done.

`world.charge(key, cents)` and `world.print(key, pdf, speed)` do nothing new when they see a key again.

```ts setup
type History = { step: string; result: unknown }[];
class Workflow {
  private cursor = 0;
  constructor(private history: History, private dieAfter = '') {}
  async step<T>(name: string, run: () => T | Promise<T>): Promise<T> {
    const recorded = this.history[this.cursor];
    if (recorded && recorded.step !== name) throw new Error(`history has "${recorded.step}" here, but the code ran "${name}"`);
    if (!recorded) {
      const result = await run();
      if (name === this.dieAfter) throw new Error('the worker died');       // the effect happened, the result is lost
      this.history.push({ step: name, result });
    }
    return this.history[this.cursor++].result as T;
  }
}
class World {
  charges = new Map<string, number>(); prints = new Map<string, string>();
  constructor(public clock: number) {}
  now(): number { return this.clock; }                                       // minutes since midnight
  render(orderId: number): string { return `books/${orderId}.pdf`; }
  charge(key: string, cents: number): string { if (!this.charges.has(key)) this.charges.set(key, cents); return `receipt-${key}`; }
  print(key: string, pdf: string, speed: string): string { if (!this.prints.has(key)) this.prints.set(key, `${pdf} ${speed}`); return 'printing'; }
}
const SIX_PM = 18 * 60;
```

```ts starter
async function printPhotoBook(wf: Workflow, world: World, orderId: number): Promise<string> {
  const pdf = await wf.step('render book', () => world.render(orderId));
  const express = world.now() < SIX_PM;
  if (express) await wf.step('reserve express slot', () => 'reserved');
  await wf.step('charge card', () => world.charge(crypto.randomUUID(), express ? 3100 : 2500));
  return wf.step('send to printer', () => world.print(crypto.randomUUID(), pdf, express ? 'express' : 'standard'));
}
```

```ts tests
async function order(startsAt: number, dieAfter: string[] = [], id = 7, world = new World(startsAt)) {
  const history: History = [];
  world.clock = startsAt;
  for (const step of [...dieAfter, '']) {
    try { await printPhotoBook(new Workflow(history, step), world, id); }
    catch (e) { if (!/worker died/.test(String(e))) throw e; }
    world.clock += 5;
  }
  return { world, steps: history.map((h) => h.step) };
}
const cents = (w: World) => [...w.charges.values()];
test('at 15:00 the book goes by express for $31.00, at 19:00 it costs $25.00', async () => {
  assert.deepEqual(cents((await order(15 * 60)).world), [3100]);
  assert.deepEqual(cents((await order(19 * 60)).world), [2500]);
});
test('a worker that dies after any step causes one charge and one book', async () => {
  for (const step of (await order(15 * 60)).steps) {
    const { world } = await order(15 * 60, [step]);
    assert.equal(world.charges.size, 1, `charges after a crash in "${step}"`);
    assert.equal(world.prints.size, 1, `printed books after a crash in "${step}"`);
  }
});
test('an order placed at 17:58 keeps its price and speed when the next worker starts after 18:00', async () => {
  for (const step of ['render book', 'charge card', 'send to printer']) {
    const { world } = await order(SIX_PM - 2, [step, step]);
    assert.deepEqual(cents(world), [3100], `cents charged after two crashes in "${step}"`);
    assert.deepEqual([...world.prints.values()], ['books/7.pdf express']);
  }
});
test('two different orders are two charges and two books', async () => {
  const { world } = await order(15 * 60, [], 7);
  await order(15 * 60, [], 8, world);
  assert.equal(world.charges.size, 2, 'charges');
  assert.equal(world.prints.size, 2, 'books');
});
```

```ts solution
async function printPhotoBook(wf: Workflow, world: World, orderId: number): Promise<string> {
  const placedAt = await wf.step('read the clock', () => world.now());
  const pdf = await wf.step('render book', () => world.render(orderId));
  const express = placedAt < SIX_PM;
  if (express) await wf.step('reserve express slot', () => 'reserved');
  await wf.step('charge card', () => world.charge(`order-${orderId}`, express ? 3100 : 2500));
  return wf.step('send to printer', () => world.print(`order-${orderId}`, pdf, express ? 'express' : 'standard'));
}
```

```ts wrong | Records the time, but makes a new key on every attempt, so the card is charged twice
async function printPhotoBook(wf: Workflow, world: World, orderId: number): Promise<string> {
  const placedAt = await wf.step('read the clock', () => world.now());
  const pdf = await wf.step('render book', () => world.render(orderId));
  const express = placedAt < SIX_PM;
  if (express) await wf.step('reserve express slot', () => 'reserved');
  await wf.step('charge card', () => world.charge(crypto.randomUUID(), express ? 3100 : 2500));
  return wf.step('send to printer', () => world.print(crypto.randomUUID(), pdf, express ? 'express' : 'standard'));
}
```

```ts wrong | Uses safe keys, but still reads the clock outside a step
async function printPhotoBook(wf: Workflow, world: World, orderId: number): Promise<string> {
  const pdf = await wf.step('render book', () => world.render(orderId));
  const express = world.now() < SIX_PM;
  if (express) await wf.step('reserve express slot', () => 'reserved');
  await wf.step('charge card', () => world.charge(`order-${orderId}`, express ? 3100 : 2500));
  return wf.step('send to printer', () => world.print(`order-${orderId}`, pdf, express ? 'express' : 'standard'));
}
```

```ts wrong | Reads the clock in a step, but only after the slow rendering
async function printPhotoBook(wf: Workflow, world: World, orderId: number): Promise<string> {
  const pdf = await wf.step('render book', () => world.render(orderId));
  const express = await wf.step('choose speed', () => world.now() < SIX_PM);
  if (express) await wf.step('reserve express slot', () => 'reserved');
  await wf.step('charge card', () => world.charge(`charge/${orderId}`, express ? 3100 : 2500));
  return wf.step('send to printer', () => world.print(`print/${orderId}`, pdf, express ? 'express' : 'standard'));
}
```

hint: Anything that could give another answer on the second run belongs inside a step: the clock, a random value, a call to another service.
hint: A step can run twice, because the worker may die between the effect and the save. The key has to be the same both times, so build it from the order's ID.
why: Replay asks for two separate habits. Deterministic code keeps the history and the program on the same path. Idempotency keys cover the one gap that the engine cannot close, between doing something and writing down that it was done.
