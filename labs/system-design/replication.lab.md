---
title: Keep the copies honest
minutes: 50
goal: Set quorums that always see the last write, send reads to followers without showing anyone the past, promote a leader without split brain, and find one differing key range among a thousand.
---
The database now has copies, and the copies disagree for a moment after every write. You decide who may be asked, who may lead and what has to be copied again. The replicas in this lab are small simulations with the same rules as the real ones, and they fail on command.

## code | quorums | Set three quorums
see: leaderless

Every item is stored on `n` replicas. A write waits for `w` confirmations and a read asks `r` replicas and takes the newest answer. Choose `w` and `r` for three kinds of data:

- **cart**, 3 replicas: a read always sees the last confirmed write. Reads and writes both work with one replica down.
- **catalog**, 3 replicas: a read always sees the last confirmed write. It is read so often that a read may ask only one replica. Writes may stop when a replica is down.
- **profile**, 5 replicas, one user's profile fields: a read always sees the last confirmed write. Reads and writes both work with two replicas down.

The checks do not use a formula. They try every set of replicas that can confirm a write against every set that a read can ask.

```ts setup
interface Quorum { n: number; w: number; r: number }
const setsOf = (n: number, size: number) => Array.from({ length: 2 ** n }, (_, bits) => Array.from({ length: n }, (_x, i) => i).filter((i) => bits & (1 << i))).filter((s) => s.length === size);
/** Returns a write and a read that miss each other, or null if there is no such pair. */
function missed({ n, w, r }: Quorum): string | null {
  for (const wrote of setsOf(n, w)) {
    for (const asked of setsOf(n, r)) if (!asked.some((i) => wrote.includes(i))) return `the write is on replicas ${wrote.join(', ') || 'none'} and the read asks ${asked.join(', ') || 'none'}`;
  }
  return null;
}
```

```ts starter
const cart: Quorum = { n: 3, w: 1, r: 1 };
const catalog: Quorum = { n: 3, w: 1, r: 1 };
const profile: Quorum = { n: 5, w: 3, r: 2 };
```

```ts tests
const seesLastWrite = (q: Quorum) => { const pair = missed(q); assert.ok(pair === null, `a read can miss the last write: ${pair}`); };
const works = (q: Quorum, down: number) => {
  assert.ok(q.w <= q.n - down, `with ${down} of ${q.n} replicas down, a write cannot get ${q.w} confirmations`);
  assert.ok(q.r <= q.n - down, `with ${down} of ${q.n} replicas down, a read cannot ask ${q.r}`);
};
test('cart: a read sees the last write, and one replica may fail', () => {
  assert.equal(cart.n, 3); seesLastWrite(cart); works(cart, 1);
});
test('catalog: a read asks one replica and still sees the last write', () => {
  assert.equal(catalog.n, 3); assert.equal(catalog.r, 1, 'replicas asked by a read'); seesLastWrite(catalog);
});
test('profile: a read sees the last write, and two replicas may fail', () => {
  assert.equal(profile.n, 5); seesLastWrite(profile); works(profile, 2);
});
```

```ts solution
const cart: Quorum = { n: 3, w: 2, r: 2 };
const catalog: Quorum = { n: 3, w: 3, r: 1 };
const profile: Quorum = { n: 5, w: 3, r: 3 };
```

```ts wrong | Thinks that a majority of writes is enough on its own
const cart: Quorum = { n: 3, w: 2, r: 1 };
const catalog: Quorum = { n: 3, w: 2, r: 1 };
const profile: Quorum = { n: 5, w: 3, r: 2 };
```

```ts wrong | Writes everywhere, so one dead replica stops profile writes
const cart: Quorum = { n: 3, w: 2, r: 2 };
const catalog: Quorum = { n: 3, w: 3, r: 1 };
const profile: Quorum = { n: 5, w: 5, r: 1 };
```

hint: The set that confirmed the write and the set that is asked must share a replica. That needs `w + r` to be greater than `n`.
hint: To work with `d` replicas down, neither `w` nor `r` may be greater than `n - d`.
why: The catalog buys its cheap reads with fragile writes: one dead replica and nobody can change a price. For most data the majority on both sides is the calm choice, and it is why replica counts are odd. Overlap is all these checks prove. It is not linearizability: a read that runs while a write is still landing can see the new value and a later read the old one, so a balance or a stock count belongs on a single leader or a consensus group, not on quorums.

## code | sessions | Never show a user the past
see: lag

Ana posts a comment, reloads, and it is gone, because the reload went to a follower that is behind. Every replica knows the `position` in the log that it has applied. Use it.

Finish `Router`:

