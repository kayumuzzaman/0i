---
title: Turn lossy packets into a stream, and keep the connection
minutes: 45
goal: Count the round trips of a cold connection, write the receiver that puts lost and repeated packets in order, build a pool that never hands out a dead connection, and choose a transport for seven jobs.
---
A transport protocol makes a promise on top of a network that promises nothing. In this lab you keep that promise yourself, and you pay for it: with round trips at the start, with waiting when a packet is lost, and with connections that die without telling you.

## code | slowstart | Count the round trips on a cold connection
see: flow-congestion

A new connection may send `window` packets in the first round trip and doubles that number in every round trip that follows. A packet carries 1,460 bytes. Nothing is lost.

Write `roundTrips(bytes, window)`, the number of round trips until the whole response has been sent. A response of 0 bytes still needs one, because the status line has to arrive.

Then write `coldPenalty(bytes, rtt)`: how many milliseconds longer the response takes on a new connection with a window of 10 than on a warm one whose window has grown to 160 packets. Count only the round trips for the response, not the handshakes.

```ts setup
const PACKET = 1460;
```

```ts starter
function roundTrips(bytes: number, window = 10): number {
  return Math.ceil(bytes / (window * PACKET)); // the same amount every time?
}

function coldPenalty(bytes: number, rtt: number): number {
  return 0;
}
```

```ts tests
test('the first 14.6 KB arrive in one round trip, and one byte more needs another round trip', () => {
  assert.equal(roundTrips(14600), 1);
  assert.equal(roundTrips(14601), 2);
});
test('50 KB and 100 KB both need three', () => {
  assert.equal(roundTrips(50_000), 3);
  assert.equal(roundTrips(100_000), 3, '14.6 + 29.2 + 58.4 KB is enough');
});
test('1 MB needs seven round trips and not seventy', () => { assert.equal(roundTrips(1_000_000), 7); });
test('a warm connection with a window of 160 packets sends 200 KB in one', () => { assert.equal(roundTrips(200_000, 160), 1); });
test('an empty answer is still an answer', () => { assert.equal(roundTrips(0), 1); });
test('at 80 ms per round trip, a cold connection makes 100 KB 160 ms slower', () => {
  assert.equal(coldPenalty(100_000, 80), 160);
  assert.equal(coldPenalty(10_000, 80), 0, 'a small response does not notice');
  assert.equal(coldPenalty(1_000_000, 200), 800, 'seven round trips against three');
});
```

```ts solution
function roundTrips(bytes: number, window = 10): number {
  let trips = 1;
  let sent = window * PACKET;
  for (let w = window * 2; sent < bytes; w *= 2) {
    sent += w * PACKET;
    trips += 1;
  }
  return trips;
}

function coldPenalty(bytes: number, rtt: number): number {
  return (roundTrips(bytes, 10) - roundTrips(bytes, 160)) * rtt;
}
```

```ts wrong | Doubles the total instead of the window, which is one round trip too many at 100 KB
function roundTrips(bytes: number, window = 10): number {
  let trips = 1;
  for (let sent = window * PACKET; sent < bytes; sent *= 2) trips += 1;
  return trips;
}
function coldPenalty(bytes: number, rtt: number): number { return (roundTrips(bytes, 10) - roundTrips(bytes, 160)) * rtt; }
```

```ts wrong | Lets the empty answer arrive without a round trip
function roundTrips(bytes: number, window = 10): number {
  let trips = 0; let sent = 0;
  for (let w = window; sent < bytes; w *= 2) { sent += w * PACKET; trips += 1; }
  return trips;
}
function coldPenalty(bytes: number, rtt: number): number { return (roundTrips(bytes, 10) - roundTrips(bytes, 160)) * rtt; }
```

hint: Keep two numbers: how much has been sent, and how large the next window is. Only the window doubles.
hint: After n round trips, `window * (2 ** n - 1)` packets have been sent.
why: 14.6 KB is the size that matters for the start of a page, whatever the speed of the line. Everything your page needs before it can draw should fit in it. And the last test shows what is lost at every deploy: all the warm connections, at the same moment.

## code | receiver | Put the stream back in order
see: hol

Write the receiving half of TCP. Each packet carries the number of its first byte and some text, one character per byte. The stream starts at byte 0.

`receive(seq, text)` returns three things:

- `delivered`: the text that can now go to the application, in order, each byte once
- `ack`: the number of the next byte you expect
- `window`: how many more bytes fit in the buffer. Its size is `buffer` bytes, and it holds only bytes that wait behind a gap

Packets may arrive twice, out of order, or cut differently the second time. A byte that lies `buffer` or more past the next expected byte does not fit. Drop it.

```ts starter
class Receiver {
  constructor(private buffer: number) {}

  receive(seq: number, text: string): { delivered: string; ack: number; window: number } {
    return { delivered: text, ack: seq + text.length, window: this.buffer };
  }
}
```

