---
title: Run a queue that survives a bad day
minutes: 55
goal: Calculate a backlog, write a worker that treats failures differently, build a queue that keeps order per photo, and scale workers without overloading the database.
---
The photo app's upload service hands its work to a queue. On a good day any code works here. You will write the parts that matter when a burst arrives, a job takes two minutes, or one message fails every time.

Time in this lab moves only when the tests move it.

## number | backlog | Calculate the burst before it happens
see: backpressure

Notifications arrive at 300 a second. A concert ends, and for 20 minutes they arrive at 900 a second. Then it is 300 again. One notification takes 80 ms to process, and there are 40 consumers.

field: What the consumers can process || 500 || 0 || per second
field: Messages waiting when the burst ends || 480000 || 1% || messages
field: Wait of a message that arrives at that moment || 16 || 2% || minutes
field: Time until the queue is empty again || 40 || 2% || minutes
field: Consumers for 70% utilization at 300 a second || 35 || 0 || consumers

hint: One consumer finishes 1,000 ÷ 80 = 12.5 messages a second.
hint: During the burst the queue grows by what arrives minus what is processed. Afterward it shrinks by the difference the other way round.
hint: The message at the end of the queue waits until everything in front of it is processed, at full capacity.
why: A burst of 20 minutes is felt for an hour. The number a user feels is the 16 minutes of waiting, and an alert on "480,000 messages" would not have told you that.

## code | worker | Treat different failures differently
see: failures

Write `work(broker, message, steps)`. It runs a job of several steps, one after another. A step can take up to 20 seconds, and a job up to two minutes. The message was hidden for 30 seconds when you received it.

- Before each step, hide the message for another 30 seconds with `broker.hide(id, ms)`, which counts from now. Otherwise a second worker gets it while you are still busy.
- When all steps are done, call `broker.ack(id)`.
- If a step throws a `Permanent` error, no retry can help: call `broker.deadLetter(id, reason)` with the error's message at once.
- If it throws anything else, retry later. Hide the message for `WAITS[0]` after the first receive, `WAITS[1]` after the second, and so on. After the fifth receive, send it to the dead letters with the reason.

`message.receiveCount` is 1 on the first delivery.

```ts setup
const WAITS = [1_000, 10_000, 60_000, 300_000];
class Permanent extends Error {}
interface Message { id: string; receiveCount: number }
class Broker {
  private time = 0;
  visibleAt = 30_000;
  state: 'in flight' | 'deleted' | 'dead' = 'in flight';
  reason = '';
  /** Times at which another worker could have taken the message although the job was still running. */
  leaks: number[] = [];
  now(): number { return this.time; }
  /** Used by the jobs in the tests: time passes while a step runs. */
  pass(ms: number) { this.time += ms; if (this.visibleAt <= this.time) this.leaks.push(this.visibleAt); }
  hide(id: string, ms: number) { this.visibleAt = this.time + ms; }
  ack(id: string) { this.state = 'deleted'; }
  deadLetter(id: string, reason: string) { this.state = 'dead'; this.reason = reason; }
}
```

```ts starter
function work(broker: Broker, message: Message, steps: (() => void)[]) {
  broker.ack(message.id);
  for (const step of steps) step();
}
```

```ts tests
const run = (receiveCount: number, make: (broker: Broker) => (() => void)[]) => {
  const broker = new Broker();
  work(broker, { id: 'm1', receiveCount }, make(broker));
  return broker;
};
const slow = (n: number) => (broker: Broker) => Array.from({ length: n }, () => () => broker.pass(20_000));
test('a finished job is acknowledged, and only then', () => {
  let stateDuringWork = '';
  const broker = run(1, (b) => [() => { b.pass(100); stateDuringWork = b.state; }]);
  assert.equal(stateDuringWork, 'in flight', 'the message while the job was running');
  assert.equal(broker.state, 'deleted');
});
test('a job of two minutes is never given to a second worker', () => {
  const broker = run(1, slow(6));
  assert.deepEqual(broker.leaks, [], 'milliseconds at which the message became visible again');
  assert.equal(broker.state, 'deleted');
});
test('a timeout is retried later, and each time later still', () => {
  for (const [count, wait] of [[1, 1_000], [2, 10_000], [3, 60_000], [4, 300_000]]) {
    const broker = run(count, (b) => [() => { b.pass(5_000); throw new Error('database timeout'); }]);
    assert.equal(broker.state, 'in flight', `after receive ${count}`);
    assert.equal(broker.visibleAt - broker.now(), wait, `milliseconds until the next try, after receive ${count}`);
  }
});
test('the fifth failure goes to the dead letters, with its reason', () => {
  const broker = run(5, () => [() => { throw new Error('database timeout'); }]);
  assert.deepEqual([broker.state, broker.reason], ['dead', 'database timeout']);
});
test('a malformed message does not use up five attempts', () => {
  const broker = run(1, () => [() => { throw new Permanent('photo 871 has no file'); }]);
  assert.deepEqual([broker.state, broker.reason], ['dead', 'photo 871 has no file']);
});
test('a job that fails in the middle runs no further steps', () => {
  let later = 0;
  run(1, () => [() => { throw new Error('x'); }, () => { later += 1; }]);
  assert.equal(later, 0, 'steps that ran after the failed one');
});
```

