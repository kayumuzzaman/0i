---
title: Let the requirements choose the design
minutes: 40
goal: Turn vague wishes into requirements a program can check, choose between designs and say why the others lost, then rebuild the thirty-line photo app so that one broken part does not lose an upload.
---
The photo app from this chapter works on a laptop. Before it meets ten million people you have to know what it must do, how well, and which arrangement of parts gets it there. You will make those three decisions in code, so that a test can disagree with you.

## sort | brief | Sort the customer's wishes
see: requirements

This is what the product owner said about the photo app in one meeting. Put each sentence where it belongs. A quality without a number is not a requirement yet: nobody can design for it or test it.

item: A user can follow another user || Functional || It says what the system does, and it fits the pattern "a user can…".
item: A user sees a feed of photos from the people they follow || Functional || A feature. How fast the feed appears is a separate requirement.
item: 99% of feed loads finish within 300 ms || Non-functional || It says how well a feature works, and a program can check it.
item: No acknowledged upload is ever lost || Non-functional || Durability. "No upload" is a number too: zero.
item: The feed must be fast || Not testable yet || Fast for whom, how often, measured where? Any design can claim this one.
item: The app must be reliable at peak || Not testable yet || "Reliable" and "peak" both need a number before anyone can say yes or no.
item: The team knows PostgreSQL and has never run Cassandra || Constraint || A trade-off that somebody already made for you. It removes options before you start.
item: Photos of users in the EU must stay in the EU || Constraint || A law decides this, not a design. It belongs in the requirements because it rules out whole architectures.

why: The two sentences in "Not testable yet" sounded the most like requirements in the meeting. They are the ones that cause the argument after the launch, because both sides remember a different number.

## code | check | Make a requirement that can fail
see: requirements

Write `check(need, log)`. A requirement names a path, the share of its requests that must be good, and sometimes a time limit. A request is good when its status is below 500 and, if `withinMs` is given, it took `withinMs` or less.

Return `actual`, the share of good requests for that path from 0 to 1, and `met`, whether that share is at least `need.share`. If the log holds no request for the path, return `{ met: false, actual: 0 }`: nobody has shown that the requirement holds.

```ts setup
interface Req { path: string; status: number; ms: number }
interface Need { path: string; share: number; withinMs?: number }
```

```ts starter
function check(need: Need, log: Req[]): { met: boolean; actual: number } {
  const times = log.map((r) => r.ms);
  const average = times.reduce((a, b) => a + b, 0) / times.length;
  return { met: average <= (need.withinMs ?? Infinity), actual: 1 };
}
```

```ts tests
const many = (n: number, path: string, ms: number, status = 200): Req[] => Array.from({ length: n }, () => ({ path, status, ms }));
const feed: Need = { path: '/feed', share: 0.99, withinMs: 300 };
test('990 of 1,000 feed loads within 300 ms is exactly enough', () => {
  assert.deepEqual(check(feed, [...many(990, '/feed', 300), ...many(10, '/feed', 4000)]), { met: true, actual: 0.99 });
});
test('a good average does not hide 3% of slow loads', () => {
  const r = check(feed, [...many(970, '/feed', 40), ...many(30, '/feed', 2000)]);
  assert.close(r.actual, 0.97, 1e-9, 'share of loads within the limit');
  assert.equal(r.met, false, 'the average is 99 ms, and 30 people in 1,000 still wait two seconds');
});
test('an error that comes back in 5 ms is not a fast success', () => {
  assert.equal(check(feed, [...many(95, '/feed', 100), ...many(5, '/feed', 5, 503)]).met, false);
});
test('without a time limit only the status counts', () => {
  const upload: Need = { path: '/photos', share: 0.9995 };
  assert.equal(check(upload, [...many(1999, '/photos', 9000, 201), ...many(1, '/photos', 10, 500)]).met, true);
});
test('requests for other paths do not count', () => {
  assert.equal(check(feed, [...many(90, '/feed', 100), ...many(10, '/feed', 900), ...many(9000, '/avatar', 5)]).met, false);
  assert.equal(check(feed, [...many(90, '/feed', 100), ...many(10, '/feed', 900), ...many(9000, '/feed/settings', 5)]).met, false, '/feed/settings is another path than /feed');
});
test('a 404 is an answer, and the system did its part', () => {
  assert.equal(check(feed, [...many(90, '/feed', 100), ...many(10, '/feed', 20, 404)]).actual, 1, 'every status below 500 is good');
});
test('no traffic proves nothing', () => {
  assert.deepEqual(check(feed, many(10, '/avatar', 5)), { met: false, actual: 0 });
});
```

