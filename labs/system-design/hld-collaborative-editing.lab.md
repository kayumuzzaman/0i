---
title: Keep two keyboards on one document
minutes: 45
goal: Move a cursor past others' edits, write a client that transforms incoming operations past its own unconfirmed ones, and merge inserts in a sequence CRDT.
---
"Ship it Friday" is open on two screens. You will build the parts that make both end with the same text.

## code | cursor | Move a cursor past an edit
see: presence

An operation is a walk over the whole text: a positive number keeps that many characters, a string inserts it, a negative number deletes that many. `moveCursor(cursor, op)` returns where someone else's cursor belongs after `op`. Text inserted **exactly at** the cursor goes after it, so the cursor stays. A cursor inside a deleted range moves to where the range began.

There is no starter code: write it from the rules above. The checks call `moveCursor`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Op = (number | string)[];
```

```ts starter
// There is no starter code. Write moveCursor(cursor: number, op: Op): number.
```

```ts tests
test('Bob deletes "it " and a cursor before Friday moves back', () => {
  assert.equal(moveCursor(8, [5, -3, 6]), 5);
});
test('inserting before pushes it, inserting after or exactly at does not', () => {
  assert.equal(moveCursor(8, [5, 'all ', 9]), 12);
  assert.equal(moveCursor(8, [8, 'on ', 6]), 8);
  assert.equal(moveCursor(8, [10, 'x', 4]), 8);
});
test('a cursor inside a deleted range goes to its start', () => {
  assert.equal(moveCursor(6, [5, -3, 6]), 5);
});
test('several changes in one operation all count', () => {
  assert.equal(moveCursor(10, ['>> ', 2, -2, 10]), 11);
  assert.equal(moveCursor(8, [2, -5, 3, 'abc', 4]), 3, 'the insert is at old position 10, past the cursor: a delete walks over old text too');
});
```

```ts solution
function moveCursor(cursor: number, op: Op): number {
  let old = 0;
  let result = cursor;
  for (const part of op) {
    if (old >= cursor) break;
    if (typeof part === 'string') result += part.length;
    else if (part > 0) old += part;
    else {
      result -= Math.min(-part, cursor - old);
      old -= part;
    }
  }
  return result;
}
```

```ts wrong | Subtracts the whole deletion even when the cursor was inside it
function moveCursor(cursor: number, op: Op): number {
  let old = 0;
  let result = cursor;
  for (const part of op) {
    if (old >= cursor) break;
    if (typeof part === 'string') result += part.length;
    else if (part > 0) old += part;
    else { result += part; old -= part; }
  }
  return result;
}
```

hint: Walk the old text, and stop once you reach the cursor.
why: Presence has to move with the text, or every edit above makes everyone's cursor jump.

## code | client | One operation in flight, the rest waiting
see: ot

This editor only inserts. Write the client's side. At most **one** operation is in flight; later local edits wait in `queue`.

- `local(op)`: apply it to `text` at once. Send it if nothing is in flight, otherwise queue it.
- `ack()`: the server confirmed the one in flight. Send the next one.
- `remote(op)`: an operation from the server, which has not seen any of yours that are unconfirmed. Transform it past them, one after another, and transform them past it, then apply it.

`xform(a, b)` is given: it rewrites `a` so it can be applied after `b`.

```ts setup
type Ins = { at: number; text: string; who: string };
const apply = (doc: string, op: Ins) => doc.slice(0, op.at) + op.text + doc.slice(op.at);
function xform(a: Ins, b: Ins): Ins {
  const after = b.at < a.at || (b.at === a.at && b.who < a.who);
  return after ? { ...a, at: a.at + b.text.length } : a;
}
```

```ts starter
class Client {
  inFlight: Ins | null = null;
  queue: Ins[] = [];
  constructor(public text: string, private send: (op: Ins) => void) {}

  local(op: Ins): void {
    this.text = apply(this.text, op);
    this.send(op);
  }

  ack(): void {}

