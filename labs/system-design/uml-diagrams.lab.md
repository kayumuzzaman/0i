---
title: Draw three diagrams and find the holes in one
minutes: 35
goal: Turn code into a class diagram, repair a sequence diagram, draw a booking's lifecycle and write a checker that finds dead ends in any state machine.
---
The photo app now sells printed albums and bookings with photographers, and the diagrams are kept as Mermaid text next to the code, where a test can read them. You will write and repair that text, and then check a state machine the way a reviewer would.

## text | class-lines | Draw the lines between the classes
see: relations

Add one line to the diagram for each of these four facts in the code.

```ts
class DiskStore implements PhotoStore {}
class Upload { private chunks: Chunk[] = [new Chunk()]; }  // at least one, created and destroyed with it
class Library {
  private store: PhotoStore;          // kept in a field
  add(file: File): void {}            // File is only a parameter
}
```

In Mermaid, `..|>` is realization, `*--` composition, `-->` association and `..>` dependency. A multiplicity goes in quotes beside its end, as in `A "1" --> "0..*" B`.

```text starter
classDiagram
```

```ts tests
type Line = { left: string; op: string; right: string; lm: string; rm: string };
const lines: Line[] = [];
for (const raw of answer.split('\n')) {
  const m = raw.trim().match(/^(\w+)\s*(?:"([^"]*)")?\s*(<\|--|--\|>|<\|\.\.|\.\.\|>|\*--|--\*|o--|--o|-->|<--|\.\.>|<\.\.|--|\.\.)\s*(?:"([^"]*)")?\s*(\w+)\s*(?::.*)?$/);
  if (m) lines.push({ left: m[1], lm: m[2] ?? '', op: m[3], rm: m[4] ?? '', right: m[5] });
}
const between = (a: string, b: string) => lines.filter((l) => (l.left === a && l.right === b) || (l.left === b && l.right === a));
const only = (a: string, b: string) => {
  const found = between(a, b);
  assert.equal(found.length, 1, `draw exactly one line between ${a} and ${b}`);
  return found[0];
};
const points = (l: Line, from: string, forward: string, backward: string) =>
  (l.left === from && l.op === forward) || (l.right === from && l.op === backward);

test('DiskStore realizes PhotoStore: dashed, with the triangle at the interface', () => {
  assert.ok(points(only('DiskStore', 'PhotoStore'), 'DiskStore', '..|>', '<|..'), 'wrong line, or the triangle is at the class');
});
test('Upload is composed of chunks: a filled diamond at the owner', () => {
  assert.ok(points(only('Upload', 'Chunk'), 'Upload', '*--', '--*'), 'wrong line, or the diamond is at the part');
});
test('the Chunk end says at least one', () => {
  const l = only('Upload', 'Chunk');
  assert.equal(l.left === 'Chunk' ? l.lm : l.rm, '1..*');
});
test('Library keeps a PhotoStore: an association pointing at the interface', () => {
  assert.ok(points(only('Library', 'PhotoStore'), 'Library', '-->', '<--'), 'wrong line, or the arrow points at the one who knows');
});
test('Library only uses File: a dependency', () => {
  assert.ok(points(only('Library', 'File'), 'Library', '..>', '<..'), 'wrong line, or it points the wrong way');
});
```

```text solution
classDiagram
  DiskStore ..|> PhotoStore
  Upload *-- "1..*" Chunk
  Library --> PhotoStore
  Library ..> File
```

```text wrong | Points the arrows from the known class to the one that knows
classDiagram
  PhotoStore ..|> DiskStore
  Chunk "1..*" *-- Upload
  PhotoStore --> Library
  File ..> Library
```

```text wrong | Draws every relationship as a plain association
classDiagram
  DiskStore --> PhotoStore
  Upload --> "1..*" Chunk
  Library --> PhotoStore
  Library --> File
```

hint: Each line starts from the fact "who knows about whom". The arrow or triangle goes at the one being known.
why: The arrows are the coupling made visible. Turn one round and the diagram says that an interface depends on its implementation, which is the opposite of the design.

## text | upload-sequence | Repair the sequence diagram
see: sequence

This diagram of an upload disagrees with the code in three ways. The real code checks the file first, stores the bytes **before** it saves the album, sends `photoAdded` without waiting, and on refusal returns `Rejected` and calls nothing else.

`->>` is a call, `-->>` a return and `-)` a message the sender does not wait for.

