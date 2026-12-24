---
title: Decide what a stale read may break
minutes: 45
goal: Choose a level per operation, give users their own writes back without loading the leader, let replicas agree without talking first, and write a checker that finds a history no single copy could produce.
---
The photo app has one leader and several replicas that lag behind it. Most reads can live with that. Your work is to find the ones that cannot, and to pay only for those.

## sort | levels | What does each operation need?
see: choosing

Ask the chapter's question for each one: what breaks if this read is stale, or if two of these happen at once? Choose the cheapest level that keeps it correct.

item: Redeeming a coupon code that works once || Linearizable || Two requests that both read "not used yet" would both redeem it.
item: Taking the lock that lets one worker resize an image || Linearizable || If two workers can both read "free", it is not a lock.
item: Booking one of the 40 places at a photo workshop || Linearizable || It depends on an absence: a place that nobody else took. The limit of 40 must not be crossed.
item: Seeing the new name you just gave your album || Read your writes || Only you notice the old name, and only for a moment.
item: Opening your profile right after changing the photo || Read your writes || Friends may see the old photo for a second. You should not.
item: The number of views under a public photo || Eventual || Nobody is harmed if it reads 10,311 for a moment instead of 10,312.
item: Suggested people to follow || Eventual || The list was computed earlier anyway, so another second changes nothing.

why: Three of the seven need coordination, and they are the rarest operations in the app. Views and suggestions are nearly all of the traffic. That is why a level is chosen for each operation and not for the whole system.

## code | session | Give users their own writes back
see: session

Each write returns its position in the leader's log. A replica has applied the log up to its own `position`. Finish the class `Session`, which serves one user:

- `write(key, value)` goes to the leader and remembers the returned position.
- `read(key)` uses the first replica in `replicas` that is recent enough for this user, and the leader only if none is.

Recent enough means two promises. The user sees everything they wrote (read your writes). Once they have seen a state, they never see an older one (monotonic reads). Other users' newer writes may be missing.

```ts setup
class Copy {
  position = 0;
  reads = 0;
  protected data = new Map<string, string>();
  apply(position: number, key: string, value: string) { this.position = position; this.data.set(key, value); }
  get(key: string): string | undefined { this.reads += 1; return this.data.get(key); }
}
class Leader extends Copy {
  log: [string, string][] = [];
  write(key: string, value: string): number { this.log.push([key, value]); this.apply(this.log.length, key, value); return this.position; }
}
/** Lets a replica catch up with the leader's log as far as `position`. */
function catchUp(leader: Leader, replica: Copy, position = leader.position) {
  while (replica.position < position) replica.apply(replica.position + 1, ...leader.log[replica.position]);
}
```

```ts starter
class Session {
  constructor(private leader: Leader, private replicas: Copy[]) {}

  write(key: string, value: string) {
    this.leader.write(key, value);
  }

  read(key: string): string | undefined {
    return this.replicas[0].get(key);
  }
}
```

```ts tests
const world = () => {
  const leader = new Leader();
  const replicas = [new Copy(), new Copy()];
  leader.write('photo:7', 'Beach');
  replicas.forEach((r) => catchUp(leader, r));
  return { leader, replicas, slow: replicas[0], quick: replicas[1] };
};
test('you see your own comment although every replica is behind', () => {
  const { leader, replicas } = world();
  const ana = new Session(leader, replicas);
  ana.write('comment:1', 'Lovely light');
  assert.equal(ana.read('comment:1'), 'Lovely light');
});
test('a replica that has caught up serves you, and the leader is left alone', () => {
  const { leader, replicas, quick } = world();
  const ana = new Session(leader, replicas);
  ana.write('comment:1', 'Lovely light');
  catchUp(leader, quick);
  assert.equal(ana.read('comment:1'), 'Lovely light');
  assert.equal(leader.reads, 0, 'reads on the leader');
});
test('having seen the new caption, you never see the old one again', () => {
  const { leader, replicas, quick } = world();
  const ana = new Session(leader, replicas);
  const ben = new Session(leader, replicas);
  ana.write('photo:7', 'Dusk');
  catchUp(leader, quick);
  const other = new Session(leader, [quick]);
  assert.equal(other.read('photo:7'), 'Dusk');
  assert.equal(ben.read('photo:7'), 'Beach', 'Ben has seen nothing yet, so the slow replica is good enough for him');
  // Ben's list changes: the quick replica answers first, then the slow one is back in front.
  const list = [quick];
  const cat = new Session(leader, list);
  assert.equal(cat.read('photo:7'), 'Dusk');
  list.unshift(replicas[0]);
  assert.equal(cat.read('photo:7'), 'Dusk', 'this user went back in time: from "Dusk" to the older "Beach"');
});
test('users who wrote nothing do not load the leader', () => {
  const { leader, replicas } = world();
  leader.write('photo:7', 'Dusk');
  for (let i = 0; i < 100; i += 1) new Session(leader, replicas).read('photo:7');
  assert.equal(leader.reads, 0, 'reads on the leader');
});
```