- `wrote(user, position)` is called after a write, with the log position of that write.
- `choose(user)` returns the replica for the user's next read. It must have reached everything this user **wrote** and everything this user has already **seen**, which is the position of the replica each earlier read went to.
- If any follower qualifies, use a follower. Only if none does, use the leader.

```ts setup
interface Replica { name: string; position: number }
```

```ts starter
class Router {
  constructor(private leader: Replica, private followers: Replica[]) {}

  wrote(user: string, position: number): void {
  }

  choose(user: string): Replica {
    return this.followers[0];
  }
}
```

```ts tests
const cluster = (leader: number, ...followers: number[]) => {
  const l = { name: 'leader', position: leader };
  const f = followers.map((position, i) => ({ name: `follower-${i + 1}`, position }));
  return { l, f, router: new Router(l, f) };
};
test('Ana sees her own comment at once, and Ben is served by a follower', () => {
  const { l, router } = cluster(100, 98, 97);
  l.position = 101;
  router.wrote('ana', 101);
  assert.equal(router.choose('ana').name, 'leader', 'no follower has reached position 101');
  assert.notEqual(router.choose('ben').name, 'leader', 'Ben wrote nothing, so his reads need not load the leader');
});
test('as soon as one follower has caught up, Ana reads from it', () => {
  const { f, router } = cluster(101, 98, 97);
  router.wrote('ana', 101);
  f[1].position = 101;
  assert.equal(router.choose('ana').name, 'follower-2');
});
test('time never goes backward for a user who only reads', () => {
  const { f, router } = cluster(120, 110, 110);
  const first = router.choose('chi');
  assert.notEqual(first.name, 'leader', 'Chi wrote nothing, so a follower will do');
  // Both followers are replaced by fresh copies that are still catching up.
  f[0].position = 90;
  f[1].position = 100;
  const next = router.choose('chi');
  assert.ok(next.position >= 110, `Chi has seen position 110, and the next read goes to ${next.name}, which is at ${next.position}`);
});
test('10,000 mixed requests: nobody sees the past, and followers do most of the work', () => {
  const random = seeded(5);
  const { l, f, router } = cluster(0, 0, 0, 0);
  const known = new Map<string, number>();
  let onLeader = 0;
  for (let i = 0; i < 10000; i += 1) {
    const user = `user-${Math.floor(random() * 25)}`;
    f.forEach((x, k) => { if (random() < 0.5) x.position = Math.max(x.position, l.position - k * 6); });
    if (random() < 0.1) { l.position += 1; router.wrote(user, l.position); known.set(user, l.position); continue; }
    const chosen = router.choose(user);
    const needs = known.get(user) ?? 0;
    assert.ok(chosen.position >= needs, `${user} knows position ${needs} and was sent to ${chosen.name}, which is at ${chosen.position}`);
    if (chosen === l) { onLeader += 1; assert.ok(f.every((x) => x.position < needs), `a follower had reached position ${needs}, and the read went to the leader`); }
    known.set(user, chosen.position);
  }
  assert.ok(onLeader < 500, `${onLeader} of about 9,000 reads went to the leader`);
});
```

```ts solution
class Router {
  private known = new Map<string, number>();

  constructor(private leader: Replica, private followers: Replica[]) {}

  wrote(user: string, position: number): void {
    this.known.set(user, Math.max(position, this.known.get(user) ?? 0));
  }

  choose(user: string): Replica {
    const needs = this.known.get(user) ?? 0;
    const chosen = this.followers.find((f) => f.position >= needs) ?? this.leader;
    this.known.set(user, chosen.position);
    return chosen;
  }
}
```

```ts wrong | Remembers what the user wrote and forgets what the user has seen
class Router {
  private known = new Map<string, number>();
  constructor(private leader: Replica, private followers: Replica[]) {}
  wrote(user: string, position: number): void { this.known.set(user, position); }
  choose(user: string): Replica {
    const needs = this.known.get(user) ?? 0;
    return [...this.followers].reverse().find((f) => f.position >= needs) ?? this.leader;
  }
}
```

```ts wrong | Sends everyone who ever wrote to the leader for good
class Router {
  private writers = new Set<string>();
  constructor(private leader: Replica, private followers: Replica[]) {}
  wrote(user: string): void { this.writers.add(user); }
  choose(user: string): Replica {
    if (this.writers.has(user)) return this.leader;
    return this.followers.reduce((a, b) => (b.position > a.position ? b : a));
  }
}
```

hint: One number per user is enough: the highest position they know, from a write or from a read.
hint: Update that number in `choose` too, with the position of the replica you return.
why: You gave two guarantees with one number, read-your-writes and monotonic reads, and the leader still gets only a few of the reads. In production the number travels in the session or a cookie, because the user's next request may reach another application server.