```ts solution
function check(need: Need, log: Req[]): { met: boolean; actual: number } {
  const mine = log.filter((r) => r.path === need.path);
  if (mine.length === 0) return { met: false, actual: 0 };
  const limit = need.withinMs ?? Infinity;
  const good = mine.filter((r) => r.status < 500 && r.ms <= limit).length;
  const actual = good / mine.length;
  return { met: actual >= need.share, actual };
}
```

```ts wrong | Compares the average, which hides the people who waited
function check(need: Need, log: Req[]): { met: boolean; actual: number } {
  const mine = log.filter((r) => r.path === need.path);
  if (mine.length === 0) return { met: false, actual: 0 };
  const average = mine.reduce((sum, r) => sum + r.ms, 0) / mine.length;
  const actual = mine.filter((r) => r.ms <= (need.withinMs ?? Infinity)).length / mine.length;
  return { met: average <= (need.withinMs ?? Infinity), actual };
}
```

```ts wrong | Counts a quick error as a good answer
function check(need: Need, log: Req[]): { met: boolean; actual: number } {
  const mine = log.filter((r) => r.path === need.path);
  if (mine.length === 0) return { met: false, actual: 0 };
  const actual = mine.filter((r) => r.ms <= (need.withinMs ?? Infinity)).length / mine.length;
  return { met: actual >= need.share, actual };
}
```

```ts wrong | Counts every path that starts the same way
function check(need: Need, log: Req[]) {
  let n = 0, g = 0;
  for (const r of log) { if (!r.path.startsWith(need.path)) continue; n++; if (r.status < 500 && (need.withinMs === undefined || r.ms <= need.withinMs)) g++; }
  if (!n) return { met: false, actual: 0 };
  return { met: g / n >= need.share, actual: g / n };
}
```

```ts wrong | Blames the system for the user's 404
function check(need: Need, log: Req[]) {
  let n = 0, g = 0;
  for (const r of log) { if (r.path !== need.path) continue; n++; if (r.status < 400 && (need.withinMs === undefined || r.ms <= need.withinMs)) g++; }
  if (!n) return { met: false, actual: 0 };
  return { met: g / n >= need.share, actual: g / n };
}
```

hint: Keep only the requests for `need.path` first. Everything after that is a count divided by a count.
hint: `need.withinMs ?? Infinity` gives a limit that every request meets when none was asked for.
why: "Fast" can be argued about for a year. This function settles it in one run, and it can run every day. A requirement with a number is worth the effort because it is the only kind that can tell you that you were wrong.

## code | decide | Write down why the others lost
see: trade-offs

The feed can be built in several ways. Each option has a monthly `cost` and measured `qualities`, and each need gives the highest value the product accepts. Write `decide(options, needs)`:

- `chosen` is the name of the cheapest option that meets every need, or `null` if none does.
- `rejected` holds every other option, in the order given, with `because`: the list of qualities whose need it breaks. An option that meets every need and lost only on price has `because: ['cost']`.
- `renegotiate` is empty when an option was chosen. When nothing fits, it lists each option that breaks **exactly one** need, cheapest first, as `{ option, quality, to }`: which number the product owner would have to accept, and what it would have to become.

```ts setup
interface Option { name: string; cost: number; qualities: Record<string, number> }
interface Limit { quality: string; max: number }
interface Decision {
  chosen: string | null;
  rejected: { name: string; because: string[] }[];
  renegotiate: { option: string; quality: string; to: number }[];
}
```

```ts starter
function decide(options: Option[], needs: Limit[]): Decision {
  // The newest and fastest one. What could go wrong?
  return { chosen: options[options.length - 1].name, rejected: [], renegotiate: [] };
}
```

