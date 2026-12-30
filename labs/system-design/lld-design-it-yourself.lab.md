---
title: Build two designs from the prompt alone
minutes: 45
goal: Write the food-delivery order's life cycle and the file system's move from their rules alone, then sort a rubric and order the 45 minutes.
---
These tasks give you a problem and tests, and nothing else. There is no starter code to fill in: decide the classes, the fields and the checks yourself, as you would in the round. The tests call only the public methods the instructions name, so any design that keeps the rules passes.

## code | order | Build the order's life cycle
see: food-delivery

Write a class `Order` for the food-delivery problem. `new Order(foodCents, feeCents)` makes an order in status `"placed"`. It has a readable `status` and these methods:

- `accept()`, `reject()`, `markReady()`, `cancel()`, and `pickUp(courier)` and `deliver(courier)`, which take a courier id.
- The only legal moves: from `placed`, accept to `"accepted"`, reject to `"rejected"`, or cancel. From `accepted`, markReady to `"ready"`, or cancel. From `ready`, pickUp to `"pickedUp"`, or cancel. From `pickedUp`, deliver to `"delivered"`. A cancel leads to `"canceled"`. Anything else throws an `Error`, and changes nothing.
- `assign(courier)` is allowed in `accepted` or `ready`, and only once. `pickUp` and `deliver` throw unless their courier is the one assigned.
- `owed()` returns the cents to charge: food plus fee for a delivered order, the food alone for an order canceled after it was accepted, 0 for one canceled before that or rejected. While the order is still open, it throws.

```ts starter
// Write class Order here. The instructions above are the whole specification.
```

```ts tests
const throwsAndKeeps = (o: Order, act: () => void, what: string) => {
  const before = o.status;
  assert.throws(act, undefined, what);
  assert.equal(o.status, before, `a refused ${what} must not change the status`);
};

test('a whole delivery ends delivered and owes food plus fee', () => {
  const o = new Order(2400, 350);
  o.accept(); o.assign('c7'); o.markReady(); o.pickUp('c7'); o.deliver('c7');
  assert.equal(o.status, 'delivered');
  assert.equal(o.owed(), 2750);
});
test('moves out of order are refused and change nothing', () => {
  const o = new Order(1000, 200);
  throwsAndKeeps(o, () => o.markReady(), 'markReady before accept');
  o.accept();
  throwsAndKeeps(o, () => o.accept(), 'second accept');
  throwsAndKeeps(o, () => o.reject(), 'reject after accept');
  o.assign('c1');
  throwsAndKeeps(o, () => o.deliver('c1'), 'deliver before pickup');
});
test('the cancel rule: free before acceptance, the food after it, never after pickup', () => {
  const early = new Order(1500, 300); early.cancel();
  assert.equal(early.status, 'canceled');
  assert.equal(early.owed(), 0, 'canceled before the restaurant accepted');
  const late = new Order(1500, 300); late.accept(); late.markReady(); late.cancel();
  assert.equal(late.owed(), 1500, 'canceled after acceptance pays for the food only');
  const gone = new Order(1500, 300); gone.accept(); gone.assign('c2'); gone.markReady(); gone.pickUp('c2');
  throwsAndKeeps(gone, () => gone.cancel(), 'cancel after pickup');
});
test('one courier per order, and only that courier moves it', () => {
  const o = new Order(800, 200);
  assert.throws(() => o.assign('c1'), undefined, 'a courier before the restaurant accepted');
  o.accept(); o.assign('c1');
  assert.throws(() => o.assign('c2'), undefined, 'a second courier on the same order');
  o.markReady();
  throwsAndKeeps(o, () => o.pickUp('c2'), 'pickup by a courier who was not assigned');
  o.pickUp('c1');
  throwsAndKeeps(o, () => o.deliver('c2'), 'delivery by another courier');
});
test('owed is a question for finished orders', () => {
  const open = new Order(900, 100); open.accept();
  assert.throws(() => open.owed(), undefined, 'an open order has nothing to charge yet');
  const no = new Order(900, 100); no.reject();
  assert.equal(no.owed(), 0);
});
```