```ts solution
class Session {
  private seen = 0;
  constructor(private leader: Leader, private replicas: Copy[]) {}

  write(key: string, value: string) {
    this.seen = Math.max(this.seen, this.leader.write(key, value));
  }

  read(key: string): string | undefined {
    const copy = this.replicas.find((r) => r.position >= this.seen) ?? this.leader;
    this.seen = Math.max(this.seen, copy.position);
    return copy.get(key);
  }
}
```

```ts wrong | Remembers writes only, so a second read can go back in time
class Session {
  private wrote = 0;
  constructor(private leader: Leader, private replicas: Copy[]) {}
  write(key: string, value: string) { this.wrote = this.leader.write(key, value); }
  read(key: string): string | undefined {
    return (this.replicas.find((r) => r.position >= this.wrote) ?? this.leader).get(key);
  }
}
```

```ts wrong | Sends every read to the leader
class Session {
  constructor(private leader: Leader, private replicas: Copy[]) {}
  write(key: string, value: string) { this.leader.write(key, value); }
  read(key: string): string | undefined { return this.leader.get(key); }
}
```

```ts wrong | Demands that a replica has everything the leader has
class Session {
  constructor(private leader: Leader, private replicas: Copy[]) {}
  write(key: string, value: string) { this.leader.write(key, value); }
  read(key: string): string | undefined {
    return (this.replicas.find((r) => r.position >= this.leader.position) ?? this.leader).get(key);
  }
}
```

hint: Keep one number for the user: the newest log position they have written or seen.
hint: `replicas.find((r) => r.position >= seen) ?? leader` picks the copy.
hint: A read moves the number too. After reading from a replica at position 9, positions below 9 are the past.
why: One number per user buys both promises, and the leader serves only the reads nobody else can. This is the token that Azure Cosmos DB's session level hands to the client.

## code | likes | Let replicas agree without asking
see: eventual

A like only adds information, so replicas can accept likes on both sides of a partition and still agree later. A single shared number cannot do it: two replicas that both went from 100 to 101 look as if one like happened.

Keep one count per replica instead. Write:

- `like(state, replica)` returns a new state in which that replica has counted one more like.
- `merge(a, b)` returns the state that knows everything `a` and `b` know.
- `total(state)` returns the number of likes.

States travel over a bad network. They arrive late, twice, and in any order, so merging the same state again must change nothing.

```ts setup
type Likes = Record<string, number>;
```

```ts starter
function like(state: Likes, replica: string): Likes {
  return { shared: (state.shared ?? 0) + 1 };
}

function merge(a: Likes, b: Likes): Likes {
  return { shared: Math.max(a.shared ?? 0, b.shared ?? 0) };
}

function total(state: Likes): number {
  return state.shared ?? 0;
}
```