```ts tests
const options = (): Option[] => [
  { name: 'cache for 60 seconds', cost: 700, qualities: { p99Ms: 180, staleSeconds: 60 } },
  { name: 'precompute at upload', cost: 2500, qualities: { p99Ms: 90, staleSeconds: 5 } },
  { name: 'compute on every request', cost: 400, qualities: { p99Ms: 900, staleSeconds: 0 } },
  { name: 'precompute in five regions', cost: 12000, qualities: { p99Ms: 40, staleSeconds: 8 } },
];
const fast = { quality: 'p99Ms', max: 300 };
test('a feed that may be two minutes old gets the cache', () => {
  assert.equal(decide(options(), [fast, { quality: 'staleSeconds', max: 120 }]).chosen, 'cache for 60 seconds');
  assert.equal(decide(options(), [fast, { quality: 'staleSeconds', max: 60 }]).chosen, 'cache for 60 seconds', '60 seconds is the highest value accepted, so 60 is accepted');
});
test('the same options and a stricter need give a different answer', () => {
  assert.equal(decide(options(), [fast, { quality: 'staleSeconds', max: 10 }]).chosen, 'precompute at upload');
});
test('every option that lost comes with its reason, in the order given', () => {
  assert.deepEqual(decide(options(), [fast, { quality: 'staleSeconds', max: 10 }]).rejected, [
    { name: 'cache for 60 seconds', because: ['staleSeconds'] },
    { name: 'compute on every request', because: ['p99Ms'] },
    { name: 'precompute in five regions', because: ['cost'] },
  ]);
});
test('when nothing fits, it says which number would have to move, cheapest first', () => {
  const d = decide(options(), [{ quality: 'p99Ms', max: 100 }, { quality: 'staleSeconds', max: 2 }]);
  assert.equal(d.chosen, null, 'no option meets both needs');
  assert.deepEqual(d.renegotiate, [
    { option: 'compute on every request', quality: 'p99Ms', to: 900 },
    { option: 'precompute at upload', quality: 'staleSeconds', to: 5 },
    { option: 'precompute in five regions', quality: 'staleSeconds', to: 8 },
  ], 'the 60 second cache breaks both needs, so it is no compromise');
  assert.equal(d.rejected.length, 4);
});
test('nothing to renegotiate when a design was found, and the input is left alone', () => {
  const given = options();
  assert.deepEqual(decide(given, [fast]).renegotiate, []);
  assert.deepEqual(given, options(), 'sort a copy, not the list you were given');
});
```

```ts solution
function decide(options: Option[], needs: Limit[]): Decision {
  const broken = (o: Option) => needs.filter((n) => o.qualities[n.quality] > n.max).map((n) => n.quality);
  const byCost = [...options].sort((a, b) => a.cost - b.cost);
  const winner = byCost.find((o) => broken(o).length === 0) ?? null;
  const rejected = options
    .filter((o) => o !== winner)
    .map((o) => ({ name: o.name, because: broken(o).length > 0 ? broken(o) : ['cost'] }));
  const renegotiate = winner
    ? []
    : byCost
        .filter((o) => broken(o).length === 1)
        .map((o) => ({ option: o.name, quality: broken(o)[0], to: o.qualities[broken(o)[0]] }));
  return { chosen: winner ? winner.name : null, rejected, renegotiate };
}
```

```ts wrong | Takes the best performance instead of the cheapest design that is good enough
function decide(options: Option[], needs: Limit[]): Decision {
  const broken = (o: Option) => needs.filter((n) => o.qualities[n.quality] > n.max).map((n) => n.quality);
  const best = [...options].sort((a, b) => a.qualities.p99Ms - b.qualities.p99Ms);
  const winner = best.find((o) => broken(o).length === 0) ?? null;
  const rejected = options.filter((o) => o !== winner).map((o) => ({ name: o.name, because: broken(o).length ? broken(o) : ['cost'] }));
  return { chosen: winner?.name ?? null, rejected, renegotiate: [] };
}
```

```ts wrong | Settles for the cheapest option when nothing fits, and tells nobody
function decide(options: Option[], needs: Limit[]): Decision {
  const broken = (o: Option) => needs.filter((n) => o.qualities[n.quality] > n.max).map((n) => n.quality);
  const byCost = [...options].sort((a, b) => a.cost - b.cost);
  const winner = byCost.find((o) => broken(o).length === 0) ?? byCost[0];
  const rejected = options.filter((o) => o !== winner).map((o) => ({ name: o.name, because: broken(o).length ? broken(o) : ['cost'] }));
  return { chosen: winner.name, rejected, renegotiate: [] };
}
```

```ts wrong | Sorts the list it was given
function decide(options: Option[], needs: Limit[]): Decision {
  const br = (o: Option) => needs.filter((n) => o.qualities[n.quality] > n.max).map((n) => n.quality);
  const keep = [...options];
  const s = options.sort((a, b) => a.cost - b.cost);
  const best = s.find((o) => !br(o).length);
  return { chosen: best?.name ?? null, rejected: keep.filter((o) => o !== best).map((o) => ({ name: o.name, because: br(o).length ? br(o) : ['cost'] })), renegotiate: best ? [] : s.filter((o) => br(o).length === 1).map((o) => ({ option: o.name, quality: br(o)[0], to: o.qualities[br(o)[0]] })) };
}
```

