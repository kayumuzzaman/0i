---
title: Keep the feed fast when a celebrity posts
minutes: 45
goal: Set the fan-out threshold from spare capacity, schedule workers so one big post delays nobody, assemble a page from lists that are partly out of date, and page a ranked feed without repeats.
---
Ana has 2,400 followers. Somebody else on the network has 2,000,000, and is about to post. You run the fan-out workers and the feed service behind them.

## number | threshold | Set the celebrity threshold
see: celebrity

A new fleet of **40** fan-out workers each writes **5,000** feed entries a second. Ordinary posts already use **120,000** entries a second. A post must reach its followers within **5 seconds**.

field: Largest audience that can be delivered in time, using all the spare capacity || 400000 || 1% || followers
field: Seconds one worker needs for a single job of 2,000,000 followers || 400 || 1% || s

hint: Spare capacity is what the fleet can write, less what ordinary posts already use.
why: Above that audience no scheduling saves the deadline, so the account is merged in at read time. The second number is why a post is never one job: one worker would be busy for almost seven minutes.

## code | scheduler | Let small posts go first
see: celebrity

Each second, the workers have room for `capacity` batches. `jobs` holds the posts still being fanned out, oldest first, each with the number of batches `left` and its original `size` in batches. Write `schedule(jobs, capacity)`, which returns how many batches each job gets this second, as a map from id to count:

- A job with a `size` of more than 100 batches is **big**.
- Small jobs are served first, oldest first. Big jobs get only what is left over, oldest first.
- Do not give a job more than it has `left`, and leave no capacity idle while any job has work.

```ts setup
type Job = { id: string; size: number; left: number };
```

```ts starter
function schedule(jobs: Job[], capacity: number): Map<string, number> {
  // One queue, first come first served.
  const out = new Map<string, number>();
  for (const job of jobs) {
    const n = Math.min(job.left, capacity);
    if (n > 0) out.set(job.id, n);
    capacity -= n;
  }
  return out;
}
```

```ts tests
function run(capacity: number) {
  // A celebrity posts at second 0, then 30 small posts of 1 batch arrive every second.
  const jobs: Job[] = [{ id: 'star', size: 2000, left: 2000 }];
  let worstSmallWait = 0;
  let starDone = -1;
  const born = new Map<string, number>();
  for (let t = 0; t < 100; t += 1) {
    for (let i = 0; i < 30; i += 1) { jobs.push({ id: `p${t}-${i}`, size: 1, left: 1 }); born.set(`p${t}-${i}`, t); }
    const given = schedule(jobs.map((j) => ({ ...j })), capacity);
    let used = 0;
    for (const job of jobs) {
      const n = given.get(job.id) ?? 0;
      assert.ok(n <= job.left, `${job.id} was given more than it has left`);
      job.left -= n;
      used += n;
      if (job.left === 0) {
        if (job.id === 'star') { if (starDone < 0) starDone = t; }
        else worstSmallWait = Math.max(worstSmallWait, t - born.get(job.id)!);
      }
    }
    assert.ok(used <= capacity, 'more batches than the workers have');
    for (let i = jobs.length - 1; i >= 0; i -= 1) if (jobs[i].left === 0) jobs.splice(i, 1);
  }
  return { worstSmallWait, starDone };
}
// What each job got, by id. A job that got nothing may be left out or be there with a 0.
const got = (given: Map<string, number>) => Object.fromEntries([...given].filter(([, n]) => n !== 0).sort(([a], [b]) => (a < b ? -1 : 1)));
test('no small post waits for the big one', () => {
  assert.equal(run(80).worstSmallWait, 0, 'small posts queued behind the celebrity');
});
test('the big post uses all the spare capacity', () => {
  assert.equal(run(80).starDone, 39, '2,000 batches at 50 spare a second is 40 seconds');
});
test('a job that has shrunk below 100 batches is still big', () => {
  const given = schedule([{ id: 'star', size: 2000, left: 50 }, { id: 'ana', size: 3, left: 3 }], 3);
  assert.deepEqual(got(given), { ana: 3 });
});
test('a small job is counted once, even if it is older than the big one', () => {
  const given = schedule([{ id: 'ana', size: 3, left: 3 }, { id: 'star', size: 2000, left: 2000 }], 10);
  assert.deepEqual(got(given), { ana: 3, star: 7 });
});
test('among small jobs the oldest goes first, whatever its size', () => {
  const given = schedule([{ id: 'old', size: 90, left: 90 }, { id: 'new', size: 1, left: 1 }], 90);
  assert.deepEqual(got(given), { old: 90 });
});
test('a job of exactly 100 batches is still small', () => {
  const given = schedule([{ id: 'star', size: 101, left: 101 }, { id: 'hundred', size: 100, left: 100 }], 100);
  assert.deepEqual(got(given), { hundred: 100 }, 'big means more than 100');
});
```

