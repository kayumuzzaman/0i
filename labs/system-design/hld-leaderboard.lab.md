---
title: Make a board survive ties, retries and shards
minutes: 35
goal: Pack a fair score for a race board, write totals so that retries and crashes cannot corrupt it, and merge ranks from several shards.
---
The game adds a time-trial board: **lower times are better**, and among equal times whoever set theirs first ranks higher. After that you will fix its score service and split the board over shards.

## code | pack-time | One number for a time and a tie-break
see: ties

A sorted set orders by one number. Write `packed(millis, secondsIntoMonth)` so that **ascending** order (ZRANGE without REV) is the race order: the faster time first, and for equal times the one set earlier. Both inputs are whole numbers, `millis` below 2^31 and `secondsIntoMonth` below 2^22. The result must stay exact in a double.

```ts setup
const SLOT = 2 ** 22;
```

```ts starter
function packed(millis: number, secondsIntoMonth: number): number {
  return millis;
}
```

```ts tests
test('a faster time always comes first, however late it was set', () => {
  assert.ok(packed(61_000, SLOT - 1) < packed(61_001, 0));
});
test('equal times: the one set earlier comes first', () => {
  assert.ok(packed(61_000, 100) < packed(61_000, 101));
});
test('different inputs never share a number, even at the limits', () => {
  const m = 2 ** 31 - 1;
  assert.ok(Number.isSafeInteger(packed(m, SLOT - 1)), 'past 2^53 a double cannot tell neighbors apart');
  assert.ok(packed(m, SLOT - 2) < packed(m, SLOT - 1));
});
test('times far apart stay in order too', () => {
  const times = [1, 900, 61_000, 62_024, 125_000, 3_600_000, 2 ** 31 - 1];
  for (let i = 1; i < times.length; i += 1) {
    assert.ok(packed(times[i - 1], 7) < packed(times[i], 7), `${times[i - 1]} ms must come before ${times[i]} ms: << works on 32 bits and throws the rest away`);
  }
});
```

```ts solution
function packed(millis: number, secondsIntoMonth: number): number {
  return millis * SLOT + secondsIntoMonth;
}
```

```ts wrong | Copies the points board, where the time is subtracted
function packed(millis: number, secondsIntoMonth: number): number {
  return millis * SLOT + (SLOT - 1 - secondsIntoMonth);
}
```

```ts wrong | Shifts with <<, which keeps only 32 bits, so times 1,024 ms apart collide
function packed(millis: number, secondsIntoMonth: number): number {
  return (millis << 22) + secondsIntoMonth;
}
```

hint: On the points board higher was better, so earlier had to make the number bigger. Which way does it need to go now?
why: The direction of the board decides the direction of the tie-break. Copy the packing without turning it round and the last player to reach a time wins the tie.

## code | retries | Write totals that survive a resend and a crash
see: ties

Back to points. A game server resends a result after a timeout, and the service can crash between the database commit and the write to the sorted set. Fix `report`, so that once a result has been delivered successfully (possibly after failures) the board holds each player's total from the database.

```ts setup
type Result = { matchId: string; player: string; points: number };
function makeStores() {
  const matches = new Set<string>();
  const totals = new Map<string, number>();
  const board = new Map<string, number>();
  let crashes = 0;
  const db = {
    // One transaction. Returns false, and changes nothing, if this result is already recorded.
    record(r: Result): boolean {
      const id = r.matchId + '/' + r.player;
      if (matches.has(id)) return false;
      matches.add(id);
      totals.set(r.player, (totals.get(r.player) ?? 0) + r.points);
      return true;
    },
    total: (player: string) => totals.get(player) ?? 0,
  };
  const check = () => { if (crashes > 0) { crashes -= 1; throw new Error('crashed before the set was written'); } };
  const set = {
    zincrby(player: string, by: number) { check(); board.set(player, (board.get(player) ?? 0) + by); },
    zaddGt(player: string, score: number) { check(); if (score > (board.get(player) ?? -1)) board.set(player, score); },
    score: (player: string) => board.get(player) ?? 0,
  };
  return { db, set, crashNext: () => { crashes = 1; } };
}
type Stores = ReturnType<typeof makeStores>;
```

```ts starter
function report({ db, set }: Stores, r: Result): void {
  db.record(r);
  set.zincrby(r.player, r.points);
}
```

```ts tests
const ana = (matchId: string, points: number) => ({ matchId, player: 'ana', points });
test('two matches add up', () => {
  const s = makeStores();
  report(s, ana('m-1', 30));
  report(s, ana('m-2', 10));
  assert.equal(s.set.score('ana'), 40);
});
test('a resent result counts once', () => {
  const s = makeStores();
  report(s, ana('m-1', 30));
  report(s, ana('m-1', 30));
  assert.equal(s.set.score('ana'), 30);
});
test('a crash after the commit is repaired by the retry', () => {
  const s = makeStores();
  s.crashNext();
  assert.throws(() => report(s, ana('m-1', 30)));
  report(s, ana('m-1', 30));
  assert.equal(s.set.score('ana'), 30, 'the database had the match already, but the set never got it');
});
```

```ts solution
function report({ db, set }: Stores, r: Result): void {
  db.record(r);
  set.zaddGt(r.player, db.total(r.player));
}
```

```ts wrong | Skips the set when the database says it has seen the result
function report({ db, set }: Stores, r: Result): void {
  if (!db.record(r)) return;
  set.zaddGt(r.player, db.total(r.player));
}
```

```ts wrong | Still increments, but only for new results
function report({ db, set }: Stores, r: Result): void {
  if (db.record(r)) set.zincrby(r.player, r.points);
}
```