## code | failover | Promote one leader, not two
see: failover

The leader does not answer. The program that manages the cluster runs on **both** sides of a broken link, so each side asks itself the same question: may I promote someone?

Write two things:

- `promote(nodes)` looks at all nodes of the cluster. Without a **majority** of them reachable, it returns `null`. Otherwise it returns the reachable node with the highest `position` as `leader`, and an `epoch` one higher than any epoch among the reachable nodes.
- `Storage.write(epoch, key, value)` stores the value and returns `true`, unless it has already seen a write with a higher epoch. Then it changes nothing and returns `false`. This is fencing.

```ts setup
interface Node { name: string; reachable: boolean; position: number; epoch: number }
```

```ts starter
function promote(nodes: Node[]): { leader: string; epoch: number } | null {
  const first = nodes.find((n) => n.reachable);
  return first ? { leader: first.name, epoch: first.epoch } : null;
}

class Storage {
  data = new Map<string, number>();

  write(epoch: number, key: string, value: number): boolean {
    this.data.set(key, value);
    return true;
  }
}
```

```ts tests
/** Five nodes. east-1 is the old leader. Each side of the broken link sees only its own nodes. */
const seenFrom = (side: 'east' | 'west'): Node[] => [
  { name: 'east-1', position: 500, epoch: 4 }, { name: 'east-2', position: 499, epoch: 4 },
  { name: 'west-1', position: 489, epoch: 4 }, { name: 'west-2', position: 497, epoch: 4 }, { name: 'west-3', position: 480, epoch: 4 },
].map((n) => ({ ...n, reachable: n.name.startsWith(side) }));

test('the side with three of five nodes promotes the one with the most complete log', () => {
  assert.equal(promote(seenFrom('west'))?.leader, 'west-2');
});
test('the side with two of five nodes promotes nobody', () => {
  assert.equal(promote(seenFrom('east')), null, 'if both sides promote, there are two leaders');
});
test('two of four is not a majority, because the other side has two as well', () => {
  const four = seenFrom('east').filter((n) => n.name !== 'west-3');
  assert.equal(promote(four), null);
});
test('the new leader gets a new, higher epoch', () => {
  assert.equal(promote(seenFrom('west'))?.epoch, 5);
  const mixed = seenFrom('west').map((n) => (n.name === 'west-3' ? { ...n, epoch: 6 } : n));
  assert.equal(promote(mixed)?.epoch, 7, 'one node has already heard of epoch 6');
});
test('the old leader wakes up and is refused', () => {
  const storage = new Storage();
  assert.equal(storage.write(4, 'balance', 100), true, 'the old leader, before the fault');
  assert.equal(storage.write(5, 'balance', 120), true, 'the new leader');
  assert.equal(storage.write(4, 'balance', 70), false, 'the old leader still believes that it leads');
  assert.equal(storage.data.get('balance'), 120, 'the balance after the refused write');
  assert.equal(storage.write(5, 'balance', 130), true, 'the new leader carries on');
});
```

```ts solution
function promote(nodes: Node[]): { leader: string; epoch: number } | null {
  const reachable = nodes.filter((n) => n.reachable);
  if (reachable.length <= nodes.length / 2) return null;
  const best = reachable.reduce((a, b) => (b.position > a.position ? b : a));
  return { leader: best.name, epoch: Math.max(...reachable.map((n) => n.epoch)) + 1 };
}

class Storage {
  data = new Map<string, number>();
  private highest = 0;

  write(epoch: number, key: string, value: number): boolean {
    if (epoch < this.highest) return false;
    this.highest = epoch;
    this.data.set(key, value);
    return true;
  }
}
```

```ts wrong | Lets half of the nodes decide
function promote(nodes: Node[]): { leader: string; epoch: number } | null {
  const reachable = nodes.filter((n) => n.reachable);
  if (reachable.length < nodes.length / 2) return null;
  const best = reachable.reduce((a, b) => (b.position > a.position ? b : a));
  return { leader: best.name, epoch: Math.max(...reachable.map((n) => n.epoch)) + 1 };
}
class Storage {
  data = new Map<string, number>();
  private highest = 0;
  write(epoch: number, key: string, value: number): boolean {
    if (epoch < this.highest) return false;
    this.highest = epoch;
    this.data.set(key, value);
    return true;
  }
}
```