```ts tests
test('packets in order go straight through', () => {
  const r = new Receiver(100);
  assert.deepEqual(r.receive(0, 'GET /pho'), { delivered: 'GET /pho', ack: 8, window: 100 });
  assert.deepEqual(r.receive(8, 'tos/42'), { delivered: 'tos/42', ack: 14, window: 100 });
});
test('packet 2 is lost: 3, 4 and 5 have to wait, and the ack does not move', () => {
  const r = new Receiver(100);
  assert.equal(r.receive(0, 'AAAA').delivered, 'AAAA');
  assert.deepEqual(r.receive(8, 'CCCC'), { delivered: '', ack: 4, window: 96 }, 'packet 3');
  assert.deepEqual(r.receive(12, 'DDDD'), { delivered: '', ack: 4, window: 92 }, 'packet 4');
  assert.deepEqual(r.receive(16, 'EEEE'), { delivered: '', ack: 4, window: 88 }, 'packet 5');
  assert.deepEqual(r.receive(4, 'BBBB'), { delivered: 'BBBBCCCCDDDDEEEE', ack: 20, window: 100 }, 'packet 2, sent again, releases them all');
});
test('a packet that arrives twice is delivered once', () => {
  const r = new Receiver(100);
  r.receive(0, 'pay 42;');
  assert.deepEqual(r.receive(0, 'pay 42;'), { delivered: '', ack: 7, window: 100 });
});
test('a second attempt may be cut differently', () => {
  const r = new Receiver(100);
  r.receive(0, 'abc'); r.receive(6, 'ghi');
  assert.deepEqual(r.receive(2, 'cdefgh'), { delivered: 'defghi', ack: 9, window: 100 }, 'old bytes at the front, known ones at the back');
});
test('what does not fit in the buffer is dropped, not kept in secret', () => {
  const r = new Receiver(4);
  assert.deepEqual(r.receive(2, 'cdef'), { delivered: '', ack: 0, window: 2 }, 'bytes 2 and 3 fit, bytes 4 and 5 do not');
  assert.deepEqual(r.receive(0, 'ab'), { delivered: 'abcd', ack: 4, window: 4 });
  assert.equal(r.receive(4, 'ef').delivered, 'ef', 'the sender sends them again');
});
```

```ts solution
class Receiver {
  private next = 0;
  private held = new Map<number, string>();
  constructor(private buffer: number) {}

  receive(seq: number, text: string): { delivered: string; ack: number; window: number } {
    [...text].forEach((byte, i) => {
      const at = seq + i;
      if (at >= this.next && at < this.next + this.buffer) this.held.set(at, byte);
    });
    let delivered = '';
    for (let byte = this.held.get(this.next); byte !== undefined; byte = this.held.get(this.next)) {
      delivered += byte;
      this.held.delete(this.next);
      this.next += 1;
    }
    return { delivered, ack: this.next, window: this.buffer - this.held.size };
  }
}
```

```ts wrong | Acknowledges the highest byte it has seen, so the lost packet is never sent again
class Receiver {
  private next = 0; private seen = 0; private held = new Map<number, string>();
  constructor(private buffer: number) {}
  receive(seq: number, text: string): { delivered: string; ack: number; window: number } {
    [...text].forEach((b, i) => { const at = seq + i; if (at >= this.next && at < this.next + this.buffer) { this.held.set(at, b); this.seen = Math.max(this.seen, at + 1); } });
    let delivered = '';
    while (this.held.has(this.next)) { delivered += this.held.get(this.next); this.held.delete(this.next); this.next += 1; }
    return { delivered, ack: this.seen, window: this.buffer - this.held.size };
  }
}
```

```ts wrong | Keeps whole packets by their first byte, so one that was cut differently gets stuck
class Receiver {
  private next = 0; private held = new Map<number, string>();
  constructor(private buffer: number) {}
  receive(seq: number, text: string): { delivered: string; ack: number; window: number } {
    if (seq >= this.next && seq + text.length <= this.next + this.buffer) this.held.set(seq, text);
    let delivered = '';
    while (this.held.has(this.next)) { const t = this.held.get(this.next)!; this.held.delete(this.next); delivered += t; this.next += t.length; }
    return { delivered, ack: this.next, window: this.buffer - [...this.held.values()].join('').length };
  }
}
```

hint: Keep single bytes in a `Map` from position to character. Duplicates and overlaps then solve themselves.
hint: After storing a packet, take bytes out as long as the next expected one is there.
hint: Store a byte only if `next <= position < next + buffer`.
why: In the second test the application saw nothing for three packets, although twelve bytes were already in memory. If those bytes belonged to another request, that request waited for nothing. HTTP/2 lives with this, and QUIC runs one such receiver for each stream.

