---
title: Harden the URL shortener
minutes: 35
goal: Choose a redirect's headers, ride out a coordinator outage with spare counter ranges, and count clicks exactly through an aggregator crash.
---
The shortener is live: 100 million new links a day, 10 billion redirects. Product has asked for three changes, and each one touches a place where the chapter said the design bends.

## number | ten-times | Run the code space forward
see: estimates

Traffic grows to **1 billion new links a day**. A code of 7 characters from 62 letters and digits has 62^7 possibilities, and a code of 8 has 62^8.

field: Days until the 7-character space is full || 3522 || 1% || days
field: Years until the 8-character space is full, at the same rate || 598 || 2% || years

hint: 62^7 is about 3.52 trillion, and 62^8 is 62 times as many.
hint: Divide the space by the links made in a day. A year is 365 days.
why: Seven characters would be gone in under ten years, and one more character buys six centuries. Old codes keep working, because a 7-character and an 8-character code can never be equal.

## text | redirect | Write the redirect response
see: redirects

The code `aZ3kQ9x` points to `https://example.com/reports/q3`. Write the response to `GET /aZ3kQ9x` that meets all of these:

- A browser that clicks again within five seconds does **not** ask the server again.
- A deleted link stops working in every browser within one minute.
- A CDN or other shared cache never stores the redirect.

The starter is what a colleague shipped.

```http starter
HTTP/1.1 301 Moved Permanently
Location: https://example.com/reports/q3
```

```ts tests
const lines = answer.trim().split(/\r?\n/);
const status = Number(lines[0].split(/\s+/)[1]);
const header = (name: string) => lines.slice(1).find((l) => l.toLowerCase().startsWith(name + ':'))?.slice(name.length + 1).trim() ?? '';
const directives = header('cache-control').toLowerCase().split(',').map((d) => d.trim()).filter(Boolean);
const maxAge = Number(directives.find((d) => d.startsWith('max-age='))?.slice(8) ?? NaN);

test('it is a redirect to the long URL', () => {
  assert.ok([301, 302, 303, 307, 308].includes(status), 'the status line needs a redirect code');
  assert.equal(header('location'), 'https://example.com/reports/q3');
});
test('a repeat click is answered by the browser itself', () => {
  assert.ok(!directives.includes('no-store') && !directives.includes('no-cache'), 'this sends every click back to the server');
  assert.ok(maxAge >= 5, 'say how long the browser may reuse the answer: five seconds or more');
});
test('a deleted link stops within a minute', () => {
  assert.ok(maxAge <= 60, 'with no max-age, or a long one, browsers keep following a deleted link');
  assert.ok(!directives.some((d) => d.startsWith('stale-')), 'this lets the browser follow the link after its minute is over');
});
test('shared caches may not store it', () => {
  assert.ok(directives.includes('private'), 'a CDN could store this and keep serving it after a delete');
  assert.ok(!directives.includes('public') && !directives.some((d) => d.startsWith('s-maxage')), 'nothing may invite a shared cache to store it');
});
```

```http solution
HTTP/1.1 301 Moved Permanently
Location: https://example.com/reports/q3
Cache-Control: private, max-age=60
```

```http wrong | Turns caching off, so every click comes back
HTTP/1.1 302 Found
Location: https://example.com/reports/q3
Cache-Control: no-store
```

```http wrong | Bounds the time but lets a CDN keep the redirect
HTTP/1.1 301 Moved Permanently
Location: https://example.com/reports/q3
Cache-Control: public, max-age=60
```

hint: One header carries both rules: who may store the response, and for how long.
hint: `private` allows the browser and forbids shared caches.
why: With a lifetime written down, the status code no longer decides what the browser does. A bare 301 can be kept indefinitely, which no later delete on your side can undo.

## code | spare-range | Keep a spare counter range
see: keys

Creates must survive a short outage of the range coordinator. Finish `CodeServer`:

- `nextNumber()` returns a counter value that no server has returned before.
- When **fewer than `lowWater`** values are left in the current range and there is no spare, lease a spare in advance. Keep at most one spare.
- `lease()` throws while the coordinator is down. That must not fail a request while the server still holds a value. Try again on a later call.
- With no value left anywhere, let the error out.
- `restart()` forgets everything, as a crashed process would.

```ts setup
type Range = { start: number; end: number }; // end is not included
class Coordinator {
  private next = 0;
  down = false;
  leases = 0;
  constructor(readonly size: number) {}
  lease(): Range {
    if (this.down) throw new Error('coordinator is down');
    this.leases += 1;
    const start = this.next;
    this.next += this.size;
    return { start, end: this.next };
  }
}
```