```ts wrong | Promotes correctly and never stops the old leader
function promote(nodes: Node[]): { leader: string; epoch: number } | null {
  const reachable = nodes.filter((n) => n.reachable);
  if (reachable.length <= nodes.length / 2) return null;
  const best = reachable.reduce((a, b) => (b.position > a.position ? b : a));
  return { leader: best.name, epoch: Math.max(...reachable.map((n) => n.epoch)) + 1 };
}
class Storage {
  data = new Map<string, number>();
  write(epoch: number, key: string, value: number): boolean { this.data.set(key, value); return true; }
}
```

hint: The majority counts against **all** nodes of the cluster, not against the ones that answer.
hint: The storage has to remember the highest epoch it has accepted.
why: West-2 was at position 497 and the old leader at 500. Three acknowledged writes are gone, and no code in this task could save them: with asynchronous replication they existed only in the East. GitHub had to reconcile 954 such writes on one cluster in 2018.

## code | merkle | Find the difference without reading the data
see: repair

Two replicas each hold a Merkle tree over the same key ranges. `tree.hash(level, index)` returns one hash: level 0 is the root, and the children of `(level, index)` are `(level + 1, 2 * index)` and `(level + 1, 2 * index + 1)`. The leaves are at level `tree.depth`. Every call sends a hash over the network and is counted.

Write `differing(a, b)`. It returns the indexes of the leaves that differ, in order. Look only where you have to.

```ts setup
class Tree {
  sent = 0;
  private levels: string[][];
  /** One string of data per key range. The number of ranges is a power of two. */
  constructor(ranges: string[]) {
    const digest = (text: string) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h ^ (h >>> 15)) >>> 0).toString(16); };
    this.levels = [ranges.map(digest)];
    while (this.levels[0].length > 1) {
      const below = this.levels[0];
      this.levels.unshift(Array.from({ length: below.length / 2 }, (_, i) => digest(`${below[2 * i]}|${below[2 * i + 1]}`)));
    }
  }
  get depth() { return this.levels.length - 1; }
  hash(level: number, index: number): string { this.sent += 1; return this.levels[level][index]; }
}
```

```ts starter
function differing(a: Tree, b: Tree): number[] {
  // Right, and expensive: it compares every leaf.
  const out: number[] = [];
  for (let i = 0; i < 2 ** a.depth; i += 1) if (a.hash(a.depth, i) !== b.hash(b.depth, i)) out.push(i);
  return out;
}
```

```ts tests
const pair = (count: number, changed: number[]) => {
  const data = Array.from({ length: count }, (_, i) => `rows of range ${i}`);
  return [new Tree(data), new Tree(data.map((d, i) => (changed.includes(i) ? `${d}, one of them stale` : d)))] as const;
};
test('the figure: only the third of four ranges differs', () => {
  assert.deepEqual(differing(...pair(4, [2])), [2]);
});
test('identical replicas compare one hash and stop', () => {
  const [a, b] = pair(1024, []);
  assert.deepEqual(differing(a, b), []);
  assert.equal(a.sent, 1, 'hashes sent by one replica');
});
test('one range among 1,024 is found with 21 hashes', () => {
  const [a, b] = pair(1024, [700]);
  assert.deepEqual(differing(a, b), [700]);
  assert.ok(a.sent <= 21, `${a.sent} hashes sent; the root and two per level are enough`);
});
test('several differences are all found, in order', () => {
  assert.deepEqual(differing(...pair(1024, [1023, 0, 5, 512])), [0, 5, 512, 1023]);
  const every = Array.from({ length: 16 }, (_, i) => i);
  assert.deepEqual(differing(...pair(16, every)), every);
});
```

```ts solution
function differing(a: Tree, b: Tree): number[] {
  const walk = (level: number, index: number): number[] => {
    if (a.hash(level, index) === b.hash(level, index)) return [];
    if (level === a.depth) return [index];
    return [...walk(level + 1, 2 * index), ...walk(level + 1, 2 * index + 1)];
  };
  return walk(0, 0);
}
```

```ts wrong | Follows one differing child and never looks at the other
function differing(a: Tree, b: Tree): number[] {
  if (a.hash(0, 0) === b.hash(0, 0)) return [];
  let index = 0;
  for (let level = 1; level <= a.depth; level += 1) {
    index = a.hash(level, 2 * index) !== b.hash(level, 2 * index) ? 2 * index : 2 * index + 1;
  }
  return [index];
}
```

hint: Compare the two nodes. If they are equal, everything below is equal too, so return an empty list.
hint: At a leaf that differs, return its index. Anywhere else, visit both children and join the results.
why: The work follows the number of differences and not the amount of data, so a replica can check itself against its neighbors every night. Read repair covers what is read, hints cover short outages, and this covers the rest.