```ts wrong | Lists the rejected options by price
function decide(options: Option[], needs: Limit[]): Decision {
  options = [...options].sort((a, b) => a.cost - b.cost);
  const br = (o: Option) => needs.filter((n) => o.qualities[n.quality] > n.max).map((n) => n.quality);
  const best = options.find((o) => !br(o).length);
  return { chosen: best?.name ?? null, rejected: options.filter((o) => o !== best).map((o) => ({ name: o.name, because: br(o).length ? br(o) : ['cost'] })), renegotiate: best ? [] : options.filter((o) => br(o).length === 1).map((o) => ({ option: o.name, quality: br(o)[0], to: o.qualities[br(o)[0]] })) };
}
```

```ts wrong | Refuses an option that meets the limit exactly
function decide(options: Option[], needs: Limit[]): Decision {
  const br = (o: Option) => needs.filter((n) => o.qualities[n.quality] >= n.max).map((n) => n.quality);
  const s = [...options].sort((a, b) => a.cost - b.cost);
  const best = s.find((o) => !br(o).length);
  return { chosen: best?.name ?? null, rejected: options.filter((o) => o !== best).map((o) => ({ name: o.name, because: br(o).length ? br(o) : ['cost'] })), renegotiate: best ? [] : s.filter((o) => br(o).length === 1).map((o) => ({ option: o.name, quality: br(o)[0], to: o.qualities[br(o)[0]] })) };
}
```

hint: Start with a helper that returns the names of the needs an option breaks. All three fields use it.
hint: `[...options].sort((a, b) => a.cost - b.cost)` sorts a copy. The first one in it that breaks nothing is the choice.
hint: For `renegotiate`, keep the options whose list of broken needs has length 1. The new number is the option's own value.
why: Only one number changed between the first two tests, and the design changed with it. That is what "it depends" means. The last list is the arrow back from step 6 to step 1: a design review is allowed to end with a question for the product owner instead of a diagram.

## code | stress | Survive the loss of one part
see: worked-example

Here is the thirty-line photo app, shortened. It works on the first try. Now stress it: what happens when two people upload `beach.jpg`, and what happens when the resizing service is down?

Rewrite `upload` and write `workOnce`. `upload` must save the photo in `w.files` with an ID that no other photo has as its key, insert a row with the same ID, return that ID, and answer in under 100 ms whatever the resizer is doing. `workOnce` handles one job from the queue: it stores the small version of photo `id` under the key `small/` followed by the ID. A job that failed must still be in the queue afterwards. If the database refuses the row, `upload` must throw and leave no job behind.

```ts setup
class World {
  ms = 0;                              // simulated time spent so far
  resizerUp = true;
  databaseUp = true;
  files = new Map<string, string>();   // the object store
  rows: { id: string; user: string; name: string }[] = [];
  queue: string[] = [];                // IDs of photos that need a small version
  private n = 0;
  newId(): string { this.n += 1; return `photo-${this.n}`; }
  save(key: string, bytes: string) { this.ms += 20; this.files.set(key, bytes); }
  insert(row: { id: string; user: string; name: string }) {
    this.ms += 5;
    if (!this.databaseUp) throw new Error('database is down');
    this.rows.push(row);
  }
  resize(bytes: string): string {
    this.ms += this.resizerUp ? 800 : 5000;
    if (!this.resizerUp) throw new Error('resizer did not answer');
    return `small ${bytes}`;
  }
}
```

```ts starter
function upload(w: World, user: string, name: string, bytes: string): string {
  w.save(name, bytes);
  w.save(`small/${name}`, w.resize(bytes));
  w.insert({ id: name, user, name });
  return name;
}

function workOnce(w: World): void {
  // Take one ID from w.queue and make its small version.
}
```