```ts solution
function work(broker: Broker, message: Message, steps: (() => void)[]) {
  try {
    for (const step of steps) {
      broker.hide(message.id, 30_000);
      step();
    }
    broker.ack(message.id);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (error instanceof Permanent || message.receiveCount > WAITS.length) broker.deadLetter(message.id, reason);
    else broker.hide(message.id, WAITS[message.receiveCount - 1]);
  }
}
```

```ts wrong | Retries every error, also the ones that can never succeed
function work(broker: Broker, message: Message, steps: (() => void)[]) {
  try {
    for (const step of steps) { broker.hide(message.id, 30_000); step(); }
    broker.ack(message.id);
  } catch (error) {
    if (message.receiveCount >= 5) broker.deadLetter(message.id, (error as Error).message);
    else broker.hide(message.id, WAITS[message.receiveCount - 1]);
  }
}
```

```ts wrong | Relies on the first 30 seconds for a job that takes two minutes
function work(broker: Broker, message: Message, steps: (() => void)[]) {
  try {
    for (const step of steps) step();
    broker.ack(message.id);
  } catch (error) {
    if (error instanceof Permanent || message.receiveCount >= 5) broker.deadLetter(message.id, (error as Error).message);
    else broker.hide(message.id, WAITS[message.receiveCount - 1]);
  }
}
```

hint: One `try` around the loop and the acknowledgment is enough. Everything else is decided in the `catch`.
hint: `error instanceof Permanent` tells the two kinds of failure apart.
hint: The first wait is `WAITS[message.receiveCount - 1]`.
why: The dead letter carries its reason, so somebody can fix the cause without having to reproduce it. The growing waits matter as much: a thousand workers that retry at once are the last thing a struggling database needs.

## code | keyed-queue | Keep the order for each photo
see: ordering

Write a queue in which messages with the same `key` are delivered in order, one at a time, while different keys are processed in parallel.

- `send(message)` adds a message at the end.
- `receive(now)` returns the oldest message that may be handed out, or `undefined`. It hides that message until `now + timeout`. While a message is in flight, no later message with the same key may be handed out.
- `ack(id)` removes the message.

A message whose timeout has passed (`now` has reached that time) may be handed out again, still before later messages with its key.

```ts setup
interface Message { id: string; key: string }
```

```ts starter
class KeyedQueue {
  private messages: { message: Message; visibleAt: number }[] = [];
  constructor(private timeout: number) {}

  send(message: Message) {
    this.messages.push({ message, visibleAt: 0 });
  }

  receive(now: number): Message | undefined {
    const next = this.messages.find((m) => m.visibleAt <= now);
    if (next) next.visibleAt = now + this.timeout;
    return next?.message;
  }

  ack(id: string) {
    this.messages = this.messages.filter((m) => m.message.id !== id);
  }
}
```