## code | pool | Never hand out a dead connection
see: idle

A dashboard sends one request every 90 seconds through a load balancer that forgets a connection after 60 idle seconds. Every request fails once. The fix belongs in the connection pool. Finish `Pool`:

- `acquire(now)` returns an idle connection, the one used **most recently**, if it was last used less than `maxIdleMs` ago. Otherwise it opens a new one with `net.open(now)`. If `size` connections are busy, it returns `null`.
- `release(conn, now, ok)` gives a connection back. If the call on it failed (`ok` is false), close it and do not reuse it.
- A connection that has been idle for `maxIdleMs` or more is closed with `net.close(conn)` when the next `acquire` happens.

There must never be more than `size` connections open. Times are in milliseconds.

```ts setup
interface Conn { id: number; lastUsed: number }
/** A network path with a device that forgets a connection after `forgetsAfter` idle milliseconds, and tells nobody. */
class Net {
  opened = 0; openNow = 0;
  private alive = new Map<number, number>();
  constructor(private forgetsAfter: number) {}
  open(now: number): Conn { this.opened += 1; this.openNow += 1; this.alive.set(this.opened, now); return { id: this.opened, lastUsed: now }; }
  close(conn: Conn) { if (this.alive.delete(conn.id)) this.openNow -= 1; }
  /** Sends one request. Returns false if the connection was dead. */
  send(conn: Conn, now: number): boolean {
    const last = this.alive.get(conn.id);
    if (last === undefined || now - last >= this.forgetsAfter) return false;
    this.alive.set(conn.id, now);
    return true;
  }
}
```

```ts starter
class Pool {
  private idle: Conn[] = [];
  constructor(private net: Net, private size: number, private maxIdleMs: number) {}

  acquire(now: number): Conn | null {
    return this.idle.shift() ?? this.net.open(now);
  }

  release(conn: Conn, now: number, ok: boolean) {
    this.idle.push(conn);
  }
}
```

```ts tests
const request = (net: Net, pool: Pool, now: number) => { const c = pool.acquire(now); if (!c) return 'no connection'; const ok = net.send(c, now); pool.release(c, now, ok); return ok ? 'ok' : 'failed'; };
test('100 requests in a row share one connection', () => {
  const net = new Net(60_000); const pool = new Pool(net, 10, 50_000);
  for (let i = 0; i < 100; i += 1) assert.equal(request(net, pool, i * 1000), 'ok', `request ${i}`);
  assert.equal(net.opened, 1, 'connections opened');
});
test('the dashboard that asks every 90 seconds never fails, and leaves nothing open', () => {
  const net = new Net(60_000); const pool = new Pool(net, 10, 50_000);
  for (let i = 0; i < 20; i += 1) assert.equal(request(net, pool, i * 90_000), 'ok', `request ${i}`);
  assert.equal(net.openNow, 1, 'connections still open');
});
test('idle for exactly maxIdleMs is too long', () => {
  const net = new Net(60_000); const pool = new Pool(net, 10, 60_000);
  assert.equal(request(net, pool, 0), 'ok');
  assert.equal(request(net, pool, 60_000), 'ok', 'the device in the middle forgets it at that very moment');
  assert.equal(net.opened, 2, 'connections opened');
});
test('at most 3 connections: the fourth caller is told no', () => {
  const net = new Net(60_000); const pool = new Pool(net, 3, 50_000);
  const busy = [1, 2, 3].map(() => pool.acquire(0));
  assert.ok(busy.every(Boolean)); assert.equal(pool.acquire(0), null);
  pool.release(busy[1]!, 10, true);
  assert.equal(pool.acquire(20)?.id, busy[1]!.id, 'a returned connection is free again');
});
test('after a burst, a quiet service shrinks to the connections it needs', () => {
  const net = new Net(60_000); const pool = new Pool(net, 5, 50_000);
  const burst = Array.from({ length: 5 }, () => pool.acquire(0)!);
  burst.forEach((c, i) => pool.release(c, i, true));
  for (let t = 1000; t <= 120_000; t += 1000) assert.equal(request(net, pool, t), 'ok', `at ${t} ms`);
  assert.equal(net.openNow, 1, 'using the oldest one first would keep all five alive for ever');
});
test('a connection that failed is closed and frees its place', () => {
  const net = new Net(60_000); const pool = new Pool(net, 1, 50_000);
  const c = pool.acquire(0)!; pool.release(c, 5, false);
  assert.equal(net.openNow, 0);
  assert.notEqual(pool.acquire(6)?.id, c.id); assert.equal(net.openNow, 1);
});
```