hint: Do not ask the set to add. Tell it what the total **is**.
hint: A duplicate is exactly the case where the set may be behind. Write it anyway.
why: Writing a total is safe to repeat, so the code needs no memory of how far it got last time. An increment is safe only if it happens exactly once, which a crash between two stores cannot promise.

## code | shards | Rank a player across hash shards
see: sharding

The board is now split by a hash of the player: each shard holds some of the players. Write `rankOf(shards, player)`, counted from 1 with shared ranks for equal points (1, 2, 2, 4), and `top(shards, n)`, the best `n` of the whole board. An unknown player has rank `undefined`. Shards hold millions of players: `rankOf` reads no entries, and `top` reads at most `n` from each shard.

```ts setup
type Entry = [player: string, points: number];
let entriesRead = 0;
function shard(entries: Entry[]) {
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  return {
    score(player: string): number | undefined { return sorted.find((e) => e[0] === player)?.[1]; },
    countAbove(points: number): number { return sorted.filter((e) => e[1] > points).length; },
    top(n: number): Entry[] { const out = sorted.slice(0, n); entriesRead += out.length; return out; },
  };
}
type Shard = ReturnType<typeof shard>;
const board = () => [
  shard([['zoe', 90], ['ben', 40], ['chi', 30]]),
  shard([['ana', 70], ['dev', 60], ['eve', 10]]),
  shard([['fay', 80], ['gus', 70], ['hal', 20]]),
];
// Your code finds the player's shard by asking each shard for the score.
```

```ts starter
function rankOf(shards: Shard[], player: string): number | undefined {
  const home = shards.find((s) => s.score(player) !== undefined);
  return home && home.countAbove(home.score(player) as number) + 1;
}

function top(shards: Shard[], n: number): Entry[] {
  return shards.flatMap((s) => s.top(n)).slice(0, n);
}
```

```ts tests
test('a rank counts the players ahead on every shard', () => {
  assert.equal(rankOf(board(), 'zoe'), 1);
  assert.equal(rankOf(board(), 'dev'), 5);
  assert.equal(rankOf(board(), 'eve'), 9);
});
test('equal points share a rank', () => {
  assert.equal(rankOf(board(), 'ana'), 3);
  assert.equal(rankOf(board(), 'gus'), 3);
});
test('an unknown player has no rank', () => {
  assert.equal(rankOf(board(), 'nobody'), undefined);
  const newMonth = [shard([['ana', 5], ['ben', 0]]), shard([['chi', 0]])];
  assert.equal(rankOf(newMonth, 'chi'), 2, 'everyone starts the month at 0 points, which is a score and has a rank');
});
test('the top merges by points, not by shard order', () => {
  assert.deepEqual(top(board(), 3).map((e) => e[1]), [90, 80, 70]);
  const uneven = [shard([['ana', 9], ['ben', 8], ['chi', 7]]), shard([['dev', 2]]), shard([['eve', 1]])];
  assert.deepEqual(top(uneven, 3).map((e) => e[1]), [9, 8, 7], 'the best three can all live on one shard');
});
test('a short shard does not matter', () => {
  assert.equal(top([shard([['a', 1]]), shard([['b', 5], ['c', 4]])], 5).length, 3);
});
test('no question copies the board', () => {
  entriesRead = 0;
  rankOf(board(), 'dev');
  assert.equal(entriesRead, 0, 'countAbove answers this without sending a single player');
  top(board(), 2);
  assert.ok(entriesRead <= 6, `read ${entriesRead} entries for the top 2 of three shards`);
});
```

```ts solution
function rankOf(shards: Shard[], player: string): number | undefined {
  let points: number | undefined;
  for (const s of shards) points ??= s.score(player);
  if (points === undefined) return undefined;
  const p = points;
  return 1 + shards.reduce((sum, s) => sum + s.countAbove(p), 0);
}

function top(shards: Shard[], n: number): Entry[] {
  return shards.flatMap((s) => s.top(n)).sort((a, b) => b[1] - a[1]).slice(0, n);
}
```

```ts wrong | Takes each shard's top n and keeps the first n without sorting
function rankOf(shards: Shard[], player: string): number | undefined {
  let points: number | undefined;
  for (const s of shards) points ??= s.score(player);
  if (points === undefined) return undefined;
  const p = points;
  return 1 + shards.reduce((sum, s) => sum + s.countAbove(p), 0);
}
function top(shards: Shard[], n: number): Entry[] {
  return shards.flatMap((s) => s.top(n)).slice(0, n);
}
```

```ts wrong | Asks each shard only for its share of the top n
function rankOf(shards: Shard[], player: string): number | undefined {
  let points: number | undefined;
  for (const s of shards) points ??= s.score(player);
  if (points === undefined) return undefined;
  const p = points;
  return 1 + shards.reduce((sum, s) => sum + s.countAbove(p), 0);
}
function top(shards: Shard[], n: number): Entry[] {
  return shards.flatMap((s) => s.top(Math.ceil(n / shards.length))).sort((a, b) => b[1] - a[1]).slice(0, n);
}
```

hint: A player's rank is 1 plus the number of players with more points, wherever they live.
hint: Ask each shard for its own top `n`, then sort the lot.
why: Every rank now calls every shard, so it is as slow as the slowest one. That is the price of spreading writes evenly.

## number | tail | What exact ranks cost past one machine
see: sharding

At ten times the chapter's size the board has 500 million players at 109 bytes each, and you shard it by hash onto nodes that hold 8 GB of board apiece (1 GB = 10^9 bytes). The player's shard is known from the hash.

field: Shards needed || 7 || 0 || shards
field: Calls for one player's rank: the score, then the counts || 8 || 0 || calls

hint: 500 million × 109 bytes, divided by 8 GB, rounded up.
why: Memory decides the shard count, and every shard added is one more call on every rank. An exact set for the top players and a histogram below avoids both.
