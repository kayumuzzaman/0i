---
title: Size, claim and count from the prompt alone
minutes: 45
goal: Work out the photo-sharing numbers, build the job scheduler's claims on runs, and count trending tags by account, each from its requirements and tests only.
---
These tasks give you a problem from the chapter and the tests that will judge your answer, and no code to fill in. Decide the structure yourself. The tests call only the methods the instructions name, so any design that keeps the rules passes.

## number | photo-estimates | Size photo sharing
see: photo-sharing

Use the photo-sharing numbers: 10 million photos uploaded a day, a peak of 3 times the average, 3 MB for each original plus 0.5 MB for its four sizes, and 5 billion photo views a day at 200 KB each on average. Use 86,400 seconds in a day and 1,000 for every step from KB to PB.

field: Uploads a second at the peak || 347 || 2% || uploads/s
field: Storage added in a year, before any redundancy || 12.8 || 2% || PB
field: Photos served, as an average over the day || 92.6 || 2% || Gbit/s

hint: Storage is 10 million times 3.5 MB a day, times 365.
hint: Bytes out is views a second times 200 KB, then times 8 for bits.
why: The three numbers point at three different parts of the design: a few hundred uploads a second is easy, petabytes a year is object storage, and nearly 100 Gbit/s on average is a CDN bill. Seeing which number breaks the simple design is how you choose the deep dives.

## code | claims | Claim each due run once, with leases
see: job-scheduler

Write a class `Runs` that the job scheduler's workers use to start runs safely. A run is named by a string id. Times are numbers of milliseconds, passed in. A lease lasts 30,000 ms.

- `claim(run, worker, now)` returns a lease number if the worker may start the run, or `null`. It succeeds if nobody holds the run, or if the last lease has expired (its end is at or before `now`). Every successful claim of a run gets a higher lease number than the claim before it.
- `renew(run, worker, lease, now)` extends a live lease by 30,000 ms from `now` and returns `true`. A lease that is not the current one, or has expired, gets `false`.
- `finish(run, worker, lease, now)` marks the run done and returns `true`, but only for the current, live lease. Otherwise `false`.
- A finished run can never be claimed again.

```ts starter
// Write class Runs here. The instructions above are the whole specification.
```

```ts tests
test('two workers claim the same due run: one gets it', () => {
  const r = new Runs();
  const a = r.claim('job7@10:00', 'w1', 1000);
  const b = r.claim('job7@10:00', 'w2', 1001);
  assert.ok(a !== null, 'the first claim should succeed');
  assert.equal(b, null, 'a second worker must not start a run that is held');
});
test('a run whose worker died is taken over after the lease ends', () => {
  const r = new Runs();
  const a = r.claim('job7@10:00', 'w1', 0)!;
  assert.equal(r.claim('job7@10:00', 'w2', 29_999), null, 'the lease is still live');
  const b = r.claim('job7@10:00', 'w2', 30_000);
  assert.ok(b !== null, 'after 30,000 ms the run must not be stuck forever');
  assert.ok(b! > a, 'the new lease needs a higher number, so the old one can be told apart');
});
test('a worker that wakes up late cannot finish with its old lease', () => {
  const r = new Runs();
  const old = r.claim('job7@10:00', 'w1', 0)!;
  const fresh = r.claim('job7@10:00', 'w2', 31_000)!;
  assert.equal(r.finish('job7@10:00', 'w1', old, 32_000), false, 'a paused worker must not overwrite the new run');
  assert.equal(r.renew('job7@10:00', 'w1', old, 32_000), false, 'nor keep it alive');
  assert.equal(r.finish('job7@10:00', 'w2', fresh, 33_000), true);
});
test('renewing keeps a long run, and a finished run stays finished', () => {
  const r = new Runs();
  const l = r.claim('job9@11:00', 'w1', 0)!;
  assert.equal(r.renew('job9@11:00', 'w1', l, 20_000), true);
  assert.equal(r.claim('job9@11:00', 'w2', 40_000), null, 'the renewal moved the end to 50,000');
  assert.equal(r.finish('job9@11:00', 'w1', l, 45_000), true);
  assert.equal(r.claim('job9@11:00', 'w2', 1_000_000), null, 'a finished run must never start again');
});
test('a lease that has ended is worth nothing, even if nobody took the run over', () => {
  const r = new Runs();
  const l = r.claim('job7@10:00', 'w1', 0)!;
  assert.equal(r.renew('job7@10:00', 'w1', l, 30_000), false, 'the lease ended at 30,000: too late to renew it');
  assert.equal(r.finish('job7@10:00', 'w1', l, 30_001), false, 'too late to finish: another worker may claim the run at any moment');
  assert.ok(r.claim('job7@10:00', 'w2', 30_002) !== null, 'the run was not finished, so it can be claimed');
});
test('separate runs do not block each other', () => {
  const r = new Runs();
  assert.ok(r.claim('a@1', 'w1', 0) !== null);
  assert.ok(r.claim('b@1', 'w1', 0) !== null);
});
```

