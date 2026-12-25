---
title: Push the news and survive the reconnect
minutes: 50
goal: Price a polling design, write the reader behind an event stream, build a chat room that loses nothing when a phone drives into a tunnel, and tune a reconnect policy until half a million clients can come back.
---
Opening a connection and writing into it takes five minutes. The hard part begins when the connection drops, and it always drops. This lab starts with the design that needs no connection at all, and then breaks the other ones on purpose.

## number | polling | Price the boring solution first
see: short-polling

A courier app shows customers where their order is. 240,000 customers have the page open, and each page asks every 10 seconds. A status changes about once every 5 minutes. On average, how good and how wasteful is that?

Then a football score is added to the app, the same for everyone. A CDN with 300 locations caches it for 2 seconds.

field: Requests per second for the order pages || 24000 || 1% || requests/s
field: Average delay until a customer sees a change || 5 || 1% || seconds
field: Answers that contain something new || 3.33 || 3% || percent
field: Requests per second that reach the origin for the score, at most || 150 || 1% || requests/s

hint: In 5 minutes a page asks 30 times, and one of the answers has news.
hint: Each CDN location asks the origin once per 2 seconds, however many viewers it has.
why: For the orders, 97 of 100 answers say "nothing new", and conditional requests make those answers small. The score needs no push at all: 150 requests per second serve any number of viewers. The same technique is a fair compromise in one case and the best design in the other, because only the second answer can be shared.

## code | sse | Read an event stream that arrives in pieces
see: sse

The network cuts a stream wherever it likes, in the middle of a word if it must. Finish `EventReader`, the part of `EventSource` that turns text into events.

- `push(chunk)` takes the next piece of the stream and returns the events that are now complete, as `{ event, data }`. An event ends at a blank line. Every line ends with `\n`.
- A line is `field: value`. If a space follows the colon directly, that one space is not part of the value. `event` names the type, which is `'message'` if missing. Several `data` lines are joined with `\n`. Lines without data, such as a lone `id`, do not make an event.
- `retry` sets `retryMs`. A line that starts with a colon is a comment. Ignore other fields.
- `lastId` is the `id` of the last event that was **complete**. The browser sends it as `Last-Event-ID` after a drop.
- `dropped()` is called when the connection is lost. What was incomplete is thrown away.

```ts setup
interface StreamEvent { event: string; data: string }
```

```ts starter
class EventReader {
  lastId = '';
  retryMs = 3000;

  push(chunk: string): StreamEvent[] {
    return chunk.split('\n\n').map((block) => ({ event: 'message', data: block.replace('data: ', '') }));
  }

  dropped() {}
}
```

```ts tests
const stream = 'retry: 5000\n\nid: 4101\nevent: like\ndata: {"photoId": 871, "by": "ben"}\n\n: keep-alive\n\nid: 4102\nevent: comment\ndata: {"photoId": 871, "text": "Great shot: wow"}\n\n';
const expected = [{ event: 'like', data: '{"photoId": 871, "by": "ben"}' }, { event: 'comment', data: '{"photoId": 871, "text": "Great shot: wow"}' }];
test("the chapter's stream, in one piece", () => {
  const r = new EventReader();
  assert.deepEqual(r.push(stream), expected);
  assert.equal(r.retryMs, 5000); assert.equal(r.lastId, '4102');
});
test('the same stream, cut into pieces of 1, 7 and 50 characters', () => {
  for (const size of [1, 7, 50]) {
    const r = new EventReader(); const got: StreamEvent[] = [];
    for (let i = 0; i < stream.length; i += size) got.push(...r.push(stream.slice(i, i + size)));
    assert.deepEqual(got, expected, `pieces of ${size}`);
  }
});
test('an answer of several lines stays one event', () => {
  assert.deepEqual(new EventReader().push('data: Dear Ana,\ndata: \ndata: your photo won.\n\n'), [{ event: 'message', data: 'Dear Ana,\n\nyour photo won.' }]);
});
test('one space after the colon belongs to the format, and every other space to the text', () => {
  const read = (s: string) => new EventReader().push(s).map((e) => e.data);
  assert.deepEqual(read('data: Hello\n\ndata:  world\n\n'), ['Hello', ' world'], 'a chat answer that arrives word by word: trim it and the words stick together');
  assert.deepEqual(read('data:Hello\n\n'), ['Hello'], 'the space may be missing');
});
test('a keep-alive comment is not an event', () => { assert.deepEqual(new EventReader().push(': keep-alive\n\n: keep-alive\n\n'), []); });
test('the connection drops in the middle of event 4103: the server has to send it again', () => {
  const r = new EventReader();
  r.push(stream); assert.deepEqual(r.push('id: 4103\nevent: like\ndata: {"photo'), []);
  r.dropped();
  assert.equal(r.lastId, '4102', 'with 4103 as Last-Event-ID, the server would skip an event that nobody has seen');
  assert.deepEqual(r.push('id: 4103\nevent: like\ndata: {}\n\n'), [{ event: 'like', data: '{}' }], 'the rest of the old connection must not be mixed into the new one');
  assert.equal(r.lastId, '4103');
});
test('an event does not inherit the type of the one before it', () => {
  assert.deepEqual(new EventReader().push('event: like\ndata: 1\n\ndata: 2\n\n').map((e) => e.event), ['like', 'message']);
});
test('whole lines of an event that was cut off are thrown away too', () => {
  const reader = new EventReader();
  assert.deepEqual(reader.push('id: 7\nevent: typing\ndata: half\n'), []);
  reader.dropped();
  assert.deepEqual(reader.push('data: new\n\n'), [{ event: 'message', data: 'new' }]);
  assert.equal(reader.lastId, '', 'event 7 was never complete');
});
```