```ts tests
/** The six messages from the chapter's figure. The letter is the photo. */
const figure = () => {
  const queue = new KeyedQueue(30_000);
  for (const id of ['A1', 'B1', 'A2', 'C1', 'B2', 'A3']) queue.send({ id, key: id[0] });
  return queue;
};
const ids = (queue: KeyedQueue, now: number, n: number) => Array.from({ length: n }, () => queue.receive(now)?.id);
test('three workers get three different photos', () => {
  assert.deepEqual(ids(figure(), 0, 4), ['A1', 'B1', 'C1', undefined], 'A2 must wait for A1, and B2 for B1');
});
test('the next message of a photo comes after the acknowledgment', () => {
  const queue = figure();
  ids(queue, 0, 3);
  queue.ack('A1');
  assert.deepEqual(ids(queue, 1, 2), ['A2', undefined]);
});
test('a worker that dies does not break the order', () => {
  const queue = figure();
  ids(queue, 0, 3);
  assert.equal(queue.receive(29_999), undefined, 'all three photos are still in flight');
  assert.equal(queue.receive(30_000)?.id, 'A1', 'A1 comes again before A2');
});
test('a message that keeps failing blocks its own photo only', () => {
  const queue = figure();
  const done: string[] = [];
  for (let now = 0; now < 300_000; now += 30_000) {
    for (let m = queue.receive(now); m; m = queue.receive(now)) {
      if (m.id === 'A2') continue; // this one always fails and is never acknowledged
      done.push(m.id);
      queue.ack(m.id);
    }
  }
  assert.deepEqual(done, ['A1', 'B1', 'C1', 'B2'], 'A3 must wait behind A2');
});
test('with many workers and photos, each photo stays in order', () => {
  const random = seeded(5);
  const queue = new KeyedQueue(1000);
  const sent = Array.from({ length: 400 }, (_, i) => ({ id: String(i), key: `photo-${Math.floor(random() * 20)}` }));
  sent.forEach((m) => queue.send(m));
  const busy: Message[] = []; const finished: Message[] = []; let most = 0;
  for (let now = 0; finished.length < 400 && now < 5000; now += 1) {
    for (let m = queue.receive(now); m; m = queue.receive(now)) busy.push(m);
    most = Math.max(most, busy.length);
    const [m] = busy.splice(Math.floor(random() * busy.length), 1);
    if (m) { queue.ack(m.id); finished.push(m); }
  }
  for (const key of new Set(sent.map((m) => m.key))) {
    assert.deepEqual(finished.filter((m) => m.key === key).map((m) => m.id), sent.filter((m) => m.key === key).map((m) => m.id), `order of ${key}`);
  }
  assert.equal(most, 20, 'photos in progress at the same time');
});
```

```ts solution
class KeyedQueue {
  private messages: { message: Message; visibleAt: number }[] = [];
  constructor(private timeout: number) {}

  send(message: Message) {
    this.messages.push({ message, visibleAt: 0 });
  }

  receive(now: number): Message | undefined {
    const seen = new Set<string>();
    for (const m of this.messages) {
      if (seen.has(m.message.key)) continue;
      seen.add(m.message.key); // only the first message of a key may go out
      if (m.visibleAt > now) continue;
      m.visibleAt = now + this.timeout;
      return m.message;
    }
    return undefined;
  }

  ack(id: string) {
    this.messages = this.messages.filter((m) => m.message.id !== id);
  }
}
```

```ts wrong | Allows one message in flight for the whole queue
class KeyedQueue {
  private messages: { message: Message; visibleAt: number }[] = [];
  constructor(private timeout: number) {}
  send(message: Message) { this.messages.push({ message, visibleAt: 0 }); }
  receive(now: number): Message | undefined {
    const first = this.messages[0];
    if (!first || first.visibleAt > now) return undefined;
    first.visibleAt = now + this.timeout;
    return first.message;
  }
  ack(id: string) { this.messages = this.messages.filter((m) => m.message.id !== id); }
}
```

```ts wrong | Puts a message that timed out at the end of the queue
class KeyedQueue {
  private messages: { message: Message; visibleAt: number }[] = [];
  constructor(private timeout: number) {}
  send(message: Message) { this.messages.push({ message, visibleAt: 0 }); }
  receive(now: number): Message | undefined {
    const late = this.messages.filter((m) => m.visibleAt > 0 && m.visibleAt <= now);
    this.messages = [...this.messages.filter((m) => !late.includes(m)), ...late.map((m) => ({ ...m, visibleAt: 0 }))];
    const flying = new Set(this.messages.filter((m) => m.visibleAt > now).map((m) => m.message.key));
    const next = this.messages.find((m) => m.visibleAt <= now && !flying.has(m.message.key));
    if (next) next.visibleAt = now + this.timeout;
    return next?.message;
  }
  ack(id: string) { this.messages = this.messages.filter((m) => m.message.id !== id); }
}
```

hint: Go through the messages from the oldest and remember which keys you have already passed.
hint: Only the first message of each key is a candidate. If it is in flight, the whole key has to wait.
why: A3 waits for as long as A2 fails, and that is correct: applying it early would break the order you asked for. It also means that one bad message can stop one customer for good. Order by key therefore always needs a delivery limit and a dead-letter queue.

## code | autoscale | Scale the workers on what users feel
see: backpressure

Every ten seconds your function decides how many workers should run. A change takes effect ten seconds later. One worker handles `RATE` messages a second. The database behind them takes the load of at most `MAX` workers.

Write `workersFor(stats)`, which returns a whole number from 1 to `MAX`. `stats` has `arrivalRate` (messages per second, measured over the last ten seconds), `waiting` (messages in the queue) and `oldestAge` (seconds). The simulation plays 50 minutes with a burst of four times the normal load. Keep the age of the oldest message at 60 seconds or less, and stay within the budget for worker time.