```text starter
sequenceDiagram
  C->>U: upload(albumId, file)
  U->>V: check(file)
  V-->>U: problem or null
  alt file accepted
    U->>A: find(albumId)
    A-->>U: album
    U->>A: save(album)
    U->>S: save(id, bytes)
    U->>N: photoAdded(album, photo)
    U-->>C: photo
  else file refused
    U->>A: find(albumId)
    U-->>C: Rejected
  end
```

```ts tests
const rows = answer.split('\n').map((l) => l.trim());
const messages = rows.map((l, row) => {
  const m = l.match(/^(\w+)\s*(-->>|->>|--\)|-\))\s*[+-]?(\w+)\s*:\s*(.*)$/);
  return m ? { from: m[1], arrow: m[2], to: m[3], text: m[4], row } : null;
}).filter((m) => m !== null);
const elseRow = rows.findIndex((l) => l.startsWith('else'));
const endRow = rows.lastIndexOf('end');
const one = (to: string, name: string) => {
  const found = messages.filter((m) => m.to === to && m.text.startsWith(name));
  assert.equal(found.length, 1, `expected one ${name} message to ${to}`);
  return found[0];
};

test('both branches are still there', () => {
  assert.ok(rows.some((l) => l.startsWith('alt')) && elseRow > 0 && endRow > elseRow, 'keep the alt, else and end lines');
});
test('the file is checked before anything else happens', () => {
  const check = one('V', 'check');
  assert.ok(messages.every((m) => m.row >= check.row || m.from === 'C'), 'something happens before check');
});
test('the bytes are stored before the album lists the photo', () => {
  assert.ok(one('S', 'save').row < one('A', 'save').row, 'a crash between the two would leave a photo with no file');
});
test('the album is found before anything is saved', () => {
  assert.ok(one('A', 'find').row < Math.min(one('S', 'save').row, one('A', 'save').row), 'the uploader needs the album before it can add to it');
});
test('an accepted file ends with the photo going back to the client', () => {
  const back = messages.filter((m) => m.row < elseRow && m.from === 'U' && m.to === 'C');
  assert.deepEqual(back.map((m) => m.arrow), ['-->>'], 'the accepted branch should hold one return to the client');
  assert.ok(back[0].row > one('A', 'save').row, 'the client may hear of the photo only when it is saved');
});
test('the notifier is told without waiting', () => {
  assert.ok(one('N', 'photoAdded').arrow.endsWith(')'), 'a filled arrowhead means the uploader waits');
});
test('the notifier hears of the photo only after the album lists it', () => {
  assert.ok(one('A', 'save').row < one('N', 'photoAdded').row, 'if saving the album fails, people were told about a photo that is not there');
});
test('a refused file touches nothing', () => {
  const refused = messages.filter((m) => m.row > elseRow && m.row < endRow);
  assert.deepEqual(refused.map((m) => `${m.from}-${m.to}`), ['U-C'], 'the refused branch should hold one return to the client');
  assert.equal(refused[0].arrow, '-->>', 'Rejected is the answer to a call, so it is drawn as a return');
});
```

```text solution
sequenceDiagram
  C->>U: upload(albumId, file)
  U->>V: check(file)
  V-->>U: problem or null
  alt file accepted
    U->>A: find(albumId)
    A-->>U: album
    U->>S: save(id, bytes)
    U->>A: save(album)
    U-)N: photoAdded(album, photo)
    U-->>C: photo
  else file refused
    U-->>C: Rejected
  end
```

```text wrong | Fixes the order and still waits for the notifier
sequenceDiagram
  C->>U: upload(albumId, file)
  U->>V: check(file)
  V-->>U: problem or null
  alt file accepted
    U->>A: find(albumId)
    A-->>U: album
    U->>S: save(id, bytes)
    U->>A: save(album)
    U->>N: photoAdded(album, photo)
    U-->>C: photo
  else file refused
    U-->>C: Rejected
  end
```

```text wrong | Draws the refusal as a new call to the client
sequenceDiagram
  C->>U: upload(albumId, file)
  U->>V: check(file)
  V-->>U: problem or null
  alt file accepted
    U->>A: find(albumId)
    A-->>U: album
    U->>S: save(id, bytes)
    U->>A: save(album)
    U-)N: photoAdded(album, photo)
    U-->>C: photo
  else file refused
    U->>C: Rejected
  end
```

