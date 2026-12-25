---
title: Resume a dropped stream without losing a token
minutes: 40
goal: Frame events as SSE, replay them from a cursor and survive Slack's retries and a late approval.
---
A user on a train watches the agent answer. The tunnel drops the connection at event 4. Meanwhile the agent wants to delete five records and needs a yes.

The buffer and the channel are small objects in memory. No server or Slack account is involved.

## code | frames | Speak Server-Sent Events
see: mental-model

Write `frame(id, type, data)`. It returns one SSE event: an `id:` line, an `event:` line and one `data:` line with `data` as JSON, then a blank line. Every line ends with `\n`.

```ts starter
function frame(id: number, type: string, data: object): string {
  return `data: ${JSON.stringify(data)}\n`;
}
```

```ts tests
test('the three fields and the blank line', () => {
  const lines = frame(7, 'text-delta', { text: 'hi' }).split('\n');
  assert.equal(lines.length, 5, 'three lines, one blank line, and nothing after it');
  assert.deepEqual(lines.slice(3), ['', ''], 'the event ends with a blank line');
  const field = (name: string) => lines.find((l) => l.startsWith(name + ':'))?.slice(name.length + 1).replace(/^ /, '');
  assert.equal(field('id'), '7');
  assert.equal(field('event'), 'text-delta');
  assert.equal(field('data'), '{"text":"hi"}');
});
test('a newline inside the text does not break the frame', () => {
  const out = frame(1, 'text-delta', { text: 'a\n\nb' });
  assert.equal(out.split('\n\n').length, 2, 'the event ends early');
});
```

```ts solution
function frame(id: number, type: string, data: object): string {
  return `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}
```

```ts wrong | Ends the event after one newline, so the browser never dispatches it
function frame(id: number, type: string, data: object): string {
  return `id: ${id}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n`;
}
```

hint: A blank line is what tells the browser that the event is complete.
why: The `id:` line is what the browser sends back as Last-Event-ID when it reconnects.

## code | replay | Replay from the cursor, and own up to gaps
see: check-yourself

The buffer keeps only the newest `capacity` events. Write `buffer(capacity)` with `publish(text)`, which returns the new event's id (1, 2, 3…), and `since(cursor)`, which returns `{ events, missed }`: the kept events with an id above `cursor`, and how many events above `cursor` have already been thrown away.

```ts setup
interface Ev { id: number; text: string }
interface Buf { publish(text: string): number; since(cursor: number): { events: Ev[]; missed: number } }
const fill = (b: Buf, n: number) => { for (let i = 1; i <= n; i++) b.publish('t' + i); return b; };
```

```ts starter
function buffer(capacity: number): Buf {
  const kept: Ev[] = [];
  return {
    publish: (text) => kept.push({ id: kept.length + 1, text }),
    since: () => ({ events: kept, missed: 0 }),
  };
}
```

```ts tests
test('a client at 4 gets 5 and 6 only', () => {
  const r = fill(buffer(10), 6).since(4);
  assert.deepEqual(r.events.map((e) => e.id), [5, 6]);
  assert.equal(r.missed, 0);
});
test('ids keep rising after old events are dropped', () => {
  const b = fill(buffer(3), 5);
  assert.equal(b.publish('x'), 6);
});
test('a client that was away too long is told what it lost', () => {
  const r = fill(buffer(3), 10).since(4);
  assert.deepEqual(r.events.map((e) => e.id), [8, 9, 10]);
  assert.equal(r.missed, 3);
});
test('a client that is up to date gets nothing', () => {
  assert.deepEqual(fill(buffer(3), 10).since(10), { events: [], missed: 0 });
});
```

```ts solution
function buffer(capacity: number): Buf {
  const kept: Ev[] = [];
  let last = 0;
  return {
    publish(text) {
      kept.push({ id: ++last, text });
      if (kept.length > capacity) kept.shift();
      return last;
    },
    since(cursor) {
      const oldest = kept[0]?.id ?? last + 1;
      return { events: kept.filter((e) => e.id > cursor), missed: Math.max(0, oldest - cursor - 1) };
    },
  };
}
```

```ts wrong | Replays what is left and says nothing about the gap
function buffer(capacity: number): Buf {
  const kept: Ev[] = [];
  let last = 0;
  return {
    publish(text) {
      kept.push({ id: ++last, text });
      if (kept.length > capacity) kept.shift();
      return last;
    },
    since: (cursor) => ({ events: kept.filter((e) => e.id > cursor), missed: 0 }),
  };
}
```

hint: Keep a counter for ids that is separate from the array length.
why: A silent gap turns "do not delete" into "delete". A client told about a gap can reload the whole turn.

## code | ack | Acknowledge once, run once, expire approvals
see: failure-modes

Write `inbox()` with two methods:

- `receive(eventId)`: what the webhook handler does with a delivery. Return `'start'` the first time, so that the caller queues the work and answers 200 at once, and `'duplicate'` for a retry of the same id
- `approve(askedAt, now)`: return `'run'`, or `'expired'` when more than 15 minutes (900,000 ms) have passed

```ts setup
interface Inbox { receive(eventId: string): 'start' | 'duplicate'; approve(askedAt: number, now: number): 'run' | 'expired' }
```

```ts starter
function inbox(): Inbox {
  return {
    receive: () => 'start',
    approve: () => 'run',
  };
}
```

```ts tests
test("Slack's retry does not start a second turn", () => {
  const i = inbox();
  assert.equal(i.receive('Ev01'), 'start');
  assert.equal(i.receive('Ev01'), 'duplicate');
  assert.equal(i.receive('Ev02'), 'start');
  assert.equal(i.receive('Ev01'), 'duplicate', 'a retry can arrive after other events');
});
test('an approval clicked in time runs', () => {
  assert.equal(inbox().approve(0, 900000), 'run');
});
test('a button clicked the next morning does nothing', () => {
  assert.equal(inbox().approve(0, 900001), 'expired');
});
test('the clock starts when the agent asks', () => {
  assert.equal(inbox().approve(5000000, 5000000 + 600000), 'run', 'ten minutes after the question');
  assert.equal(inbox().approve(5000000, 5000000 + 900001), 'expired');
});
```

```ts solution
function inbox(): Inbox {
  const seen = new Set<string>();
  return {
    receive(eventId) {
      if (seen.has(eventId)) return 'duplicate';
      seen.add(eventId);
      return 'start';
    },
    approve: (askedAt, now) => (now - askedAt > 900000 ? 'expired' : 'run'),
  };
}
```

```ts wrong | Remembers only the last event, so a late retry starts again
function inbox(): Inbox {
  let last = '';
  return {
    receive(eventId) {
      if (eventId === last) return 'duplicate';
      last = eventId;
      return 'start';
    },
    approve: (askedAt, now) => (now - askedAt > 900000 ? 'expired' : 'run'),
  };
}
```

hint: A set of ids. In production it lives in a database with a unique constraint, so that two servers agree.
why: Acknowledge within Slack's 3 seconds and most retries never happen. The id check covers the ones that do.