```ts solution
const LEASE_MS = 30_000;
type Entry = { lease: number; worker: string; end: number; done: boolean };
class Runs {
  private runs = new Map<string, Entry>();
  claim(run: string, worker: string, now: number): number | null {
    const e = this.runs.get(run);
    if (e && (e.done || e.end > now)) return null;
    const lease = (e?.lease ?? 0) + 1;
    this.runs.set(run, { lease, worker, end: now + LEASE_MS, done: false });
    return lease;
  }
  private live(run: string, worker: string, lease: number, now: number): Entry | null {
    const e = this.runs.get(run);
    if (!e || e.done || e.lease !== lease || e.worker !== worker || e.end <= now) return null;
    return e;
  }
  renew(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.live(run, worker, lease, now);
    if (!e) return false;
    e.end = now + LEASE_MS;
    return true;
  }
  finish(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.live(run, worker, lease, now);
    if (!e) return false;
    e.done = true;
    return true;
  }
}
```

```ts wrong | A claim never expires, so a dead worker's run is stuck for good
const LEASE_MS = 30_000;
type Entry = { lease: number; worker: string; end: number; done: boolean };
class Runs {
  private runs = new Map<string, Entry>();
  claim(run: string, worker: string, now: number): number | null {
    const e = this.runs.get(run);
    if (e) return null;
    this.runs.set(run, { lease: 1, worker, end: now + LEASE_MS, done: false });
    return 1;
  }
  private live(run: string, worker: string, lease: number, now: number): Entry | null {
    const e = this.runs.get(run);
    if (!e || e.done || e.lease !== lease || e.worker !== worker || e.end <= now) return null;
    return e;
  }
  renew(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.live(run, worker, lease, now);
    if (!e) return false;
    e.end = now + LEASE_MS;
    return true;
  }
  finish(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.live(run, worker, lease, now);
    if (!e) return false;
    e.done = true;
    return true;
  }
}
```

```ts wrong | Trusts any worker that names the run, so a late worker finishes over the new one
const LEASE_MS = 30_000;
type Entry = { lease: number; worker: string; end: number; done: boolean };
class Runs {
  private runs = new Map<string, Entry>();
  claim(run: string, worker: string, now: number): number | null {
    const e = this.runs.get(run);
    if (e && (e.done || e.end > now)) return null;
    const lease = (e?.lease ?? 0) + 1;
    this.runs.set(run, { lease, worker, end: now + LEASE_MS, done: false });
    return lease;
  }
  renew(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.runs.get(run);
    if (!e || e.done) return false;
    e.end = now + LEASE_MS;
    return true;
  }
  finish(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.runs.get(run);
    if (!e || e.done) return false;
    e.done = true;
    return true;
  }
}
```