```ts solution
class EventReader {
  lastId = '';
  retryMs = 3000;
  private rest = '';
  private id: string | null = null;
  private event = 'message';
  private data: string[] = [];

  push(chunk: string): StreamEvent[] {
    const lines = (this.rest + chunk).split('\n');
    this.rest = lines.pop() ?? ''; // not a whole line yet
    const events: StreamEvent[] = [];
    for (const line of lines) {
      if (line === '') {
        if (this.id !== null) this.lastId = this.id;
        if (this.data.length > 0) events.push({ event: this.event, data: this.data.join('\n') });
        this.clear();
        continue;
      }
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'id') this.id = value;
      if (field === 'event') this.event = value;
      if (field === 'data') this.data.push(value);
      if (field === 'retry') this.retryMs = Number(value);
    }
    return events;
  }

  dropped() { this.rest = ''; this.clear(); }

  private clear() { this.id = null; this.event = 'message'; this.data = []; }
}
```

```ts wrong | Moves lastId as soon as the id line arrives, so a half-received event is lost
class EventReader {
  lastId = ''; retryMs = 3000;
  private rest = ''; private event = 'message'; private data: string[] = [];
  push(chunk: string): StreamEvent[] {
    const lines = (this.rest + chunk).split('\n'); this.rest = lines.pop() ?? '';
    const events: StreamEvent[] = [];
    for (const line of lines) {
      if (line === '') { if (this.data.length) events.push({ event: this.event, data: this.data.join('\n') }); this.event = 'message'; this.data = []; continue; }
      const at = line.indexOf(':'); const field = line.slice(0, at); const value = line.slice(at + 1).replace(/^ /, '');
      if (field === 'id') this.lastId = value; if (field === 'event') this.event = value;
      if (field === 'data') this.data.push(value); if (field === 'retry') this.retryMs = Number(value);
    }
    return events;
  }
  dropped() { this.rest = ''; this.event = 'message'; this.data = []; }
}
```

```ts wrong | Treats every piece from the network as whole lines
class EventReader {
  lastId = ''; retryMs = 3000;
  private id: string | null = null; private event = 'message'; private data: string[] = [];
  push(chunk: string): StreamEvent[] {
    const events: StreamEvent[] = [];
    for (const line of chunk.split('\n')) {
      if (line === '') { if (this.id !== null) this.lastId = this.id; if (this.data.length) events.push({ event: this.event, data: this.data.join('\n') }); this.dropped(); continue; }
      const at = line.indexOf(':'); const field = line.slice(0, at); const value = line.slice(at + 1).replace(/^ /, '');
      if (field === 'id') this.id = value; if (field === 'event') this.event = value;
      if (field === 'data') this.data.push(value); if (field === 'retry') this.retryMs = Number(value);
    }
    return events;
  }
  dropped() { this.id = null; this.event = 'message'; this.data = []; }
}
```