```ts solution
type Status = 'placed' | 'accepted' | 'ready' | 'pickedUp' | 'delivered' | 'rejected' | 'canceled';
const NEXT: Record<string, Record<string, Status>> = {
  placed: { accept: 'accepted', reject: 'rejected', cancel: 'canceled' },
  accepted: { markReady: 'ready', cancel: 'canceled' },
  ready: { pickUp: 'pickedUp', cancel: 'canceled' },
  pickedUp: { deliver: 'delivered' },
};
class Order {
  status: Status = 'placed';
  private courier: string | null = null;
  private acceptedFirst = false;
  constructor(private food: number, private fee: number) {}
  private move(action: string) {
    const next = NEXT[this.status]?.[action];
    if (!next) throw new Error(`order is ${this.status}: cannot ${action}`);
    if (next === 'accepted') this.acceptedFirst = true;
    this.status = next;
  }
  private by(courier: string) {
    if (courier !== this.courier) throw new Error(`${courier} is not this order's courier`);
  }
  accept() { this.move('accept'); }
  reject() { this.move('reject'); }
  markReady() { this.move('markReady'); }
  cancel() { this.move('cancel'); }
  assign(courier: string) {
    if (this.courier !== null || (this.status !== 'accepted' && this.status !== 'ready')) throw new Error('cannot assign now');
    this.courier = courier;
  }
  pickUp(courier: string) { this.by(courier); this.move('pickUp'); }
  deliver(courier: string) { this.by(courier); this.move('deliver'); }
  owed(): number {
    if (this.status === 'delivered') return this.food + this.fee;
    if (this.status === 'canceled') return this.acceptedFirst ? this.food : 0;
    if (this.status === 'rejected') return 0;
    throw new Error('the order is still open');
  }
}
```

```ts wrong | Lets a customer cancel after the courier has the food
type Status = 'placed' | 'accepted' | 'ready' | 'pickedUp' | 'delivered' | 'rejected' | 'canceled';
const NEXT: Record<string, Record<string, Status>> = {
  placed: { accept: 'accepted', reject: 'rejected', cancel: 'canceled' },
  accepted: { markReady: 'ready', cancel: 'canceled' },
  ready: { pickUp: 'pickedUp', cancel: 'canceled' },
  pickedUp: { deliver: 'delivered', cancel: 'canceled' },
};
class Order {
  status: Status = 'placed';
  private courier: string | null = null;
  private acceptedFirst = false;
  constructor(private food: number, private fee: number) {}
  private move(action: string) {
    const next = NEXT[this.status]?.[action];
    if (!next) throw new Error(`order is ${this.status}: cannot ${action}`);
    if (next === 'accepted') this.acceptedFirst = true;
    this.status = next;
  }
  private by(courier: string) { if (courier !== this.courier) throw new Error('wrong courier'); }
  accept() { this.move('accept'); }
  reject() { this.move('reject'); }
  markReady() { this.move('markReady'); }
  cancel() { this.move('cancel'); }
  assign(courier: string) {
    if (this.courier !== null || (this.status !== 'accepted' && this.status !== 'ready')) throw new Error('cannot assign now');
    this.courier = courier;
  }
  pickUp(courier: string) { this.by(courier); this.move('pickUp'); }
  deliver(courier: string) { this.by(courier); this.move('deliver'); }
  owed(): number {
    if (this.status === 'delivered') return this.food + this.fee;
    if (this.status === 'canceled') return this.acceptedFirst ? this.food : 0;
    if (this.status === 'rejected') return 0;
    throw new Error('the order is still open');
  }
}
```

```ts wrong | Refunds everything on any cancel, so the restaurant is never paid for food it made
type Status = 'placed' | 'accepted' | 'ready' | 'pickedUp' | 'delivered' | 'rejected' | 'canceled';
const NEXT: Record<string, Record<string, Status>> = {
  placed: { accept: 'accepted', reject: 'rejected', cancel: 'canceled' },
  accepted: { markReady: 'ready', cancel: 'canceled' },
  ready: { pickUp: 'pickedUp', cancel: 'canceled' },
  pickedUp: { deliver: 'delivered' },
};
class Order {
  status: Status = 'placed';
  private courier: string | null = null;
  constructor(private food: number, private fee: number) {}
  private move(action: string) {
    const next = NEXT[this.status]?.[action];
    if (!next) throw new Error(`order is ${this.status}: cannot ${action}`);
    this.status = next;
  }
  private by(courier: string) { if (courier !== this.courier) throw new Error('wrong courier'); }
  accept() { this.move('accept'); }
  reject() { this.move('reject'); }
  markReady() { this.move('markReady'); }
  cancel() { this.move('cancel'); }
  assign(courier: string) {
    if (this.courier !== null || (this.status !== 'accepted' && this.status !== 'ready')) throw new Error('cannot assign now');
    this.courier = courier;
  }
  pickUp(courier: string) { this.by(courier); this.move('pickUp'); }
  deliver(courier: string) { this.by(courier); this.move('deliver'); }
  owed(): number {
    if (this.status === 'delivered') return this.food + this.fee;
    if (this.status === 'canceled' || this.status === 'rejected') return 0;
    throw new Error('the order is still open');
  }
}
```

```ts wrong | A second courier quietly replaces the first
type Status = 'placed' | 'accepted' | 'ready' | 'pickedUp' | 'delivered' | 'rejected' | 'canceled';
const NEXT: Record<string, Record<string, Status>> = {
  placed: { accept: 'accepted', reject: 'rejected', cancel: 'canceled' },
  accepted: { markReady: 'ready', cancel: 'canceled' },
  ready: { pickUp: 'pickedUp', cancel: 'canceled' },
  pickedUp: { deliver: 'delivered' },
};
class Order {
  status: Status = 'placed';
  private courier: string | null = null;
  private acceptedFirst = false;
  constructor(private food: number, private fee: number) {}
  private move(action: string) {
    const next = NEXT[this.status]?.[action];
    if (!next) throw new Error(`order is ${this.status}: cannot ${action}`);
    if (next === 'accepted') this.acceptedFirst = true;
    this.status = next;
  }
  private by(courier: string) { if (courier !== this.courier) throw new Error('wrong courier'); }
  accept() { this.move('accept'); }
  reject() { this.move('reject'); }
  markReady() { this.move('markReady'); }
  cancel() { this.move('cancel'); }
  assign(courier: string) {
    if (this.status !== 'accepted' && this.status !== 'ready') throw new Error('cannot assign now');
    this.courier = courier;
  }
  pickUp(courier: string) { this.by(courier); this.move('pickUp'); }
  deliver(courier: string) { this.by(courier); this.move('deliver'); }
  owed(): number {
    if (this.status === 'delivered') return this.food + this.fee;
    if (this.status === 'canceled') return this.acceptedFirst ? this.food : 0;
    if (this.status === 'rejected') return 0;
    throw new Error('the order is still open');
  }
}
```

```ts wrong | Moves the status first and checks the courier afterward
type Status = 'placed' | 'accepted' | 'ready' | 'pickedUp' | 'delivered' | 'rejected' | 'canceled';
const NEXT: Record<string, Record<string, Status>> = {
  placed: { accept: 'accepted', reject: 'rejected', cancel: 'canceled' },
  accepted: { markReady: 'ready', cancel: 'canceled' },
  ready: { pickUp: 'pickedUp', cancel: 'canceled' },
  pickedUp: { deliver: 'delivered' },
};
class Order {
  status: Status = 'placed';
  private courier: string | null = null;
  private acceptedFirst = false;
  constructor(private food: number, private fee: number) {}
  private move(action: string) {
    const next = NEXT[this.status]?.[action];
    if (!next) throw new Error(`order is ${this.status}: cannot ${action}`);
    if (next === 'accepted') this.acceptedFirst = true;
    this.status = next;
  }
  private by(courier: string) { if (courier !== this.courier) throw new Error('wrong courier'); }
  accept() { this.move('accept'); }
  reject() { this.move('reject'); }
  markReady() { this.move('markReady'); }
  cancel() { this.move('cancel'); }
  assign(courier: string) {
    if (this.courier !== null || (this.status !== 'accepted' && this.status !== 'ready')) throw new Error('cannot assign now');
    this.courier = courier;
  }
  pickUp(courier: string) { this.move('pickUp'); this.by(courier); }
  deliver(courier: string) { this.move('deliver'); this.by(courier); }
  owed(): number {
    if (this.status === 'delivered') return this.food + this.fee;
    if (this.status === 'canceled') return this.acceptedFirst ? this.food : 0;
    if (this.status === 'rejected') return 0;
    throw new Error('the order is still open');
  }
}
```

hint: Write the legal moves as a table from status and action to the next status, and send every action through one method that looks it up.
hint: What a cancel costs depends on whether the order was ever accepted, so the order has to remember that.
hint: Check who is asking before you change anything, so that a refusal leaves the order as it was.
why: Three apps change the same order. With the moves in one table and one method, a tap that arrives late or twice is refused in one place, and the cancel rule is a fact you can test instead of a convention each app keeps.

## code | move | Move a directory without breaking the tree
see: file-system

Write a class `FileSystem` for the in-memory file system. Paths are absolute, such as `/home/ana`, and `/` is the root.

- `mkdirs(path)` makes the directory and any missing parents.
- `write(path, bytes)` creates the file, or replaces its size if it exists. Its parent directory must exist.
- `size(path)` returns a file's bytes, or the total of every file below a directory.
- `list(path)` returns the names inside a directory, sorted. For a file, it returns the file's own name, alone in the list.
- `move(from, to)` moves a file or directory so that its new full path is `to`. The parent of `to` must exist and `to` must not. Moving `/`, or a directory into itself or anything below it, throws.
- Anything that fails throws an `Error` and changes nothing.

Size is asked far more often than files change, so think about where the totals live. The tests check only the answers.

```ts starter
// Write class FileSystem here. The instructions above are the whole specification.
```

```ts tests
test('sizes add up through every level, and a rewrite replaces the size', () => {
  const fs = new FileSystem();
  fs.mkdirs('/home/ana/notes');
  fs.write('/home/ana/notes/a.txt', 300);
  fs.write('/home/ana/b.txt', 50);
  assert.equal(fs.size('/home/ana/notes'), 300);
  assert.equal(fs.size('/'), 350);
  fs.write('/home/ana/notes/a.txt', 100);
  assert.equal(fs.size('/home'), 150, 'writing a file again replaces its size, it does not add to it');
  assert.deepEqual(fs.list('/home/ana'), ['b.txt', 'notes']);
});
test('listing a file gives its own name', () => {
  const fs = new FileSystem();
  fs.mkdirs('/home/ana'); fs.write('/home/ana/b.txt', 50);
  assert.deepEqual(fs.list('/home/ana/b.txt'), ['b.txt']);
  assert.deepEqual(fs.list('/home'), ['ana']);
});
test('moving a directory moves its size with it', () => {
  const fs = new FileSystem();
  fs.mkdirs('/a/b/c'); fs.mkdirs('/x/y');
  fs.write('/a/b/c/f', 40); fs.write('/a/g', 2);
  fs.move('/a/b', '/x/y/b2');
  assert.equal(fs.size('/a'), 2, 'the old parent and everything above it lose the size');
  assert.equal(fs.size('/x'), 40, 'the new parent and everything above it gain it');
  assert.equal(fs.size('/'), 42);
  assert.deepEqual(fs.list('/x/y'), ['b2']);
  assert.deepEqual(fs.list('/a'), ['g']);
  assert.equal(fs.size('/x/y/b2/c/f'), 40);
});
test('a directory cannot be moved inside itself, and nothing changes', () => {
  const fs = new FileSystem();
  fs.mkdirs('/a/b/c'); fs.write('/a/b/c/f', 7);
  assert.throws(() => fs.move('/a', '/a/b/c/a2'), undefined, 'this would cut a loop out of the tree');
  assert.throws(() => fs.move('/a/b', '/a/b/b'), undefined, 'directly inside itself');
  assert.deepEqual(fs.list('/'), ['a']);
  assert.equal(fs.size('/'), 7);
  assert.throws(() => fs.move('/', '/z'), undefined, 'the root has nowhere to go');
});
test('a move never overwrites, and needs an existing parent', () => {
  const fs = new FileSystem();
  fs.mkdirs('/a'); fs.mkdirs('/b');
  fs.write('/a/f', 5); fs.write('/b/f', 9);
  assert.throws(() => fs.move('/a/f', '/b/f'), undefined, 'the target exists');
  assert.equal(fs.size('/b/f'), 9);
  assert.throws(() => fs.move('/a/f', '/nowhere/f'), undefined, 'the target parent does not exist');
  assert.equal(fs.size('/a'), 5);
});
```

```ts solution
type Node = { parent: Node | null; size: number; kids: Map<string, Node> | null };
class FileSystem {
  private root: Node = { parent: null, size: 0, kids: new Map() };
  private split(path: string) { return path.split('/').filter((p) => p !== ''); }
  private find(path: string): Node {
    let n = this.root;
    for (const name of this.split(path)) {
      const next = n.kids?.get(name);
      if (!next) throw new Error(`no such path: ${path}`);
      n = next;
    }
    return n;
  }
  private add(n: Node | null, delta: number) { for (; n; n = n.parent) n.size += delta; }
  private placeOf(path: string): [Node, string] {
    const names = this.split(path);
    const name = names.pop();
    const dir = this.find('/' + names.join('/'));
    if (!name || !dir.kids) throw new Error(`no directory for ${path}`);
    return [dir, name];
  }
  mkdirs(path: string) {
    let n = this.root;
    for (const name of this.split(path)) {
      if (!n.kids) throw new Error(`${name} is under a file`);
      if (!n.kids.has(name)) n.kids.set(name, { parent: n, size: 0, kids: new Map() });
      n = n.kids.get(name)!;
    }
  }
  write(path: string, bytes: number) {
    const [dir, name] = this.placeOf(path);
    const old = dir.kids!.get(name);
    if (old?.kids) throw new Error(`${path} is a directory`);
    const f = old ?? { parent: dir, size: 0, kids: null };
    dir.kids!.set(name, f);
    this.add(dir, bytes - f.size);
    f.size = bytes;
  }
  size(path: string) { return this.find(path).size; }
  list(path: string) { const kids = this.find(path).kids; return kids ? [...kids.keys()].sort() : [this.split(path).pop()!]; }
  move(from: string, to: string) {
    const node = this.find(from);
    const [dest, name] = this.placeOf(to);
    if (node === this.root || dest.kids!.has(name)) throw new Error(`cannot move ${from} to ${to}`);
    for (let d: Node | null = dest; d; d = d.parent) if (d === node) throw new Error(`${from} cannot go inside itself`);
    const old = node.parent!;
    old.kids!.delete(this.split(from).pop()!);
    this.add(old, -node.size);
    node.parent = dest;
    dest.kids!.set(name, node);
    this.add(dest, node.size);
  }
}
```

```ts wrong | Has no check for a move inside itself
type Node = { parent: Node | null; size: number; kids: Map<string, Node> | null };
class FileSystem {
  private root: Node = { parent: null, size: 0, kids: new Map() };
  private split(path: string) { return path.split('/').filter((p) => p !== ''); }
  private find(path: string): Node {
    let n = this.root;
    for (const name of this.split(path)) {
      const next = n.kids?.get(name);
      if (!next) throw new Error(`no such path: ${path}`);
      n = next;
    }
    return n;
  }
  private add(n: Node | null, delta: number) { for (; n; n = n.parent) n.size += delta; }
  private placeOf(path: string): [Node, string] {
    const names = this.split(path);
    const name = names.pop();
    const dir = this.find('/' + names.join('/'));
    if (!name || !dir.kids) throw new Error(`no directory for ${path}`);
    return [dir, name];
  }
  mkdirs(path: string) {
    let n = this.root;
    for (const name of this.split(path)) {
      if (!n.kids) throw new Error(`${name} is under a file`);
      if (!n.kids.has(name)) n.kids.set(name, { parent: n, size: 0, kids: new Map() });
      n = n.kids.get(name)!;
    }
  }
  write(path: string, bytes: number) {
    const [dir, name] = this.placeOf(path);
    const old = dir.kids!.get(name);
    if (old?.kids) throw new Error(`${path} is a directory`);
    const f = old ?? { parent: dir, size: 0, kids: null };
    dir.kids!.set(name, f);
    this.add(dir, bytes - f.size);
    f.size = bytes;
  }
  size(path: string) { return this.find(path).size; }
  list(path: string) { const kids = this.find(path).kids; return kids ? [...kids.keys()].sort() : [this.split(path).pop()!]; }
  move(from: string, to: string) {
    const node = this.find(from);
    const [dest, name] = this.placeOf(to);
    if (node === this.root || dest.kids!.has(name)) throw new Error(`cannot move ${from} to ${to}`);
    const old = node.parent!;
    old.kids!.delete(this.split(from).pop()!);
    this.add(old, -node.size);
    node.parent = dest;
    dest.kids!.set(name, node);
    this.add(dest, node.size);
  }
}
```

```ts wrong | Updates only the nearest directory's total, not the ones above it
type Node = { parent: Node | null; size: number; kids: Map<string, Node> | null };
class FileSystem {
  private root: Node = { parent: null, size: 0, kids: new Map() };
  private split(path: string) { return path.split('/').filter((p) => p !== ''); }
  private find(path: string): Node {
    let n = this.root;
    for (const name of this.split(path)) {
      const next = n.kids?.get(name);
      if (!next) throw new Error(`no such path: ${path}`);
      n = next;
    }
    return n;
  }
  private add(n: Node | null, delta: number) { if (n) n.size += delta; }
  private placeOf(path: string): [Node, string] {
    const names = this.split(path);
    const name = names.pop();
    const dir = this.find('/' + names.join('/'));
    if (!name || !dir.kids) throw new Error(`no directory for ${path}`);
    return [dir, name];
  }
  mkdirs(path: string) {
    let n = this.root;
    for (const name of this.split(path)) {
      if (!n.kids) throw new Error(`${name} is under a file`);
      if (!n.kids.has(name)) n.kids.set(name, { parent: n, size: 0, kids: new Map() });
      n = n.kids.get(name)!;
    }
  }
  write(path: string, bytes: number) {
    const [dir, name] = this.placeOf(path);
    const old = dir.kids!.get(name);
    if (old?.kids) throw new Error(`${path} is a directory`);
    const f = old ?? { parent: dir, size: 0, kids: null };
    dir.kids!.set(name, f);
    this.add(dir, bytes - f.size);
    f.size = bytes;
  }
  size(path: string) { return this.find(path).size; }
  list(path: string) { const kids = this.find(path).kids; return kids ? [...kids.keys()].sort() : [this.split(path).pop()!]; }
  move(from: string, to: string) {
    const node = this.find(from);
    const [dest, name] = this.placeOf(to);
    if (node === this.root || dest.kids!.has(name)) throw new Error(`cannot move ${from} to ${to}`);
    for (let d: Node | null = dest; d; d = d.parent) if (d === node) throw new Error(`${from} cannot go inside itself`);
    const old = node.parent!;
    old.kids!.delete(this.split(from).pop()!);
    this.add(old, -node.size);
    node.parent = dest;
    dest.kids!.set(name, node);
    this.add(dest, node.size);
  }
}
```

```ts wrong | Adds a rewritten file's new size on top of the old one
type Node = { parent: Node | null; size: number; kids: Map<string, Node> | null };
class FileSystem {
  private root: Node = { parent: null, size: 0, kids: new Map() };
  private split(path: string) { return path.split('/').filter((p) => p !== ''); }
  private find(path: string): Node {
    let n = this.root;
    for (const name of this.split(path)) {
      const next = n.kids?.get(name);
      if (!next) throw new Error(`no such path: ${path}`);
      n = next;
    }
    return n;
  }
  private add(n: Node | null, delta: number) { for (; n; n = n.parent) n.size += delta; }
  private placeOf(path: string): [Node, string] {
    const names = this.split(path);
    const name = names.pop();
    const dir = this.find('/' + names.join('/'));
    if (!name || !dir.kids) throw new Error(`no directory for ${path}`);
    return [dir, name];
  }
  mkdirs(path: string) {
    let n = this.root;
    for (const name of this.split(path)) {
      if (!n.kids) throw new Error(`${name} is under a file`);
      if (!n.kids.has(name)) n.kids.set(name, { parent: n, size: 0, kids: new Map() });
      n = n.kids.get(name)!;
    }
  }
  write(path: string, bytes: number) {
    const [dir, name] = this.placeOf(path);
    const old = dir.kids!.get(name);
    if (old?.kids) throw new Error(`${path} is a directory`);
    const f = old ?? { parent: dir, size: 0, kids: null };
    dir.kids!.set(name, f);
    this.add(dir, bytes);
    f.size = bytes;
  }
  size(path: string) { return this.find(path).size; }
  list(path: string) { const kids = this.find(path).kids; return kids ? [...kids.keys()].sort() : [this.split(path).pop()!]; }
  move(from: string, to: string) {
    const node = this.find(from);
    const [dest, name] = this.placeOf(to);
    if (node === this.root || dest.kids!.has(name)) throw new Error(`cannot move ${from} to ${to}`);
    for (let d: Node | null = dest; d; d = d.parent) if (d === node) throw new Error(`${from} cannot go inside itself`);
    const old = node.parent!;
    old.kids!.delete(this.split(from).pop()!);
    this.add(old, -node.size);
    node.parent = dest;
    dest.kids!.set(name, node);
    this.add(dest, node.size);
  }
}
```

```ts wrong | Overwrites whatever is already at the target
type Node = { parent: Node | null; size: number; kids: Map<string, Node> | null };
class FileSystem {
  private root: Node = { parent: null, size: 0, kids: new Map() };
  private split(path: string) { return path.split('/').filter((p) => p !== ''); }
  private find(path: string): Node {
    let n = this.root;
    for (const name of this.split(path)) {
      const next = n.kids?.get(name);
      if (!next) throw new Error(`no such path: ${path}`);
      n = next;
    }
    return n;
  }
  private add(n: Node | null, delta: number) { for (; n; n = n.parent) n.size += delta; }
  private placeOf(path: string): [Node, string] {
    const names = this.split(path);
    const name = names.pop();
    const dir = this.find('/' + names.join('/'));
    if (!name || !dir.kids) throw new Error(`no directory for ${path}`);
    return [dir, name];
  }
  mkdirs(path: string) {
    let n = this.root;
    for (const name of this.split(path)) {
      if (!n.kids) throw new Error(`${name} is under a file`);
      if (!n.kids.has(name)) n.kids.set(name, { parent: n, size: 0, kids: new Map() });
      n = n.kids.get(name)!;
    }
  }
  write(path: string, bytes: number) {
    const [dir, name] = this.placeOf(path);
    const old = dir.kids!.get(name);
    if (old?.kids) throw new Error(`${path} is a directory`);
    const f = old ?? { parent: dir, size: 0, kids: null };
    dir.kids!.set(name, f);
    this.add(dir, bytes - f.size);
    f.size = bytes;
  }
  size(path: string) { return this.find(path).size; }
  list(path: string) { const kids = this.find(path).kids; return kids ? [...kids.keys()].sort() : [this.split(path).pop()!]; }
  move(from: string, to: string) {
    const node = this.find(from);
    const [dest, name] = this.placeOf(to);
    if (node === this.root) throw new Error(`cannot move ${from} to ${to}`);
    for (let d: Node | null = dest; d; d = d.parent) if (d === node) throw new Error(`${from} cannot go inside itself`);
    const old = node.parent!;
    old.kids!.delete(this.split(from).pop()!);
    this.add(old, -node.size);
    node.parent = dest;
    dest.kids!.set(name, node);
    this.add(dest, node.size);
  }
}
```

hint: Give every node a link to its parent. Then a change to a file can walk up to the root, and a move can walk up from its destination.
hint: Before a move changes anything, walk up from the destination directory. If you meet the node being moved, refuse.
hint: When a file is written again, the change to every total above it is the new size minus the old one.
why: The loop check and the totals on the path up are the two parts that keep the tree a tree and keep size cheap. Without the check, one call detaches a directory and everything in it, and nothing is lost on screen until someone looks for it.

## sort | score | Strong answer or common gap
see: rubric

Sort each line from an attempt at the food-delivery problem by how the rubric scores it.

item: The order's moves are a table, and every other move is refused in one method || Strong answer || The life cycle is explicit, so a late or repeated tap from any app is refused in one place.
item: Assigning a courier checks that the order and the courier are both free and writes the assignment in one step || Strong answer || Check and change are one step, which is what makes two accepts end with one winner.
item: Order lines copy each dish's price when the order is placed || Strong answer || The prices are fixed when the customer agreed to them.
item: The card is authorized when the order is placed and captured at delivery || Strong answer || What is captured can then follow the cancel rule exactly.
item: A status field that each of the three apps sets to the value it wants || Common gap || Nothing refuses an illegal move, so a restaurant can mark a canceled order ready.
item: The app reads whether a courier is free, shows the offer, and assigns when the courier taps accept || Common gap || The read and the write are apart, so two couriers can both be told yes.
item: One OrderService class holds the status, the prices, the fee rules and the courier logic || Common gap || Every rule lives in one class, and the order is a record with no behavior.
item: “Add a lock” as the whole answer to two couriers at once || Common gap || It names no shared state and says nothing about a second server.

why: The rubric rewards rules that live in one place and claims made in one step. The gaps are all the same mistake in different clothes: a rule that some caller is trusted to remember.

## order | plan | Spend the 45 minutes
see: plan

Put the steps of a 45-minute attempt in the order the chapter's plan gives them.

step: Read the prompt twice and say the plan in one line
step: Write your clarifying questions, then the use cases and what is out of scope
step: List the entities, the values and the main operations
step: State two to four invariants, each with the class that owns it
step: Draw five to eight classes with their relationships
step: Name the one or two places where behavior varies
step: Code the use case with the most rules in it, refusals included
step: Walk one scenario with real values, then score the attempt before opening the outline

why: Each step produces what the next one uses. Coding before the invariants are stated produces code with nothing to protect, and scoring after reading the outline measures what you read, not what you designed.