```ts wrong | Checks the lease number but not whether the lease has ended
const LEASE_MS = 30_000;
type Entry = { lease: number; worker: string; end: number; done: boolean };
class Runs {
  private runs = new Map<string, Entry>();
  claim(run: string, worker: string, now: number): number | null {
    const e = this.runs.get(run);
    if (e && (e.done || e.end > now)) return null;
    const lease = (e?.lease ?? 0) + 1;
    this.runs.set(run, { lease, worker, end: now + LEASE_MS, done: false });
    return lease;
  }
  renew(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.runs.get(run);
    if (!e || e.done || e.lease !== lease || e.worker !== worker) return false;
    e.end = now + LEASE_MS;
    return true;
  }
  finish(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.runs.get(run);
    if (!e || e.done || e.lease !== lease || e.worker !== worker) return false;
    e.done = true;
    return true;
  }
}
```

```ts wrong | Forgets that a run finished, so an expired lease lets it start again
const LEASE_MS = 30_000;
type Entry = { lease: number; worker: string; end: number };
class Runs {
  private runs = new Map<string, Entry>();
  claim(run: string, worker: string, now: number): number | null {
    const e = this.runs.get(run);
    if (e && e.end > now) return null;
    const lease = (e?.lease ?? 0) + 1;
    this.runs.set(run, { lease, worker, end: now + LEASE_MS });
    return lease;
  }
  private live(run: string, worker: string, lease: number, now: number): Entry | null {
    const e = this.runs.get(run);
    if (!e || e.lease !== lease || e.worker !== worker || e.end <= now) return null;
    return e;
  }
  renew(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.live(run, worker, lease, now);
    if (!e) return false;
    e.end = now + LEASE_MS;
    return true;
  }
  finish(run: string, worker: string, lease: number, now: number): boolean {
    return this.live(run, worker, lease, now) !== null;
  }
}
```

```ts wrong | Gives every new claim the same lease number
const LEASE_MS = 30_000;
type Entry = { lease: number; worker: string; end: number; done: boolean };
class Runs {
  private runs = new Map<string, Entry>();
  claim(run: string, worker: string, now: number): number | null {
    const e = this.runs.get(run);
    if (e && (e.done || e.end > now)) return null;
    this.runs.set(run, { lease: 1, worker, end: now + LEASE_MS, done: false });
    return 1;
  }
  private live(run: string, worker: string, lease: number, now: number): Entry | null {
    const e = this.runs.get(run);
    if (!e || e.done || e.lease !== lease || e.end <= now) return null;
    return e;
  }
  renew(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.live(run, worker, lease, now);
    if (!e) return false;
    e.end = now + LEASE_MS;
    return true;
  }
  finish(run: string, worker: string, lease: number, now: number): boolean {
    const e = this.live(run, worker, lease, now);
    if (!e) return false;
    e.done = true;
    return true;
  }
}
```

hint: Keep one record per run: the current lease number, who holds it, when it ends, and whether the run is done.
hint: A claim may replace an expired lease, never a live one or a finished run, and always with the next number.
hint: `renew` and `finish` must check that the lease they are given is still the current one and has not ended.
why: A lease is what lets a second machine take over a run whose worker died, and the rising number is what stops the first worker, back from a long pause, from acting on a run that is no longer its own. Together they give starts that are at least once, of which only one can record a result. The customer's endpoint can still get two calls at the same moment, from the old worker and the new one, which is why every call carries the run id.

## code | trending | Count trending tags by account
see: trending

Write a class `Trending` for the trending list. Time is a whole minute number.

- `add(tag, account, minute)` records that an account used a tag in that minute.
- `top(k, now)` returns up to `k` tags, ordered by the number of different accounts that used each one in the hour ending at `now`: minutes `now - 59` to `now`, both included. An account that used a tag many times in the hour counts once. Ties are ordered by tag name, alphabetically.
- Uses older than the hour do not count.