```ts starter
class CodeServer {
  private current: Range = { start: 0, end: 0 };

  constructor(private coordinator: Coordinator, private lowWater: number) {}

  nextNumber(): number {
    if (this.current.start === this.current.end) this.current = this.coordinator.lease();
    return this.current.start++;
  }

  restart() {
    this.current = { start: 0, end: 0 };
  }
}
```

```ts tests
const take = (s: CodeServer, n: number) => Array.from({ length: n }, () => s.nextNumber());

test('two servers never hand out the same value', () => {
  const c = new Coordinator(100);
  const a = new CodeServer(c, 20);
  const b = new CodeServer(c, 20);
  const all: number[] = [];
  for (let i = 0; i < 500; i += 1) all.push(a.nextNumber(), b.nextNumber());
  assert.equal(new Set(all).size, all.length);
});
test('an outage that starts near the end of a range fails no request', () => {
  const c = new Coordinator(100);
  const server = new CodeServer(c, 20);
  take(server, 90); // 10 left, so the spare is already held
  c.down = true;
  assert.equal(new Set(take(server, 110)).size, 110);
});
test('the spare is one range, not a hoard', () => {
  const c = new Coordinator(100);
  take(new CodeServer(c, 20), 1000);
  assert.ok(c.leases <= 11, `asked for ${c.leases} ranges to hand out 1,000 values`);
});
test('no spare is taken while plenty is left', () => {
  const c = new Coordinator(100);
  take(new CodeServer(c, 20), 80);
  assert.equal(c.leases, 1, 'exactly 20 values are left, and 20 is not fewer than 20');
});
test('a failed early lease is tried again once the coordinator is back', () => {
  const c = new Coordinator(100);
  const server = new CodeServer(c, 20);
  take(server, 50);
  c.down = true;
  take(server, 40);
  c.down = false;
  take(server, 1);
  c.down = true;
  assert.equal(take(server, 100).length, 100);
});
test('with nothing left, the error comes out', () => {
  const c = new Coordinator(10);
  c.down = true;
  assert.throws(() => new CodeServer(c, 2).nextNumber());
});
test('after a restart the values are new ones', () => {
  const c = new Coordinator(100);
  const server = new CodeServer(c, 20);
  const before = take(server, 90);
  server.restart();
  const after = take(server, 90);
  assert.ok(after.every((n) => !before.includes(n) && n >= 200), 'the old range and its spare are both lost');
});
```

```ts solution
class CodeServer {
  private current: Range = { start: 0, end: 0 };
  private spare: Range | null = null;

  constructor(private coordinator: Coordinator, private lowWater: number) {}

  nextNumber(): number {
    if (this.current.start === this.current.end) {
      this.current = this.spare ?? this.coordinator.lease();
      this.spare = null;
    }
    const value = this.current.start++;
    if (this.current.end - this.current.start < this.lowWater && !this.spare) {
      try {
        this.spare = this.coordinator.lease();
      } catch {
        // Still holding values. The next call tries again.
      }
    }
    return value;
  }

  restart() {
    this.current = { start: 0, end: 0 };
    this.spare = null;
  }
}
```

```ts wrong | Lets a failed early lease fail a request that had a value
class CodeServer {
  private current: Range = { start: 0, end: 0 };
  private spare: Range | null = null;
  constructor(private coordinator: Coordinator, private lowWater: number) {}
  nextNumber(): number {
    if (this.current.start === this.current.end) {
      this.current = this.spare ?? this.coordinator.lease();
      this.spare = null;
    }
    if (this.current.end - this.current.start <= this.lowWater && !this.spare) this.spare = this.coordinator.lease();
    return this.current.start++;
  }
  restart() { this.current = { start: 0, end: 0 }; this.spare = null; }
}
```

```ts wrong | Keeps the spare across a restart, though memory is gone
class CodeServer {
  private current: Range = { start: 0, end: 0 };
  private spare: Range | null = null;
  constructor(private coordinator: Coordinator, private lowWater: number) {}
  nextNumber(): number {
    if (this.current.start === this.current.end) {
      this.current = this.spare ?? this.coordinator.lease();
      this.spare = null;
    }
    const value = this.current.start++;
    if (this.current.end - this.current.start < this.lowWater && !this.spare) {
      try { this.spare = this.coordinator.lease(); } catch {}
    }
    return value;
  }
  restart() { this.current = { start: 0, end: 0 }; }
}
```

hint: Hand out the value first, then look at what is left and decide whether to lease.
hint: Put the early `lease()` in a `try`. The one you need right now stays outside it.
why: A spare turns a coordinator outage from "creates fail when the range ends" into "creates carry on for a whole extra range". The price is that a crash now wastes up to two ranges, which costs code space and never correctness.

## code | exact-counts | Count clicks exactly through a crash
see: analytics