```ts wrong | Trims the value, so the words of a streamed answer stick together
class EventReader {
  lastId = ''; retryMs = 3000;
  private buf = '';
  push(chunk: string): StreamEvent[] {
    this.buf += chunk; const out: StreamEvent[] = [];
    const blocks = this.buf.split('\n\n'); this.buf = blocks.pop()!;
    for (const b of blocks) {
      const data: string[] = []; let event = 'message', id: string | undefined;
      for (const line of b.split('\n')) {
        if (!line || line[0] === ':') continue;
        const c = line.indexOf(':'), k = line.slice(0, c), v = line.slice(c + 1).trim();
        if (k === 'data') data.push(v); if (k === 'event') event = v; if (k === 'id') id = v; if (k === 'retry') this.retryMs = +v;
      }
      if (data.length) { if (id !== undefined) this.lastId = id; out.push({ event, data: data.join('\n') }); }
    }
    return out;
  }
  dropped() { this.buf = ''; }
}
```

```ts wrong | Skips two characters after the field name, space or not
class EventReader {
  lastId = ''; retryMs = 3000;
  private buf = '';
  push(chunk: string): StreamEvent[] {
    this.buf += chunk; const out: StreamEvent[] = [];
    const blocks = this.buf.split('\n\n'); this.buf = blocks.pop()!;
    for (const b of blocks) {
      const data: string[] = []; let event = 'message', id: string | undefined;
      for (const line of b.split('\n')) {
        if (!line || line[0] === ':') continue;
        const c = line.indexOf(':'), k = line.slice(0, c), v = line.slice(c + 2);
        if (k === 'data') data.push(v); if (k === 'event') event = v; if (k === 'id') id = v; if (k === 'retry') this.retryMs = +v;
      }
      if (data.length) { if (id !== undefined) this.lastId = id; out.push({ event, data: data.join('\n') }); }
    }
    return out;
  }
  dropped() { this.buf = ''; }
}
```

hint: Keep the text after the last `\n` for the next call. `split('\n')` gives it to you as the last element.
hint: Split a line at its **first** colon only. Values contain colons too.
hint: Collect the id, the type and the data of the current event in fields. Hand them over, and start again, at the blank line.
why: The id counts only when the event is complete, and one variable decides that. Set it a line too early and a few likes disappear every time a train enters a tunnel, with no error on either side.

## code | room | Store first, then push
see: not-a-queue

Finish `Room`, the server side of one conversation. `store` is durable: it survives a restart, and the messages in it are numbered 1, 2, 3 and so on.

- `send(from, text)` gives the message the next number, stores it, then writes it to every connected socket. It returns the number.
- `connect(socket, after)` first writes everything that follows message number `after`, and from then on every new message.
- `socket.write(m)` can end in two bad ways. It throws if the connection is gone. It returns `false` if the client reads too slowly and its buffer is full. In both cases call `socket.close()` and stop writing to it. The client will come back and say where it was.

One broken socket must not keep a message from the others.

```ts setup
interface Msg { seq: number; from: string; text: string }
class Socket {
  got: Msg[] = []; closed = false; gone = false;
  constructor(private room = Infinity) {}
  write(m: Msg): boolean {
    if (this.gone || this.closed) throw new Error('connection reset');
    if (this.room <= 0) return false;
    this.room -= 1; this.got.push(m); return true;
  }
  close() { this.closed = true; }
  /** The highest number this client has, which it sends when it comes back. */
  get last(): number { return this.got.length ? this.got[this.got.length - 1].seq : 0; }
}
```

```ts starter
class Room {
  private sockets = new Set<Socket>();
  private count = 0;
  constructor(private store: Msg[]) {}

  send(from: string, text: string): number {
    this.count += 1;
    for (const socket of this.sockets) socket.write({ seq: this.count, from, text });
    return this.count;
  }

  connect(socket: Socket, after: number) {
    this.sockets.add(socket);
  }
}
```