```ts solution
class Pool {
  private idle: Conn[] = []; // the most recently used one is last
  private busy = 0;
  constructor(private net: Net, private size: number, private maxIdleMs: number) {}

  acquire(now: number): Conn | null {
    while (this.idle.length > 0 && now - this.idle[0].lastUsed >= this.maxIdleMs) this.net.close(this.idle.shift()!);
    if (this.busy >= this.size) return null;
    this.busy += 1;
    return this.idle.pop() ?? this.net.open(now);
  }

  release(conn: Conn, now: number, ok: boolean) {
    this.busy -= 1;
    if (!ok) { this.net.close(conn); return; }
    conn.lastUsed = now;
    this.idle.push(conn);
  }
}
```

```ts wrong | Takes the connection that waited longest, so none of them ever becomes idle
class Pool {
  private idle: Conn[] = []; private busy = 0;
  constructor(private net: Net, private size: number, private maxIdleMs: number) {}
  acquire(now: number): Conn | null {
    while (this.idle.length > 0 && now - this.idle[0].lastUsed >= this.maxIdleMs) this.net.close(this.idle.shift()!);
    if (this.busy >= this.size) return null;
    this.busy += 1;
    return this.idle.shift() ?? this.net.open(now);
  }
  release(conn: Conn, now: number, ok: boolean) {
    this.busy -= 1;
    if (!ok) { this.net.close(conn); return; }
    conn.lastUsed = now; this.idle.push(conn);
  }
}
```

```ts wrong | Skips old connections but never closes them
class Pool {
  private idle: Conn[] = []; private busy = 0;
  constructor(private net: Net, private size: number, private maxIdleMs: number) {}
  acquire(now: number): Conn | null {
    this.idle = this.idle.filter((c) => now - c.lastUsed < this.maxIdleMs);
    if (this.busy >= this.size) return null;
    this.busy += 1;
    return this.idle.pop() ?? this.net.open(now);
  }
  release(conn: Conn, now: number, ok: boolean) {
    this.busy -= 1;
    if (!ok) { this.net.close(conn); return; }
    conn.lastUsed = now; this.idle.push(conn);
  }
}
```

```ts wrong | Has no upper limit, so a slow backend gets one new connection per request
class Pool {
  private idle: Conn[] = [];
  constructor(private net: Net, private size: number, private maxIdleMs: number) {}
  acquire(now: number): Conn | null {
    while (this.idle.length > 0 && now - this.idle[0].lastUsed >= this.maxIdleMs) this.net.close(this.idle.shift()!);
    return this.idle.pop() ?? this.net.open(now);
  }
  release(conn: Conn, now: number, ok: boolean) {
    if (!ok || this.idle.length >= this.size) { this.net.close(conn); return; }
    conn.lastUsed = now; this.idle.push(conn);
  }
}
```

```ts wrong | Reuses a connection at the very moment it expires
class Pool {
  private idle: Conn[] = []; private busy = 0;
  constructor(private net: Net, private size: number, private maxIdleMs: number) {}
  acquire(now: number): Conn | null {
    this.idle = this.idle.filter((c) => { if (now - c.lastUsed <= this.maxIdleMs) return true; this.net.close(c); return false; });
    if (this.busy >= this.size) return null;
    this.busy++; return this.idle.pop() ?? this.net.open(now);
  }
  release(conn: Conn, now: number, ok: boolean) { this.busy--; if (!ok) { this.net.close(conn); return; } conn.lastUsed = now; this.idle.push(conn); }
}
```

hint: Count the busy connections. There is room if fewer than `size` are busy, because an idle one is always used before a new one is opened.
hint: Push released connections at the end of the list and take from the end. The oldest are then at the front, which is where you look for the ones to close.
why: The pool gives up at 50 seconds because the balancer gives up at 60. That order is the whole rule: whoever reuses a connection has to let go of it first. The numbers live in two different configuration files, usually owned by two different teams, and nothing warns you when somebody changes one of them.

## sort | choose | Choose a transport for the job
see: choosing

For each job, ask what should happen when a packet is lost, and whether anything else would have to wait for it.

item: The sound of a voice call || Plain UDP || A piece of sound that arrives 300 ms late cannot be played. Skip it.
item: Player positions in a game, 30 times a second || Plain UDP || The next position replaces the lost one. Sending the old one again only adds lag.
item: One DNS lookup || Plain UDP || One question and one answer. If nothing comes back, ask again.
item: Queries from a service to its PostgreSQL server in the same data center || TCP || Order and reliability matter, loss is rare there, and the database protocol runs on it.
item: Internal calls that carry large payloads between two racks || TCP || Kernels and network cards have decades of tuning for it, and round trips are short.
item: Forty images on one connection to a phone with a bad signal || QUIC || Each image has its own stream, so a lost packet holds up one image and not forty.
item: An upload that should continue when the phone moves from Wi-Fi to mobile data || QUIC || The connection has an ID of its own, so a new address does not end it.

why: "Reliable or fast" would not have sorted these. The useful question is what a lost packet should cost: nothing, one stream, or everything on the connection.