```text wrong | Never answers the client when the file is accepted
sequenceDiagram
  C->>U: upload(albumId, file)
  U->>V: check(file)
  V-->>U: problem or null
  alt file accepted
    U->>A: find(albumId)
    A-->>U: album
    U->>S: save(id, bytes)
    U->>A: save(album)
    U-)N: photoAdded(album, photo)
  else file refused
    U-->>C: Rejected
  end
```

hint: Compare the diagram with the sentence above it, one clause at a time.
hint: Two lines need to swap, one arrow needs a different head, and one line needs to go.
why: A sequence diagram is where an order bug is cheapest to find. Bytes first and album second can leave an unused file behind after a crash, which a cleanup job removes. The other order leaves an album pointing at nothing.

## text | booking-states | Draw the lifecycle of a booking
see: state

A photographer's slot is booked. A new booking is **Held**. From Held, `pay` leads to **Paid**, and `expire` leads to **Expired**. From Paid, `confirm` leads to **Confirmed**. A booking that is Held, Paid or Confirmed accepts `cancel` and becomes **Canceled**. Nothing else is allowed, and Expired and Canceled are ends.

Write it as `From --> To: event`, with `[*]` for the start and end marks.

```text starter
stateDiagram-v2
  [*] --> Held
  Held --> Paid: pay
```

```ts tests
const edges: [string, string, string][] = [];
for (const raw of answer.split('\n')) {
  const m = raw.trim().match(/^(\[\*\]|\w+)\s*-->\s*(\[\*\]|\w+)\s*(?::\s*(\w+).*)?$/);
  if (m) edges.push([m[1], m[2], m[3] ?? '']);
}
const moves = edges.filter(([a, b]) => a !== '[*]' && b !== '[*]').map(([a, b, e]) => `${a} ${e} ${b}`);

test('a booking starts as Held', () => {
  assert.deepEqual(edges.filter(([a]) => a === '[*]').map(([, b]) => b), ['Held']);
});
test('the paying path is there', () => {
  for (const move of ['Held pay Paid', 'Paid confirm Confirmed', 'Held expire Expired']) assert.ok(moves.includes(move), `missing: ${move}`);
});
test('it can be canceled from all three live states', () => {
  for (const s of ['Held', 'Paid', 'Confirmed']) assert.ok(moves.includes(`${s} cancel Canceled`), `no cancel from ${s}`);
});
test('nothing else is allowed', () => {
  assert.equal(moves.length, 6, `expected six transitions between states, found ${moves.length}: ${moves.join(', ')}`);
});
test('Expired and Canceled lead to the end mark', () => {
  for (const s of ['Expired', 'Canceled']) assert.ok(edges.some(([a, b]) => a === s && b === '[*]'), `${s} has no arrow to [*]`);
});
test('no other state is an end', () => {
  const ends = edges.filter(([, b]) => b === '[*]').map(([a]) => a).filter((a) => a !== 'Expired' && a !== 'Canceled');
  assert.deepEqual(ends, [], 'an end is a state that accepts no more events, and a Confirmed booking can still be canceled');
});
```

```text solution
stateDiagram-v2
  [*] --> Held
  Held --> Paid: pay
  Held --> Expired: expire
  Paid --> Confirmed: confirm
  Held --> Canceled: cancel
  Paid --> Canceled: cancel
  Confirmed --> Canceled: cancel
  Expired --> [*]
  Canceled --> [*]
```

```text wrong | Lets a paid booking expire
stateDiagram-v2
  [*] --> Held
  Held --> Paid: pay
  Held --> Expired: expire
  Paid --> Expired: expire
  Paid --> Confirmed: confirm
  Held --> Canceled: cancel
  Paid --> Canceled: cancel
  Confirmed --> Canceled: cancel
  Expired --> [*]
  Canceled --> [*]
```

```text wrong | Marks Confirmed as an end although it can still be canceled
stateDiagram-v2
  [*] --> Held
  Held --> Paid: pay
  Held --> Expired: expire
  Paid --> Confirmed: confirm
  Held --> Canceled: cancel
  Paid --> Canceled: cancel
  Confirmed --> Canceled: cancel
  Expired --> [*]
  Canceled --> [*]
  Confirmed --> [*]
```

hint: Six arrows join states, and three more belong to the start and end marks.
why: What you did not draw matters most: there is no `expire` from Paid. A timer that fires just after the payment must find no arrow to follow, or it takes the slot from someone who has paid for it.