```ts tests
const texts = (s: Socket) => s.got.map((m) => m.text).join(' ');
test('everyone in the room gets the message, and it is stored', () => {
  const store: Msg[] = []; const room = new Room(store); const ana = new Socket(); const ben = new Socket();
  room.connect(ana, 0); room.connect(ben, 0);
  assert.equal(room.send('ana', 'hi'), 1); assert.equal(room.send('ben', 'hey'), 2);
  assert.equal(texts(ana), 'hi hey'); assert.equal(texts(ben), 'hi hey');
  assert.deepEqual(store.map((m) => m.seq), [1, 2]);
});
test('the message is in the store before anybody sees it', () => {
  const store: Msg[] = []; const room = new Room(store); const ana = new Socket(); room.connect(ana, 0);
  let stored = -1;
  ana.write = () => { stored = store.length; return true; };
  room.send('ben', 'hi');
  assert.equal(stored, 1, 'messages in the store at the moment of the push: if the gateway stops here, nobody else would ever get it');
});
test('Ben drives through a tunnel and misses nothing, and sees nothing twice', () => {
  const room = new Room([]); const before = new Socket();
  room.connect(before, 0); room.send('ana', 'one');
  before.gone = true;
  room.send('ana', 'two'); room.send('ana', 'three');
  const after = new Socket(); room.connect(after, before.last);
  room.send('ana', 'four');
  assert.equal(texts(before), 'one'); assert.equal(texts(after), 'two three four');
});
test('a dead connection does not stop the message for the others', () => {
  const room = new Room([]); const dead = new Socket(); const chi = new Socket();
  room.connect(dead, 0); room.connect(chi, 0); dead.gone = true;
  room.send('ana', 'still here?');
  assert.equal(texts(chi), 'still here?'); assert.equal(dead.closed, true);
});
test('the gateway restarts, and the numbers go on', () => {
  const store: Msg[] = []; const old = new Room(store); old.send('ana', 'one'); old.send('ana', 'two');
  const room = new Room(store); const ben = new Socket(); room.connect(ben, 1);
  assert.equal(room.send('ana', 'three'), 3, 'a number that is used twice makes a client skip a message');
  assert.equal(texts(ben), 'two three');
});
test('a client that reads too slowly is let go, and catches up later', () => {
  const room = new Room([]); const slow = new Socket(3); room.connect(slow, 0);
  for (let i = 1; i <= 10; i += 1) room.send('ana', `m${i}`);
  assert.equal(slow.closed, true, 'closed when its buffer was full'); assert.equal(texts(slow), 'm1 m2 m3');
  const again = new Socket(); room.connect(again, slow.last);
  assert.equal(texts(again), 'm4 m5 m6 m7 m8 m9 m10');
});
test('a backlog that does not fit closes the socket as well', () => {
  const room = new Room([]); for (let i = 1; i <= 5; i += 1) room.send('ana', `m${i}`);
  const tiny = new Socket(2); room.connect(tiny, 0);
  assert.equal(texts(tiny), 'm1 m2'); assert.equal(tiny.closed, true);
  room.send('ana', 'm6'); assert.equal(texts(tiny), 'm1 m2', 'after a gap, nothing more may be written to it');
});
test('a socket that was closed is not written to again', () => {
  const room = new Room([]); const dead = new Socket(); room.connect(dead, 0);
  let writes = 0;
  dead.write = () => { writes += 1; return false; };
  room.send('ana', 'one'); room.send('ana', 'two'); room.send('ana', 'three');
  assert.equal(writes, 1, 'writes to a socket that had already failed');
});
test('a backlog stops at the first message that does not fit', () => {
  const room = new Room([]); for (let i = 1; i <= 4; i += 1) room.send('ana', `m${i}`);
  const phone = new Socket(); const seen: number[] = [];
  phone.write = (m) => { if (m.seq === 2) return false; seen.push(m.seq); return true; }; // full for one moment
  room.connect(phone, 0); room.send('ana', 'm5');
  assert.deepEqual(seen, [1], 'message 3 after message 1 is a hole that the client never asks about');
});
```

```ts solution
class Room {
  private sockets = new Set<Socket>();
  constructor(private store: Msg[]) {}

  send(from: string, text: string): number {
    const message = { seq: this.store.length + 1, from, text };
    this.store.push(message);
    for (const socket of [...this.sockets]) this.write(socket, message);
    return message.seq;
  }

  connect(socket: Socket, after: number) {
    this.sockets.add(socket);
    for (const message of this.store.slice(after)) {
      if (!this.write(socket, message)) return;
    }
  }

  private write(socket: Socket, message: Msg): boolean {
    let ok = false;
    try { ok = socket.write(message); } catch { /* the connection is gone */ }
    if (!ok) {
      this.sockets.delete(socket);
      socket.close();
    }
    return ok;
  }
}
```