  remote(op: Ins): void {
    this.text = apply(this.text, op);
  }
}
```

```ts tests
function setup() {
  const sent: Ins[] = [];
  return { sent, c: new Client('Ship Friday', (op) => sent.push(op)) };
}
test('only one operation is in flight at a time', () => {
  const { c, sent } = setup();
  c.local({ at: 4, text: ' it', who: 'a' });
  c.local({ at: 14, text: '!', who: 'a' });
  assert.equal(sent.length, 1);
  c.ack();
  assert.equal(sent.length, 2);
});
test('a remote insert is moved past both unconfirmed edits', () => {
  const { c } = setup();
  c.local({ at: 0, text: 'We ', who: 'a' });
  c.local({ at: 3, text: 'will ', who: 'a' });
  c.remote({ at: 5, text: 'on ', who: 'b' });
  assert.equal(c.text, 'We will Ship on Friday');
});
test('the edits still waiting are rewritten for the server’s newer text', () => {
  const { c, sent } = setup();
  let server = 'Ship Friday';
  c.local({ at: 11, text: '?', who: 'a' });
  c.local({ at: 12, text: '!', who: 'a' });
  const theirs = { at: 0, text: 'Hey. ', who: 'b' };
  server = apply(server, theirs);
  c.remote(theirs);
  // the server moves the in-flight operation past what it had not seen
  server = apply(server, xform(sent[0] as Ins, theirs));
  c.ack();
  server = apply(server, sent[1] as Ins);
  assert.equal(server, c.text);
  assert.equal(server, 'Hey. Ship Friday?!');
});
test('two people on slow connections always end with the text of the server', () => {
  const random = seeded(5);
  const pick = (n: number) => Math.floor(random() * n);
  for (let session = 0; session < 40; session += 1) {
    const log: Ins[] = []; // the operations the server accepted, in its order
    const people = ['a', 'b'].map((who) => {
      const p = { who, seen: 0, outbox: [] as { op: Ins; seen: number }[], client: null as unknown as Client };
      p.client = new Client('Ship Friday', (op) => p.outbox.push({ op: { ...op }, seen: p.seen }));
      return p;
    });
    const type = (p: (typeof people)[number]) => p.client.local({ at: pick(p.client.text.length + 1), text: p.who + pick(10), who: p.who });
    const accept = (p: (typeof people)[number]) => {
      const m = p.outbox.shift();
      if (m) log.push(log.slice(m.seen).reduce(xform, m.op)); // past everything its author had not seen
    };
    const deliver = (p: (typeof people)[number]) => {
      const op = log[p.seen];
      if (!op) return;
      p.seen += 1;
      if (op.who === p.who) p.client.ack();
      else p.client.remote({ ...op });
    };
    for (let step = 0; step < 60; step += 1) [type, accept, deliver][pick(3)](people[pick(2)]);
    for (let step = 0; step < 200; step += 1) for (const p of people) { accept(p); deliver(p); }
    const server = log.reduce(apply, 'Ship Friday');
    for (const p of people) assert.equal(p.client.text, server, `session ${session}: the screen of ${p.who} differs from the server`);
  }
});
```

```ts solution
class Client {
  inFlight: Ins | null = null;
  queue: Ins[] = [];
  constructor(public text: string, private send: (op: Ins) => void) {}

  local(op: Ins): void {
    this.text = apply(this.text, op);
    if (this.inFlight) this.queue.push(op);
    else this.send((this.inFlight = op));
  }

  ack(): void {
    this.inFlight = this.queue.shift() ?? null;
    if (this.inFlight) this.send(this.inFlight);
  }