```ts solution
function schedule(jobs: Job[], capacity: number): Map<string, number> {
  const out = new Map<string, number>();
  const ordered = [...jobs.filter((j) => j.size <= 100), ...jobs.filter((j) => j.size > 100)];
  for (const job of ordered) {
    const n = Math.min(job.left, capacity);
    if (n > 0) out.set(job.id, n);
    capacity -= n;
  }
  return out;
}
```

```ts wrong | Judges a job by what is left, so a half-done celebrity post jumps the queue
function schedule(jobs: Job[], capacity: number): Map<string, number> {
  const out = new Map<string, number>();
  const ordered = [...jobs.filter((j) => j.left <= 100), ...jobs.filter((j) => j.left > 100)];
  for (const job of ordered) {
    const n = Math.min(job.left, capacity);
    if (n > 0) out.set(job.id, n);
    capacity -= n;
  }
  return out;
}
```

```ts wrong | Sorts by size, so a steady stream of tiny posts keeps an older one waiting
function schedule(jobs: Job[], capacity: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const job of [...jobs].sort((a, b) => a.size - b.size)) {
    const n = Math.min(job.left, capacity);
    if (n > 0) out.set(job.id, n);
    capacity -= n;
  }
  return out;
}
```

hint: Two queues can be one list: every small job, then every big job.
why: Serving small posts first cost the celebrity's followers some seconds and saved everyone else 25. Nothing was added to the fleet: only the order changed.

## code | page | Assemble a page from imperfect lists
see: fanout

The feed service reads Ben's stored list and the timelines of the big accounts he follows. Ids are numbers, larger is newer, and every list is newest first. Write `page(lists, posts, following, limit, before)`. It returns up to `limit` ids, newest first, that:

- are older than `before`;
- appear **once**, even if two lists hold them (an account that crossed the threshold leaves copies behind);
- belong to a post that still exists, by an author Ben still follows.

`posts` maps each existing post id to its author. The page must be full if enough posts qualify.

There is no starter code: write it from the rules above. The checks call `page`, and look only at the results, so any structure that keeps the rules passes.

```ts starter
// There is no starter code. Write page(lists: number[][], posts: Map<number, string>, following: Set<string>, limit: number, before: number): number[].
```

```ts tests
const posts = new Map([[90, 'ana'], [80, 'star'], [70, 'bo'], [60, 'ana'], [50, 'ex'], [40, 'star'], [30, 'ana']]);
const following = new Set(['ana', 'bo', 'star']);
const feed = [90, 75, 70, 60, 50, 40, 30]; // 75 was deleted
const star = [80, 40];

test('merges the lists, newest first', () => {
  assert.deepEqual(page([feed, star], posts, following, 3, Infinity), [90, 80, 70]);
});
test('the next page starts below the cursor', () => {
  assert.deepEqual(page([feed, star], posts, following, 3, 70), [60, 40, 30]);
});
test('a post in two lists is shown once', () => {
  const all = page([feed, star], posts, following, 20, Infinity);
  assert.deepEqual(all, [90, 80, 70, 60, 40, 30]);
});
test('deleted posts and unfollowed authors do not leave the page short', () => {
  assert.deepEqual(page([[75, 50, 30]], posts, following, 1, Infinity), [30]);
});
test('ids are compared as numbers', () => {
  const many = new Map([[1000, 'ana'], [999, 'bo'], [20, 'ana'], [3, 'bo']]);
  assert.deepEqual(page([[999, 3], [1000, 20]], many, following, 4, Infinity), [1000, 999, 20, 3], 'sort() without a comparison function puts 1000 before 20, as text');
});
```

```ts solution
function page(lists: number[][], posts: Map<number, string>, following: Set<string>, limit: number, before: number): number[] {
  return [...new Set(lists.flat())]
    .filter((id) => id < before && following.has(posts.get(id) ?? ''))
    .sort((a, b) => b - a)
    .slice(0, limit);
}
```