```ts starter
// Write class Trending here. The instructions above are the whole specification.
```

```ts tests
test('one account posting a tag many times counts once', () => {
  const t = new Trending();
  for (let i = 0; i < 1000; i += 1) t.add('#spam', 'bot1', 100);
  t.add('#final', 'ana', 100); t.add('#final', 'ben', 100);
  assert.deepEqual(t.top(2, 100), ['#final', '#spam']);
});
test('only the last 60 minutes count, both ends included', () => {
  const t = new Trending();
  t.add('#old', 'a', 40); t.add('#old', 'b', 40); t.add('#old', 'c', 40);
  t.add('#edge', 'a', 41); t.add('#edge', 'b', 41);
  t.add('#now', 'a', 100);
  assert.deepEqual(t.top(3, 100), ['#edge', '#now'], 'minute 40 is 60 minutes before 100, so it is out; minute 41 is in');
});
test('an account counts once across the whole hour, not once a minute', () => {
  const t = new Trending();
  for (let m = 50; m < 60; m += 1) t.add('#busy', 'ana', m);
  t.add('#wide', 'ana', 55); t.add('#wide', 'ben', 56);
  assert.deepEqual(t.top(2, 60), ['#wide', '#busy']);
});
test('ties go alphabetically, and k limits the list', () => {
  const t = new Trending();
  for (const tag of ['#c', '#a', '#b']) t.add(tag, 'x', 10);
  t.add('#z', 'x', 10); t.add('#z', 'y', 10);
  assert.deepEqual(t.top(3, 10), ['#z', '#a', '#b']);
  assert.deepEqual(t.top(10, 500), [], 'nothing in the last hour');
});
```

```ts solution
class Trending {
  private uses = new Map<string, Map<number, Set<string>>>();
  add(tag: string, account: string, minute: number) {
    if (!this.uses.has(tag)) this.uses.set(tag, new Map());
    const byMinute = this.uses.get(tag)!;
    if (!byMinute.has(minute)) byMinute.set(minute, new Set());
    byMinute.get(minute)!.add(account);
  }
  top(k: number, now: number): string[] {
    const scored: [string, number][] = [];
    for (const [tag, byMinute] of this.uses) {
      const accounts = new Set<string>();
      for (const [minute, who] of byMinute) {
        if (minute > now - 60 && minute <= now) for (const a of who) accounts.add(a);
      }
      if (accounts.size > 0) scored.push([tag, accounts.size]);
    }
    scored.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    return scored.slice(0, k).map(([tag]) => tag);
  }
}
```

```ts wrong | Counts posts, so one script outranks real people
class Trending {
  private uses = new Map<string, Map<number, number>>();
  add(tag: string, account: string, minute: number) {
    if (!this.uses.has(tag)) this.uses.set(tag, new Map());
    const byMinute = this.uses.get(tag)!;
    byMinute.set(minute, (byMinute.get(minute) ?? 0) + 1);
  }
  top(k: number, now: number): string[] {
    const scored: [string, number][] = [];
    for (const [tag, byMinute] of this.uses) {
      let n = 0;
      for (const [minute, c] of byMinute) if (minute > now - 60 && minute <= now) n += c;
      if (n > 0) scored.push([tag, n]);
    }
    scored.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    return scored.slice(0, k).map(([tag]) => tag);
  }
}
```

```ts wrong | Counts accounts per minute and adds the minutes, so a regular poster counts many times
class Trending {
  private uses = new Map<string, Map<number, Set<string>>>();
  add(tag: string, account: string, minute: number) {
    if (!this.uses.has(tag)) this.uses.set(tag, new Map());
    const byMinute = this.uses.get(tag)!;
    if (!byMinute.has(minute)) byMinute.set(minute, new Set());
    byMinute.get(minute)!.add(account);
  }
  top(k: number, now: number): string[] {
    const scored: [string, number][] = [];
    for (const [tag, byMinute] of this.uses) {
      let n = 0;
      for (const [minute, who] of byMinute) if (minute > now - 60 && minute <= now) n += who.size;
      if (n > 0) scored.push([tag, n]);
    }
    scored.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    return scored.slice(0, k).map(([tag]) => tag);
  }
}
```