```ts wrong | Skips a message for a full buffer and carries on, which leaves a hole
class Room {
  private sockets = new Set<Socket>();
  constructor(private store: Msg[]) {}
  send(from: string, text: string): number {
    const message = { seq: this.store.length + 1, from, text }; this.store.push(message);
    for (const s of [...this.sockets]) { try { s.write(message); } catch { this.sockets.delete(s); s.close(); } }
    return message.seq;
  }
  connect(socket: Socket, after: number) {
    this.sockets.add(socket);
    for (const m of this.store.slice(after)) { try { socket.write(m); } catch { this.sockets.delete(socket); socket.close(); return; } }
  }
}
```

```ts wrong | Counts in memory, so a restart starts again at 1
class Room {
  private sockets = new Set<Socket>(); private count = 0;
  constructor(private store: Msg[]) {}
  send(from: string, text: string): number {
    this.count += 1; const message = { seq: this.count, from, text }; this.store.push(message);
    for (const s of [...this.sockets]) this.write(s, message);
    return this.count;
  }
  connect(socket: Socket, after: number) { this.sockets.add(socket); for (const m of this.store.filter((x) => x.seq > after)) if (!this.write(socket, m)) return; }
  private write(s: Socket, m: Msg): boolean {
    let ok = false; try { ok = s.write(m); } catch { /* gone */ }
    if (!ok) { this.sockets.delete(s); s.close(); }
    return ok;
  }
}
```

```ts wrong | Greets a returning client with new messages only
class Room {
  private sockets = new Set<Socket>();
  constructor(private store: Msg[]) {}
  send(from: string, text: string): number {
    const message = { seq: this.store.length + 1, from, text }; this.store.push(message);
    for (const s of [...this.sockets]) { let ok = false; try { ok = s.write(message); } catch { /* gone */ } if (!ok) { this.sockets.delete(s); s.close(); } }
    return message.seq;
  }
  connect(socket: Socket, after: number) { this.sockets.add(socket); }
}
```

```ts wrong | Pushes first and stores afterwards
class Room {
  private sockets = new Set<Socket>();
  constructor(private store: Msg[]) {}
  private push(s: Socket, m: Msg): boolean { let ok = false; try { ok = s.write(m); } catch { ok = false; } if (!ok) { s.close(); this.sockets.delete(s); } return ok; }
  send(from: string, text: string): number { const m = { seq: this.store.length + 1, from, text }; for (const s of [...this.sockets]) this.push(s, m); this.store.push(m); return m.seq; }
  connect(socket: Socket, after: number) { for (const m of this.store.slice(after)) if (!this.push(socket, m)) return; this.sockets.add(socket); }
}
```

```ts wrong | Goes on with a client whose backlog broke off
class Room {
  private sockets = new Set<Socket>();
  constructor(private store: Msg[]) {}
  private push(s: Socket, m: Msg): boolean { let ok = false; try { ok = s.write(m); } catch { ok = false; } if (!ok) { s.close(); this.sockets.delete(s); } return ok; }
  send(from: string, text: string): number { const m = { seq: this.store.length + 1, from, text }; this.store.push(m); for (const s of [...this.sockets]) this.push(s, m); return m.seq; }
  connect(socket: Socket, after: number) { for (const m of this.store.slice(after)) if (!this.push(socket, m)) break; this.sockets.add(socket); }
}
```

```ts wrong | Goes on with the backlog after a message that did not fit
class Room {
  private sockets = new Set<Socket>();
  constructor(private store: Msg[]) {}
  private push(s: Socket, m: Msg): boolean { let ok = false; try { ok = s.write(m); } catch { ok = false; } if (!ok) { s.close(); this.sockets.delete(s); } return ok; }
  send(from: string, text: string): number { const m = { seq: this.store.length + 1, from, text }; this.store.push(m); for (const s of [...this.sockets]) this.push(s, m); return m.seq; }
  connect(socket: Socket, after: number) { this.sockets.add(socket); for (const m of this.store.slice(after)) this.push(socket, m); }
}
```

hint: The store already knows the next number: its length plus one.
hint: Put the write, the `try` and the clean-up into one small method. Both `send` and `connect` need them.
hint: Copy the set before you loop over it, because a failed write removes a socket from it.
why: Every failure in these tests ends the same way: the client is late, and it never has a hole. That is because the socket was never the only place where a message existed. Closing a slow client sounds harsh, and it is what keeps one bad connection from filling the memory of a gateway that serves everybody.

## code | reconnect | Let half a million clients come back
see: reconnect