```ts tests
test('two people can both upload beach.jpg', () => {
  const w = new World();
  const a = upload(w, 'ana', 'beach.jpg', 'waves');
  const b = upload(w, 'ben', 'beach.jpg', 'sand');
  assert.notEqual(a, b, 'the two photos need different IDs');
  assert.equal(w.files.get(a), 'waves', 'the photo Ana uploaded was replaced');
  assert.equal(w.files.get(b), 'sand');
  assert.deepEqual(w.rows.map((r) => [r.id, r.user, r.name]), [[a, 'ana', 'beach.jpg'], [b, 'ben', 'beach.jpg']]);
});
test('Ana can upload a second beach.jpg too', () => {
  const w = new World();
  const first = upload(w, 'ana', 'beach.jpg', 'waves');
  const second = upload(w, 'ana', 'beach.jpg', 'dunes');
  assert.equal(w.files.get(first), 'waves', 'her first photo was replaced');
  assert.equal(w.files.get(second), 'dunes');
  workOnce(w);
  assert.equal(w.queue.length, 1, 'workOnce handles one job, so the other one waits');
});
test('the user does not wait for the resizer', () => {
  const w = new World();
  upload(w, 'ana', 'beach.jpg', 'waves');
  assert.ok(w.ms < 100, `the upload took ${w.ms} ms`);
});
test('an upload succeeds while the resizer is down', () => {
  const w = new World();
  w.resizerUp = false;
  const id = upload(w, 'ana', 'beach.jpg', 'waves');
  assert.equal(w.files.get(id), 'waves');
  assert.equal(w.rows.length, 1, 'rows in the database');
});
test('the small version appears once the resizer is back', () => {
  const w = new World();
  w.resizerUp = false;
  const id = upload(w, 'ana', 'beach.jpg', 'waves');
  for (let i = 0; i < 3; i += 1) try { workOnce(w); } catch { /* the worker logs it and goes on */ }
  assert.equal(w.queue.length, 1, 'jobs in the queue after three failed attempts');
  w.resizerUp = true;
  workOnce(w);
  assert.equal(w.files.get(`small/${id}`), 'small waves');
  assert.equal(w.queue.length, 0, 'a finished job must leave the queue');
  workOnce(w);
});
test('an upload that failed is not half done', () => {
  const w = new World();
  w.databaseUp = false;
  assert.throws(() => upload(w, 'ana', 'beach.jpg', 'waves'), undefined, 'the user must not be told that it worked');
  assert.equal(w.queue.length, 0, 'jobs for a photo that does not exist');
});
```

```ts solution
function upload(w: World, user: string, name: string, bytes: string): string {
  const id = w.newId();
  w.save(id, bytes);
  w.insert({ id, user, name });
  w.queue.push(id);
  return id;
}

function workOnce(w: World): void {
  const id = w.queue[0];
  if (id === undefined) return;
  const small = w.resize(w.files.get(id) ?? '');
  w.save(`small/${id}`, small);
  w.queue.shift();
}
```

```ts wrong | Takes the job off the queue before the work is done
function upload(w: World, user: string, name: string, bytes: string): string {
  const id = w.newId();
  w.save(id, bytes);
  w.insert({ id, user, name });
  w.queue.push(id);
  return id;
}
function workOnce(w: World): void {
  const id = w.queue.shift();
  if (id === undefined) return;
  w.save(`small/${id}`, w.resize(w.files.get(id) ?? ''));
}
```

```ts wrong | Catches the resizer's error, so the user still waits five seconds
function upload(w: World, user: string, name: string, bytes: string): string {
  const id = w.newId();
  w.save(id, bytes);
  w.insert({ id, user, name });
  try { w.save(`small/${id}`, w.resize(bytes)); } catch { w.queue.push(id); }
  return id;
}
function workOnce(w: World): void {
  const id = w.queue[0];
  if (id === undefined) return;
  w.save(`small/${id}`, w.resize(w.files.get(id) ?? ''));
  w.queue.shift();
}
```

```ts wrong | Builds the ID from the user and the file name
function upload(w: World, user: string, name: string, bytes: string): string {
  const id = `${user}/${name}`;
  w.save(id, bytes); w.insert({ id, user, name }); w.queue.push(id); return id;
}
function workOnce(w: World): void {
  const id = w.queue[0]; if (!id) return;
  w.save(`small/${id}`, w.resize(w.files.get(id)!)); w.queue.shift();
}
```

```ts wrong | Works through the whole queue in one call
function upload(w: World, user: string, name: string, bytes: string): string {
  const id = w.newId(); w.save(id, bytes); w.insert({ id, user, name }); w.queue.push(id); return id;
}
function workOnce(w: World): void {
  while (w.queue.length) { const id = w.queue[0];
  w.save(`small/${id}`, w.resize(w.files.get(id)!)); w.queue.shift(); }
}
```

hint: `w.newId()` gives an ID that is used once. The name the user chose is only data: keep it in the row.
hint: In `upload`, put the job on the queue last. Then no job can exist for a photo that was refused.
hint: In `workOnce`, look at `w.queue[0]` first and remove it only after the small version is saved.
why: No line of the first version was wrong, and two of its decisions were: what identifies a photo, and what happens while the user waits. Both are expensive to change once ten million rows depend on them. The new version has a price as well: a worker that dies between saving and removing will do the job twice, so jobs must be safe to repeat.