```ts tests
const add = (state: Likes, replica: string, times: number) => {
  let s = state;
  for (let i = 0; i < times; i += 1) s = like(s, replica);
  return s;
};
test('likes on both sides of a partition all count', () => {
  const before = add({}, 'dhaka', 100);
  const dhaka = add(before, 'dhaka', 3);
  const london = add(before, 'london', 2);
  assert.equal(total(merge(dhaka, london)), 105, '100 before the partition, then 3 on one side and 2 on the other');
});
test('a state that arrives twice changes nothing', () => {
  const dhaka = add({}, 'dhaka', 5);
  const london = add({}, 'london', 4);
  const once = merge(dhaka, london);
  assert.equal(total(merge(once, london)), 9);
  assert.equal(total(merge(once, once)), 9);
});
test('three replicas end with the same number in every order of arrival', () => {
  const states = [add({}, 'dhaka', 5), add({}, 'london', 4), add({}, 'oregon', 6)];
  const orders = [[0, 1, 2], [2, 1, 0], [1, 0, 2, 0], [2, 2, 0, 1]];
  assert.deepEqual(orders.map((o) => total(o.reduce((s, i) => merge(s, states[i]), {} as Likes))), [15, 15, 15, 15]);
});
test('an older state from the same replica does not add to a newer one', () => {
  const old = add({}, 'dhaka', 5);
  const now = add(old, 'dhaka', 2);
  assert.equal(total(merge(now, old)), 7);
  assert.equal(total(old), 5, 'like() must return a new state and leave the old one alone');
});
```

```ts solution
function like(state: Likes, replica: string): Likes {
  return { ...state, [replica]: (state[replica] ?? 0) + 1 };
}

function merge(a: Likes, b: Likes): Likes {
  const out = { ...a };
  for (const [replica, n] of Object.entries(b)) out[replica] = Math.max(out[replica] ?? 0, n);
  return out;
}

function total(state: Likes): number {
  return Object.values(state).reduce((sum, n) => sum + n, 0);
}
```

```ts wrong | Adds the two states together, so a repeated message counts twice
function like(state: Likes, replica: string): Likes { return { ...state, [replica]: (state[replica] ?? 0) + 1 }; }
function merge(a: Likes, b: Likes): Likes {
  const out = { ...a };
  for (const [replica, n] of Object.entries(b)) out[replica] = (out[replica] ?? 0) + n;
  return out;
}
function total(state: Likes): number { return Object.values(state).reduce((sum, n) => sum + n, 0); }
```

```ts wrong | Lets the second state overwrite the first
function like(state: Likes, replica: string): Likes { return { ...state, [replica]: (state[replica] ?? 0) + 1 }; }
function merge(a: Likes, b: Likes): Likes { return { ...a, ...b }; }
function total(state: Likes): number { return Object.values(state).reduce((sum, n) => sum + n, 0); }
```

hint: Only one replica ever increases its own entry, so for each entry the larger number is the newer one.
hint: `merge` takes the maximum per replica. `total` takes the sum over replicas.
why: Taking a maximum gives the same answer in any order and any number of times, so no replica has to ask permission. Try to write "sell the last print" this way and it cannot be done: it depends on knowing that nobody else sold it.

## code | checker | Catch a history that one copy could not produce
see: linearizability

Test tools such as Jepsen record what clients saw and ask whether a single copy of the data could explain it. Write that question as code for one variable `x`, which starts at 0.

`isLinearizable(history)` returns `true` if the operations can be put in one order such that:

- an operation that ended before another one started comes first (`a.end < b.start`), and
- every read returns the value of the last write before it, or 0 if there is none.

Histories have at most 7 operations, so trying every allowed order is fine.

```ts setup
interface Op { client: string; kind: 'write' | 'read'; value: number; start: number; end: number }
const write = (client: string, value: number, start: number, end: number): Op => ({ client, kind: 'write', value, start, end });
const read = (client: string, value: number, start: number, end: number): Op => ({ client, kind: 'read', value, start, end });
```

```ts starter
function isLinearizable(history: Op[]): boolean {
  // Checks only that every value read was written by somebody.
  return history.every((op) => op.kind === 'write' || op.value === 0 || history.some((w) => w.kind === 'write' && w.value === op.value));
}
```