```ts setup
const RATE = 10;
const MAX = 60;
interface Stats { arrivalRate: number; waiting: number; oldestAge: number }
/** One number per ten seconds: how many messages arrive each second. */
function simulate(arrivals: number[], decide: (s: Stats) => number) {
  const queue: { at: number; n: number }[] = [];
  let workers = 10; let worstAge = 0; let workerSeconds = 0; let rate = arrivals[0]; let age = 0;
  arrivals.forEach((perSecond, i) => {
    const waiting = queue.reduce((s, b) => s + b.n, 0);
    const next = decide({ arrivalRate: rate, waiting, oldestAge: age });
    if (!Number.isInteger(next) || next < 1 || next > MAX) throw new Error(`minute ${(i / 6).toFixed(1)}: ${next} workers is not a whole number from 1 to ${MAX}`);
    queue.push({ at: i * 10, n: perSecond * 10 });
    let can = workers * RATE * 10;
    while (can > 0 && queue.length) { const take = Math.min(can, queue[0].n); queue[0].n -= take; can -= take; if (queue[0].n === 0) queue.shift(); }
    age = queue.length ? (i + 1) * 10 - queue[0].at : 0;
    worstAge = Math.max(worstAge, age);
    workerSeconds += workers * 10;
    workers = next;
    rate = perSecond;
  });
  return { worstAge, workerSeconds, left: queue.reduce((s, b) => s + b.n, 0) };
}
const steps = (minutes: number, perSecond: number) => Array.from({ length: minutes * 6 }, () => perSecond);
const CONCERT = [...steps(10, 100), ...steps(10, 400), ...steps(30, 100)];
```

```ts starter
function workersFor(stats: Stats): number {
  return stats.waiting > 10_000 ? MAX : 10; // an alarm on queue depth
}
```

```ts tests
test('during the concert nobody waits longer than a minute', () => {
  const { worstAge } = simulate(CONCERT, workersFor);
  assert.ok(worstAge <= 60, `the oldest message was ${worstAge} seconds old`);
});
test('worker time stays within the budget', () => {
  const { workerSeconds } = simulate(CONCERT, workersFor);
  assert.ok(workerSeconds <= 72_000, `${workerSeconds} worker seconds, and the budget is 72,000. The work itself needs 48,000`);
});
test('the queue is empty at the end', () => { assert.equal(simulate(CONCERT, workersFor).left, 0, 'messages left'); });
test('a slow rise is followed as well', () => {
  const rise = Array.from({ length: 180 }, (_, i) => 50 + i * 2);
  const { worstAge, workerSeconds } = simulate(rise, workersFor);
  assert.ok(worstAge <= 60, `the oldest message was ${worstAge} seconds old`);
  assert.ok(workerSeconds <= 62_000, `${workerSeconds} worker seconds, and the budget is 62,000`);
});
test('more load than the database can take still gives at most 60 workers', () => {
  const { left } = simulate([...steps(5, 900), ...steps(20, 50)], workersFor);
  assert.equal(left, 0, 'messages left after the load is gone');
});
test('at night one worker is enough', () => { assert.ok(workersFor({ arrivalRate: 0, waiting: 0, oldestAge: 0 }) <= 2); });
```

```ts solution
function workersFor(stats: Stats): number {
  const forArrivals = stats.arrivalRate / (RATE * 0.75);
  const forBacklog = stats.waiting / (RATE * 60); // clear what is waiting within a minute
  return Math.min(MAX, Math.max(1, Math.ceil(forArrivals + forBacklog)));
}
```

```ts wrong | Matches the arrival rate exactly and never catches up
function workersFor(stats: Stats): number {
  return Math.min(MAX, Math.max(1, Math.ceil(stats.arrivalRate / RATE)));
}
```

```ts wrong | Plays safe with the maximum at all times
function workersFor(stats: Stats): number {
  return stats.arrivalRate === 0 ? 1 : MAX;
}
```

```ts wrong | Reacts to the backlog only, not to what is arriving
function workersFor(stats: Stats): number {
  return Math.min(MAX, Math.max(1, Math.ceil(stats.waiting / (RATE * 60))));
}
```

hint: You need workers for two jobs: what keeps arriving, and what is already waiting. Add the two.
hint: Workers at 100% never catch up. Aim for about 75% for the arrivals.
hint: To clear the waiting messages within a minute you need `waiting / (RATE * 60)` extra workers.
why: The starter looks reasonable, and after the concert its queue never empties: 5,000 messages stay below the alarm, and from then on every message is late. Depth alone says little: 10,000 messages are 17 seconds of work for 60 workers and more than 16 minutes for one. The limit of 60 matters too, because a scaler without it clears the queue by breaking the database.