A gateway with 500,000 connections restarts. The remaining ones can accept 20,000 handshakes per second. Everyone above that is turned away and tries again. Write `delayMs(attempt, random)`, the time a client waits before attempt number `attempt` (0 is the first). `random()` returns a number from 0 up to 1.

Find numbers that meet all of these. The simulation uses 1 client for every 100.

- No second sees more than 40,000 attempts, twice what the gateways can take.
- Everyone is back within 90 seconds.
- During a five-minute outage, a client tries fewer than 9 times on average.
- Nobody ever waits longer than 2 minutes.

```ts setup
/** Second by second: who tries, who gets in, who has to wait again. `downFor`: seconds in which nobody gets in. */
function comeBack(delayMs: (attempt: number, random: () => number) => number, downFor = 0) {
  const random = seeded(7); const CLIENTS = 5000; const CAPACITY = 200;
  const seconds: number[][] = [];
  const attempts = Array<number>(CLIENTS).fill(0);
  const plan = (client: number, from: number) => { const at = Math.floor(from + delayMs(attempts[client], random) / 1000); (seconds[at] ??= []).push(client); };
  for (let c = 0; c < CLIENTS; c += 1) plan(c, 0);
  let peak = 0; let total = 0; let back = 0; let second = 0;
  for (; back < CLIENTS && second < 3600; second += 1) {
    const trying = seconds[second] ?? [];
    peak = Math.max(peak, trying.length); if (downFor === 0 || second < downFor) total += trying.length;
    trying.forEach((client, i) => {
      if (second >= downFor && i < CAPACITY) { back += 1; return; }
      attempts[client] += 1; plan(client, second + 1);
    });
  }
  return { peakPerSecond: peak * 100, seconds: second, triesPerClient: total / CLIENTS };
}
```

```ts starter
function delayMs(attempt: number, random: () => number): number {
  // The function from the chapter: fine for a small service.
  return random() * Math.min(30_000, 1_000 * 2 ** attempt);
}
```

```ts tests
test('no second is worse than twice the capacity', () => {
  const r = comeBack(delayMs);
  assert.ok(r.peakPerSecond <= 40_000, `${r.peakPerSecond} handshakes arrived in the worst second`);
});
test('everyone is back within 90 seconds', () => {
  const r = comeBack(delayMs);
  assert.ok(r.seconds <= 90, `the last client was back after ${r.seconds} seconds`);
});
test('during a long outage the clients leave the servers in peace', () => {
  const r = comeBack(delayMs, 300);
  assert.ok(r.triesPerClient < 9, `${r.triesPerClient.toFixed(1)} attempts per client in five minutes`);
});
test('nobody waits longer than two minutes', () => {
  const almostOne = () => 0.999999;
  for (let attempt = 0; attempt <= 40; attempt += 1) assert.ok(delayMs(attempt, almostOne) <= 120_000, `attempt ${attempt} may wait ${Math.round(delayMs(attempt, almostOne) / 1000)} s`);
});
test('two clients that drop together do not come back together', () => {
  const r = seeded(1); const list = Array.from({ length: 100 }, () => Math.round(delayMs(3, r)));
  assert.ok(new Set(list).size > 90, 'the delay has to depend on random()');
});
```

```ts solution
function delayMs(attempt: number, random: () => number): number {
  const ceiling = Math.min(120_000, 30_000 * 2 ** attempt);
  return random() * ceiling;
}
```

```ts wrong | Doubles the wait but leaves out the randomness, so the whole crowd moves together
function delayMs(attempt: number, random: () => number): number {
  return Math.min(120_000, 15_000 * 2 ** attempt);
}
```

```ts wrong | Spreads the attempts over 30 seconds and never backs off
function delayMs(attempt: number, random: () => number): number {
  return random() * 30_000;
}
```

```ts wrong | Backs off without a limit
function delayMs(attempt: number, random: () => number): number {
  return random() * 30_000 * 2 ** attempt;
}
```

hint: 500,000 clients at 20,000 per second need at least 25 seconds. The first wait has to be spread over about that time, or a little more.
hint: After each failure, double the ceiling, and stop at 120,000 ms.
why: The chapter's function starts with one second, so all 500,000 would arrive in the first one. The right starting point depends on how many clients share a server, and a client cannot know that. Many services therefore let the server send it, as `retry` does in an event stream. Then you can change it on the day you need it.