```ts wrong | Keeps 61 minutes, one too many
class Trending {
  private uses = new Map<string, Map<number, Set<string>>>();
  add(tag: string, account: string, minute: number) {
    if (!this.uses.has(tag)) this.uses.set(tag, new Map());
    const byMinute = this.uses.get(tag)!;
    if (!byMinute.has(minute)) byMinute.set(minute, new Set());
    byMinute.get(minute)!.add(account);
  }
  top(k: number, now: number): string[] {
    const scored: [string, number][] = [];
    for (const [tag, byMinute] of this.uses) {
      const accounts = new Set<string>();
      for (const [minute, who] of byMinute) {
        if (minute >= now - 60 && minute <= now) for (const a of who) accounts.add(a);
      }
      if (accounts.size > 0) scored.push([tag, accounts.size]);
    }
    scored.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    return scored.slice(0, k).map(([tag]) => tag);
  }
}
```

```ts wrong | Breaks ties by the order tags were first seen
class Trending {
  private uses = new Map<string, Map<number, Set<string>>>();
  add(tag: string, account: string, minute: number) {
    if (!this.uses.has(tag)) this.uses.set(tag, new Map());
    const byMinute = this.uses.get(tag)!;
    if (!byMinute.has(minute)) byMinute.set(minute, new Set());
    byMinute.get(minute)!.add(account);
  }
  top(k: number, now: number): string[] {
    const scored: [string, number][] = [];
    for (const [tag, byMinute] of this.uses) {
      const accounts = new Set<string>();
      for (const [minute, who] of byMinute) {
        if (minute > now - 60 && minute <= now) for (const a of who) accounts.add(a);
      }
      if (accounts.size > 0) scored.push([tag, accounts.size]);
    }
    scored.sort((x, y) => y[1] - x[1]);
    return scored.slice(0, k).map(([tag]) => tag);
  }
}
```

hint: Remember, for each tag and minute, the set of accounts that used it. The hour's score is the size of the union of those sets.
hint: The hour ending at `now` is the 60 minutes from `now - 59` to `now`.
hint: Sort by score, highest first, then by tag name for equal scores.
why: Counting distinct accounts over the whole window is what keeps a script off the list; the production version replaces the sets with a HyperLogLog per tag and window, which answers the same question approximately in a few kilobytes.

## sort | depth | Where the deep dives go
see: rubric

Each line is a part of one of the chapter's problems. Sort them by whether it is a hard part that deserves a deep dive for that problem, or a part that is necessary but not where the difficulty lies.

item: Live comments: deciding which comments each viewer is shown || Deep dive || Full delivery would be 10 billion messages a second, so sampling is the design.
item: Job scheduler: the minute at the top of each hour when 2 million runs fall due || Deep dive || A 60-fold spike at a known moment shapes how due runs are found.
item: Flash sale: keeping the crowd away from the claims || Deep dive || A million people break the service long before 10,000 claims could.
item: Courier dispatch: when to send a courier, given the food's preparation time || Deep dive || It is the part ride hailing does not have, and it decides waiting on both sides.
item: Photo sharing: the load balancer in front of the API servers || Necessary, not the difficulty || A few thousand requests a second is ordinary for any load balancer.
item: Trending: the database that stores each account's profile || Necessary, not the difficulty || Nothing about counting tags depends on it.
item: Live comments: the API a writer calls to post a comment || Necessary, not the difficulty || Two thousand writes a second is small; the deliveries are the load.

why: The estimates choose the deep dives. The number that breaks the simple design, a multiplication, a spike or a crowd, is where the depth goes, and an interviewer listens for whether you found it.