```ts tests
test('the history in the chapter is not possible: B saw 1, then C saw 0', () => {
  assert.equal(isLinearizable([write('A', 1, 0, 100), read('B', 1, 10, 40), read('C', 0, 50, 80)]), false);
});
test('it is possible if C had already started when B read', () => {
  assert.equal(isLinearizable([write('A', 1, 0, 100), read('B', 1, 10, 40), read('C', 0, 30, 80)]), true);
});
test('a read during a write may return the old or the new value', () => {
  assert.equal(isLinearizable([write('A', 1, 0, 100), read('B', 0, 10, 40)]), true, 'old value');
  assert.equal(isLinearizable([write('A', 1, 0, 100), read('B', 1, 10, 40)]), true, 'new value');
});
test('a read that starts after a finished write must not be stale', () => {
  assert.equal(isLinearizable([write('A', 1, 0, 20), read('B', 0, 30, 40)]), false);
});
test('two writes at once may land in either order, but only in one', () => {
  const both = [write('A', 1, 0, 100), write('B', 2, 5, 100)];
  assert.equal(isLinearizable([...both, read('C', 1, 110, 120)]), true, 'B then A');
  assert.equal(isLinearizable([...both, read('C', 2, 110, 120)]), true, 'A then B');
  assert.equal(isLinearizable([...both, read('C', 1, 110, 120), read('D', 2, 130, 140)]), false, 'the value changed after both writes had ended');
});
test('the operations may be listed in any order', () => {
  assert.equal(isLinearizable([read('C', 2, 60, 70), read('B', 1, 30, 40), write('A', 2, 50, 55), write('A', 1, 10, 20)]), true);
});
test('operations that only touch count as overlapping', () => {
  assert.equal(isLinearizable([write('a', 1, 0, 5), read('b', 0, 5, 8)]), true, 'the write had not ended before the read started');
});
```

```ts solution
function isLinearizable(history: Op[]): boolean {
  const explain = (left: Op[], x: number): boolean => {
    if (left.length === 0) return true;
    return left.some((op) => {
      const mustWait = left.some((other) => other.end < op.start);
      if (mustWait || (op.kind === 'read' && op.value !== x)) return false;
      return explain(left.filter((o) => o !== op), op.kind === 'write' ? op.value : x);
    });
  };
  return explain(history, 0);
}
```

```ts wrong | Assumes every operation takes effect when it starts
function isLinearizable(history: Op[]): boolean {
  let x = 0;
  for (const op of [...history].sort((a, b) => a.start - b.start)) {
    if (op.kind === 'write') x = op.value;
    else if (op.value !== x) return false;
  }
  return true;
}
```

```ts wrong | Allows any order, even one that contradicts real time
function isLinearizable(history: Op[]): boolean {
  const explain = (left: Op[], x: number): boolean => left.length === 0 || left.some((op) =>
    (op.kind === 'write' || op.value === x) && explain(left.filter((o) => o !== op), op.kind === 'write' ? op.value : x));
  return explain(history, 0);
}
```

```ts wrong | Checks reads against finished writes only, and forgets what other readers saw
function isLinearizable(history: Op[]): boolean {
  return history.every((op) => {
    if (op.kind === 'write') return true;
    const done = history.filter((w) => w.kind === 'write' && w.end < op.start);
    const during = history.filter((w) => w.kind === 'write' && w.end >= op.start && w.start <= op.end);
    const possible = [...during, ...done.filter((w) => !done.some((later) => w.end < later.start))].map((w) => w.value);
    return possible.includes(op.value) || (op.value === 0 && done.length === 0);
  });
}
```
```ts wrong | treats an end equal to a start as earlier
function isLinearizable(history: Op[]): boolean {
  const go = (left: Op[], x: number): boolean => left.length === 0 || left.some((op) =>
    !left.some((o) => o !== op && o.end <= op.start) && (op.kind === 'write' ? go(left.filter((o) => o !== op), op.value) : op.value === x && go(left.filter((o) => o !== op), x)));
  return go(history, 0);
}
```
hint: Build the order from the front. Which operations may come first? Those for which no other remaining operation ended before they started.
hint: Write a recursive function with two inputs: the operations still to place and the current value of `x`. Try each operation that may come next.
hint: A read may be placed only if its value equals `x`. A write may always be placed and changes `x`. If nothing can be placed, this path fails.
why: Remove the real-time rule and the chapter's history passes, because C's read can be moved to the front. That weaker promise is close to what serializability gives you: some order explains the results, and it need not be the order in which things happened.