## code | dead-ends | Find the states nobody can leave
see: state

A table can be checked by a program. Write `audit(table, start, finals)`. `table[state][event]` is the next state, and every state appears as a key.

Return `unreachable`, the states that cannot be reached from `start`, and `stuck`, the states from which **no** final state can be reached. A final state is not stuck. Sort both lists.

```ts setup
type Table = Record<string, Record<string, string>>;
```

```ts starter
function audit(table: Table, start: string, finals: string[]): { unreachable: string[]; stuck: string[] } {
  const stuck = Object.keys(table).filter((s) => Object.keys(table[s]).length === 0 && !finals.includes(s));
  return { unreachable: [], stuck: stuck.sort() };
}
```

```ts tests
const upload: Table = {
  pending: { start: 'uploading', cancel: 'canceled' },
  uploading: { received: 'processing', error: 'failed', cancel: 'canceled' },
  processing: { processed: 'ready', error: 'failed' },
  failed: { retry: 'uploading', cancel: 'canceled' },
  ready: {},
  canceled: {},
};
test('the upload machine of the chapter has no holes', () => {
  assert.deepEqual(audit(upload, 'pending', ['ready', 'canceled']), { unreachable: [], stuck: [] });
});
test('a state with no way out is stuck', () => {
  const t = { a: { go: 'b', ok: 'done' }, b: {}, done: {} };
  assert.deepEqual(audit(t, 'a', ['done']).stuck, ['b']);
});
test('two states that only lead to each other are stuck too', () => {
  const t = { a: { go: 'retrying', ok: 'done' }, retrying: { wait: 'waiting' }, waiting: { retry: 'retrying' }, done: {} };
  assert.deepEqual(audit(t, 'a', ['done']).stuck, ['retrying', 'waiting']);
});
test('a state that nothing leads to is unreachable', () => {
  const t = { a: { ok: 'done' }, review: { approve: 'done' }, appeal: { send: 'review' }, done: {} };
  assert.deepEqual(audit(t, 'a', ['done']), { unreachable: ['appeal', 'review'], stuck: [] });
});
test('a state can be unreachable and stuck at once', () => {
  const t = { a: { ok: 'done' }, limbo: { wait: 'limbo' }, done: {} };
  assert.deepEqual(audit(t, 'a', ['done']), { unreachable: ['limbo'], stuck: ['limbo'] }, 'check every key of the table, not only the states you can get to');
});
```

```ts solution
function audit(table: Table, start: string, finals: string[]): { unreachable: string[]; stuck: string[] } {
  const reach = (from: string) => {
    const seen = new Set([from]);
    for (const state of seen) for (const next of Object.values(table[state])) seen.add(next);
    return seen;
  };
  const states = Object.keys(table).sort();
  const live = reach(start);
  return {
    unreachable: states.filter((s) => !live.has(s)),
    stuck: states.filter((s) => !finals.some((f) => reach(s).has(f))),
  };
}
```

```ts wrong | Looks only for states with no arrows out
function audit(table: Table, start: string, finals: string[]): { unreachable: string[]; stuck: string[] } {
  const seen = new Set([start]);
  for (const state of seen) for (const next of Object.values(table[state])) seen.add(next);
  return {
    unreachable: Object.keys(table).filter((s) => !seen.has(s)).sort(),
    stuck: Object.keys(table).filter((s) => Object.keys(table[s]).length === 0 && !finals.includes(s)).sort(),
  };
}
```

```ts wrong | Looks for stuck states only among those that can be reached
function audit(table: Table, start: string, finals: string[]): { unreachable: string[]; stuck: string[] } {
  const reach = (from: string) => {
    const seen = new Set([from]);
    for (const state of seen) for (const next of Object.values(table[state])) seen.add(next);
    return seen;
  };
  const live = reach(start);
  return {
    unreachable: Object.keys(table).filter((s) => !live.has(s)).sort(),
    stuck: [...live].filter((s) => !finals.some((f) => reach(s).has(f))).sort(),
  };
}
```

hint: Both questions are the same walk: which states can be reached from here?
hint: A `Set` that you add to while looping over it visits the new entries too, so one loop is a whole search.
why: A loop with no exit looks busy and healthy in logs: the object keeps changing state and never finishes. A check like this in the test suite catches it when the table changes, before an order sits in it for a week.