A customer is billed per click, so counts must be exact. The aggregator reads the click log from an offset and writes counts to a store. It can crash between any two writes, and then a new one starts from whatever the store says.

Write `aggregate(log, store, batch)`. Starting at `store.offset`, it takes up to `batch` clicks at a time until the log is used up, counts them by `code` and minute (`Math.floor(at / 60)`), and saves. Use the key `code@minute`. Every call to `store.write` is atomic: either all of it happens, with the offset, or none of it.

There is no starter code: write it from the rules above. The checks call `aggregate` and then read the store, sometimes after making it crash, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Click = { code: string; at: number }; // at is in seconds
class CountStore {
  counts = new Map<string, number>();
  offset = 0;
  writes = 0;
  crashAfter = Infinity;
  write(add: Map<string, number>, offset?: number) {
    if (this.writes >= this.crashAfter) throw new Error('crash');
    this.writes += 1;
    for (const [key, n] of add) this.counts.set(key, (this.counts.get(key) ?? 0) + n);
    if (offset !== undefined) this.offset = offset;
  }
}
```

```ts starter
// There is no starter code. Write aggregate(log: Click[], store: CountStore, batch: number): void.
```

```ts tests
const log: Click[] = Array.from({ length: 1000 }, (_, i) => ({ code: i % 5 === 0 ? 'b' : 'a', at: i / 4 }));
const total = (s: CountStore) => [...s.counts.values()].reduce((x, y) => x + y, 0);

test('counts each click once, by code and minute', () => {
  const store = new CountStore();
  aggregate(log, store, 100);
  assert.equal(total(store), 1000);
  assert.equal(store.counts.get('a@0'), 192);
  assert.equal(store.counts.get('b@0'), 48);
});
test('writes once a batch, not once a click', () => {
  const store = new CountStore();
  aggregate(log, store, 100);
  assert.ok(store.writes <= 10, `${store.writes} writes for 10 batches`);
});
test('a crash and a restart neither lose nor repeat a click', () => {
  for (let crash = 0; crash < 10; crash += 1) {
    const store = new CountStore();
    store.crashAfter = crash;
    assert.throws(() => aggregate(log, store, 100));
    store.crashAfter = Infinity;
    aggregate(log, store, 100);
    assert.equal(total(store), 1000, `crash after ${crash} writes`);
  }
});
test('running again with nothing new changes nothing', () => {
  const store = new CountStore();
  aggregate(log, store, 100);
  aggregate(log, store, 100);
  assert.equal(total(store), 1000);
});
test('a short last batch does not skip the clicks that come next', () => {
  const store = new CountStore();
  aggregate(log.slice(0, 250), store, 100);
  assert.equal(total(store), 250);
  aggregate(log.slice(0, 330), store, 100);
  assert.equal(total(store), 330, 'the offset must end at the last click read, not a whole batch further on');
});
```

```ts solution
function aggregate(log: Click[], store: CountStore, batch: number) {
  while (store.offset < log.length) {
    const part = log.slice(store.offset, store.offset + batch);
    const add = new Map<string, number>();
    for (const click of part) {
      const key = `${click.code}@${Math.floor(click.at / 60)}`;
      add.set(key, (add.get(key) ?? 0) + 1);
    }
    store.write(add, store.offset + part.length);
  }
}
```

```ts wrong | Saves the counts and the offset in two writes
function aggregate(log: Click[], store: CountStore, batch: number) {
  while (store.offset < log.length) {
    const part = log.slice(store.offset, store.offset + batch);
    const add = new Map<string, number>();
    for (const click of part) {
      const key = `${click.code}@${Math.floor(click.at / 60)}`;
      add.set(key, (add.get(key) ?? 0) + 1);
    }
    store.write(add);
    store.write(new Map(), store.offset + part.length);
  }
}
```

```ts wrong | Moves the offset by a whole batch even when the last one was short
function aggregate(log: Click[], store: CountStore, batch: number) {
  while (store.offset < log.length) {
    const add = new Map<string, number>();
    for (const click of log.slice(store.offset, store.offset + batch)) {
      const key = `${click.code}@${Math.floor(click.at / 60)}`;
      add.set(key, (add.get(key) ?? 0) + 1);
    }
    store.write(add, store.offset + batch);
  }
}
```

```ts wrong | Writes one click at a time and never saves the offset
function aggregate(log: Click[], store: CountStore, batch: number) {
  for (const click of log) {
    store.write(new Map([[`${click.code}@${Math.floor(click.at / 60)}`, 1]]));
  }
}
```

hint: Read the next batch from `store.offset`, not from a variable of your own.
hint: Build one `Map` for the batch and pass it to `write` together with the new offset.
why: Once the counts and the position move in one atomic write, a restart resumes exactly where the data stops. Saved separately, a crash between them counts a whole batch twice, and the customer pays for it.