```ts wrong | Cuts to the page size first and filters afterwards
function page(lists: number[][], posts: Map<number, string>, following: Set<string>, limit: number, before: number): number[] {
  return [...new Set(lists.flat())]
    .filter((id) => id < before)
    .sort((a, b) => b - a)
    .slice(0, limit)
    .filter((id) => following.has(posts.get(id) ?? ''));
}
```

```ts wrong | Sorts the ids as text
function page(lists: number[][], posts: Map<number, string>, following: Set<string>, limit: number, before: number): number[] {
  return [...new Set(lists.flat())]
    .filter((id) => id < before && following.has(posts.get(id) ?? ''))
    .sort()
    .reverse()
    .slice(0, limit);
}
```

```ts wrong | Joins the lists without merging, removing repeats or filtering
function page(lists: number[][], posts: Map<number, string>, following: Set<string>, limit: number, before: number): number[] {
  return lists.flat().slice(0, limit);
}
```

hint: A `Set` removes the duplicates. Sort with a comparison function.
hint: Filter first, slice last.
why: Stored lists are allowed to be stale. Filtering while the page is filled means a delete or an unfollow changes one record, not millions of lists.

## code | ranked-pages | Page a ranked feed
see: ranking

Scores change between requests. Write the class `Session`: the constructor takes the candidates with their scores **at that moment** and keeps the ranked order, highest score first. `next(limit, exists)` returns the next `limit` ids of that order, skipping posts that `exists` says are gone, and moves on. No id is ever returned twice.

```ts setup
type Candidate = { id: string; score: () => number };
```

```ts starter
class Session {
  private offset = 0;

  constructor(private candidates: Candidate[]) {}

  next(limit: number, exists: (id: string) => boolean): string[] {
    const ranked = [...this.candidates].sort((a, b) => b.score() - a.score());
    const out = ranked.slice(this.offset, this.offset + limit).map((c) => c.id).filter(exists);
    this.offset += limit;
    return out;
  }
}
```

```ts tests
function setup() {
  const scores: Record<string, number> = { a: 9, b: 8, c: 7, d: 6, e: 5 };
  const list = Object.keys(scores).map((id) => ({ id, score: () => scores[id] }));
  return { scores, session: new Session(list) };
}
const all = () => true;

test('pages come in ranked order', () => {
  const { session } = setup();
  assert.deepEqual(session.next(2, all), ['a', 'b']);
  assert.deepEqual(session.next(2, all), ['c', 'd']);
  assert.deepEqual(session.next(2, all), ['e']);
});
test('a post that climbs between pages causes no repeat and no gap', () => {
  const { scores, session } = setup();
  session.next(2, all);
  scores.d = 100;
  assert.deepEqual(session.next(2, all), ['c', 'd']);
});
test('a deleted post is skipped, and the page is still full', () => {
  const { session } = setup();
  session.next(2, all);
  assert.deepEqual(session.next(2, (id) => id !== 'c'), ['d', 'e']);
});
test('a post deleted from page one does not shift page two', () => {
  const { session } = setup();
  session.next(2, all);
  assert.deepEqual(session.next(2, (id) => id !== 'a'), ['c', 'd']);
});
```

```ts solution
class Session {
  private order: string[];
  private position = 0;

  constructor(candidates: Candidate[]) {
    this.order = candidates.map((c) => ({ id: c.id, s: c.score() })).sort((a, b) => b.s - a.s).map((c) => c.id);
  }

  next(limit: number, exists: (id: string) => boolean): string[] {
    const out: string[] = [];
    while (out.length < limit && this.position < this.order.length) {
      const id = this.order[this.position++];
      if (exists(id)) out.push(id);
    }
    return out;
  }
}
```

```ts wrong | Saves the order but still returns short pages when posts are gone
class Session {
  private order: string[];
  private position = 0;
  constructor(candidates: Candidate[]) {
    this.order = [...candidates].sort((a, b) => b.score() - a.score()).map((c) => c.id);
  }
  next(limit: number, exists: (id: string) => boolean): string[] {
    const out = this.order.slice(this.position, this.position + limit).filter(exists);
    this.position += limit;
    return out;
  }
}
```

hint: Do the ranking once, in the constructor.
hint: Walk the saved order until the page is full or the order runs out. The cursor counts entries looked at, not entries returned.
why: In the chapter's test, ranking again for page two repeated about four posts and lost about three. A cursor into a saved order repeats none.