  remote(op: Ins): void {
    let incoming = op;
    const past = (mine: Ins): Ins => {
      const moved = xform(mine, incoming);
      incoming = xform(incoming, mine);
      return moved;
    };
    if (this.inFlight) this.inFlight = past(this.inFlight);
    this.queue = this.queue.map(past);
    this.text = apply(this.text, incoming);
  }
}
```

```ts wrong | Transforms the incoming operation but leaves its own waiting ones as they were
class Client {
  inFlight: Ins | null = null;
  queue: Ins[] = [];
  constructor(public text: string, private send: (op: Ins) => void) {}
  local(op: Ins): void {
    this.text = apply(this.text, op);
    if (this.inFlight) this.queue.push(op);
    else this.send((this.inFlight = op));
  }
  ack(): void {
    this.inFlight = this.queue.shift() ?? null;
    if (this.inFlight) this.send(this.inFlight);
  }
  remote(op: Ins): void {
    let incoming = op;
    for (const mine of [this.inFlight, ...this.queue]) if (mine) incoming = xform(incoming, mine);
    this.text = apply(this.text, incoming);
  }
}
```

```ts wrong | Rewrites the waiting edits and forgets the one in flight
class Client {
  inFlight: Ins | null = null;
  queue: Ins[] = [];
  constructor(public text: string, private send: (op: Ins) => void) {}
  local(op: Ins): void {
    this.text = apply(this.text, op);
    if (this.inFlight) this.queue.push(op);
    else this.send((this.inFlight = op));
  }
  ack(): void {
    this.inFlight = this.queue.shift() ?? null;
    if (this.inFlight) this.send(this.inFlight);
  }
  remote(op: Ins): void {
    let incoming = this.inFlight ? xform(op, this.inFlight) : op;
    this.queue = this.queue.map((mine) => {
      const moved = xform(mine, incoming);
      incoming = xform(incoming, mine);
      return moved;
    });
    this.text = apply(this.text, incoming);
  }
}
```

hint: Walk your unconfirmed operations in order. For each, compute both directions **before** replacing either.
why: Each side now has a path to the same text. Keeping one operation in flight means the server always knows which revision it was made on.

## code | rga | Place a character by id, not by position
see: crdt

A replica holds every character in order, deleted ones included. Each has an id `[counter, replica]`, and an insert names the id it goes `after` (`null` for the start). Write `integrate(items, item)`, returning a new list. Start just after the `after` character, skip every item whose id is **higher** than the new one (higher counter, then higher replica name), and insert there. An item already present changes nothing.

```ts setup
type Id = [number, string];
type Item = { id: Id; after: Id | null; ch: string; deleted?: boolean };
const show = (items: Item[]) => items.filter((i) => !i.deleted).map((i) => i.ch).join('');
const higher = (a: Id, b: Id) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
```

```ts starter
function integrate(items: Item[], item: Item): Item[] {
  return [...items, item];
}
```

```ts tests
const c: Item = { id: [1, 'A'], after: null, ch: 'c' };
const gone: Item = { ...c, deleted: true }; // B deleted it
const a: Item = { id: [2, 'A'], after: [1, 'A'], ch: 'a' };
const t: Item = { id: [3, 'A'], after: [2, 'A'], ch: 't' };
const s: Item = { id: [4, 'A'], after: [3, 'A'], ch: 's' };
const b: Item = { id: [4, 'B'], after: null, ch: 'b' };
const run = (list: Item[]) => list.reduce(integrate, [] as Item[]);
test('the chapter’s figure: "bats" in either order of arrival', () => {
  assert.equal(show(run([gone, a, t, s, b])), 'bats');
  assert.equal(show(run([gone, a, t, b, s])), 'bats');
});
test('two inserts after the same character agree on an order', () => {
  const x: Item = { id: [2, 'B'], after: [1, 'A'], ch: 'x' };
  const y: Item = { id: [2, 'C'], after: [1, 'A'], ch: 'y' };
  assert.equal(show(run([c, x, y])), 'cyx');
  assert.equal(show(run([c, y, x])), 'cyx');
  const nine: Item = { ...x, id: [9, 'B'] };
  const ten: Item = { ...y, id: [10, 'A'] };
  assert.equal(show(run([c, nine, ten])), 'cyx', 'counters are numbers: 10 is higher than 9');
  assert.equal(show(run([c, ten, nine])), 'cyx');
});
test('a deleted character still marks its place', () => {
  const list = run([c, a, t]).map((i) => (i.ch === 'a' ? { ...i, deleted: true } : i));
  assert.equal(show(integrate(list, { id: [4, 'B'], after: [2, 'A'], ch: 'o' })), 'cot');
});
test('delivering twice changes nothing', () => {
  assert.equal(show(run([c, a, t, a, c])), 'cat');
  const before = [c, a];
  integrate(before, t);
  assert.equal(before.length, 2, 'return a new list and leave the one you were given alone');
});
```

```ts solution
function integrate(items: Item[], item: Item): Item[] {
  const same = (a: Id, b: Id) => a[0] === b[0] && a[1] === b[1];
  if (items.some((i) => same(i.id, item.id))) return items;
  let at = item.after ? items.findIndex((i) => same(i.id, item.after as Id)) + 1 : 0;
  while (at < items.length && higher((items[at] as Item).id, item.id)) at += 1;
  return [...items.slice(0, at), item, ...items.slice(at)];
}
```

```ts wrong | Inserts right after the named character, so the order of arrival decides ties
function integrate(items: Item[], item: Item): Item[] {
  const same = (a: Id, b: Id) => a[0] === b[0] && a[1] === b[1];
  if (items.some((i) => same(i.id, item.id))) return items;
  const at = item.after ? items.findIndex((i) => same(i.id, item.after as Id)) + 1 : 0;
  return [...items.slice(0, at), item, ...items.slice(at)];
}
```

hint: Find where `after` is, then keep moving right while the item there has a higher id than yours.
why: Every replica applies the same comparison, so they agree without a server and without moving anything.
