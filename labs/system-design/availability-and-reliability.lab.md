---
title: Keep a fault from becoming a failure
minutes: 50
goal: Calculate the availability of a whole system, find the single points of failure that nobody drew, spend an error budget on purpose, and roll out a change so that a bad file reaches 1% of the servers and not all of them.
---
The photo app promises 99.9% to its users. In this lab you check that promise against the architecture, look for the box that would break it, and then defend against the most common cause of large outages: a change that reaches every copy at once.

## code | combine | Calculate what a chain is worth
see: combining

A system is a tree. A leaf is `{ up: 0.999 }`. A `series` works only if all of its parts work. An `anyOf` works if at least one of its parts works, and the parts fail independently. Write `availability(node)`, which returns a number from 0 to 1, for trees of any depth.

Then write `minutesDownPerMonth(node)` for a month of 43,800 minutes.

```ts setup
type Node = { up: number } | { series: Node[] } | { anyOf: Node[] };
const part = (up: number): Node => ({ up });
const copies = (n: number, node: Node): Node => ({ anyOf: Array.from({ length: n }, () => node) });
```

```ts starter
function availability(node: Node): number {
  if ('up' in node) return node.up;
  const parts = 'series' in node ? node.series : node.anyOf;
  return Math.min(...parts.map(availability)); // as strong as the weakest link?
}

function minutesDownPerMonth(node: Node): number {
  return 0;
}
```

```ts tests
test('three parts at 99.9% in a row give 99.7%, less than any one of them', () => {
  assert.close(availability({ series: [part(0.999), part(0.999), part(0.999)] }), 0.997003, 1e-6);
});
test('two servers at 99% side by side give 99.99%', () => {
  assert.close(availability(copies(2, part(0.99))), 0.9999, 1e-9);
});
test('30 services at 99.99% each lose about 131 minutes a month', () => {
  assert.close(minutesDownPerMonth({ series: Array.from({ length: 30 }, () => part(0.9999)) }), 131, 1);
});
test('redundancy at every level: two zones, and in each a balancer and three servers', () => {
  const zone: Node = { series: [part(0.999), copies(3, part(0.99))] };
  assert.close(availability({ series: [copies(2, zone), copies(2, part(0.999))] }), 0.999998, 1e-6);
});
test('one shared configuration system in the row undoes all of that', () => {
  const zone: Node = { series: [part(0.999), copies(3, part(0.99))] };
  assert.close(minutesDownPerMonth({ series: [part(0.9995), copies(2, zone), copies(2, part(0.999))] }), 22, 1, 'minutes, from a part at 99.95% that all copies depend on');
});
```

```ts solution
function availability(node: Node): number {
  if ('up' in node) return node.up;
  if ('series' in node) return node.series.reduce((p, n) => p * availability(n), 1);
  return 1 - node.anyOf.reduce((p, n) => p * (1 - availability(n)), 1);
}

function minutesDownPerMonth(node: Node): number {
  return (1 - availability(node)) * 43800;
}
```

```ts wrong | Multiplies the availabilities of redundant copies, so a spare makes things worse
function availability(node: Node): number {
  if ('up' in node) return node.up;
  const parts = 'series' in node ? node.series : node.anyOf;
  return parts.reduce((p, n) => p * availability(n), 1);
}
function minutesDownPerMonth(node: Node): number { return (1 - availability(node)) * 43800; }
```

```ts wrong | Takes the best copy as the availability of the group
function availability(node: Node): number {
  if ('up' in node) return node.up;
  if ('series' in node) return node.series.reduce((p, n) => p * availability(n), 1);
  return Math.max(...node.anyOf.map(availability));
}
function minutesDownPerMonth(node: Node): number { return (1 - availability(node)) * 43800; }
```

hint: In series, multiply how often each part works. In parallel, multiply how often each part **fails**, and subtract the result from 1.
hint: Let the function call itself for each part, and the depth takes care of itself.
why: The last two tests hold the chapter's warning. On paper the redundant system is down for a few seconds a month. One thing that every copy shares, at a respectable 99.95%, brings that to 22 minutes, and no number of extra servers changes it.

## code | spof | Find the box that nobody drew
see: spof

`system` says what each component needs. `needs` is a list, and every entry must be satisfied. An entry is a list of alternatives, and one working alternative is enough. A component works if it is not down itself and all its needs are satisfied.

- `works(system, name, down)` returns whether `name` works while the components in `down` are gone.
- `singlePoints(system, entry)` returns, in alphabetical order, the components whose loss alone stops `entry`. Do not list `entry` itself.
- `fatalDomains(system, entry, domains)` returns, in alphabetical order, the names of the failure domains that stop `entry` when everything in them is lost together.

No component needs itself, directly or through others.

```ts setup
type System = Record<string, string[][]>;
const photoApp: System = {
  site: [['dns-a', 'dns-b'], ['balancer-1', 'balancer-2']],
  'dns-a': [], 'dns-b': [],
  'balancer-1': [['app-1', 'app-2', 'app-3', 'app-4']],
  'balancer-2': [['app-1', 'app-2', 'app-3', 'app-4']],
  'app-1': [['db-main', 'db-standby'], ['flags']], 'app-2': [['db-main', 'db-standby'], ['flags']],
  'app-3': [['db-main', 'db-standby'], ['flags']], 'app-4': [['db-main', 'db-standby'], ['flags']],
  'db-main': [], 'db-standby': [],
  flags: [['flags-db']],      // the feature-flag service that every server asks when it starts
  'flags-db': [],
};
```

```ts starter
function works(system: System, name: string, down: Set<string>): boolean {
  return !down.has(name);
}

function singlePoints(system: System, entry: string): string[] {
  return [];
}

function fatalDomains(system: System, entry: string, domains: Record<string, string[]>): string[] {
  return [];
}
```

```ts tests
test('a component stops when all alternatives for one need are gone', () => {
  assert.equal(works(photoApp, 'app-1', new Set()), true);
  assert.equal(works(photoApp, 'app-1', new Set(['db-main'])), true, 'the standby is still there');
  assert.equal(works(photoApp, 'app-1', new Set(['db-main', 'db-standby'])), false);
  assert.equal(works(photoApp, 'site', new Set(['flags-db'])), false, 'three steps away and still fatal');
});
test('the diagram showed two of everything, and two single points are left', () => {
  assert.deepEqual(singlePoints(photoApp, 'site'), ['flags', 'flags-db']);
});
test('a server that can start without its flags has no single point left', () => {
  const fixed: System = Object.fromEntries(Object.entries(photoApp).map(([k, v]) => [k, k.startsWith('app-') ? [v[0]] : v]));
  assert.deepEqual(singlePoints(fixed, 'site'), []);
});
test('copies in one failure domain are lost together', () => {
  const zones = {
    'zone-a': ['balancer-1', 'app-1', 'app-2', 'db-main'],
    'zone-b': ['balancer-2', 'app-3', 'app-4', 'db-standby'],
    'rack-7': ['db-main', 'db-standby'],
    'dns-provider': ['dns-a', 'dns-b'],
  };
  assert.deepEqual(fatalDomains(photoApp, 'site', zones), ['dns-provider', 'rack-7'], 'the zones are safe, a shared rack and a shared provider are not');
});
```

```ts solution
function works(system: System, name: string, down: Set<string>): boolean {
  if (down.has(name)) return false;
  return system[name].every((need) => need.some((other) => works(system, other, down)));
}

function singlePoints(system: System, entry: string): string[] {
  return Object.keys(system)
    .filter((name) => name !== entry && !works(system, entry, new Set([name])))
    .sort();
}

function fatalDomains(system: System, entry: string, domains: Record<string, string[]>): string[] {
  return Object.keys(domains)
    .filter((domain) => !works(system, entry, new Set(domains[domain])))
    .sort();
}
```

```ts wrong | Looks only at direct needs, so a hidden dependency stays hidden
function works(system: System, name: string, down: Set<string>): boolean {
  return !down.has(name) && system[name].every((need) => need.some((other) => !down.has(other)));
}
function singlePoints(system: System, entry: string): string[] {
  return Object.keys(system).filter((name) => name !== entry && !works(system, entry, new Set([name]))).sort();
}
function fatalDomains(system: System, entry: string, domains: Record<string, string[]>): string[] {
  return Object.keys(domains).filter((d) => !works(system, entry, new Set(domains[d]))).sort();
}
```

```ts wrong | Treats alternatives as if all of them were needed
function works(system: System, name: string, down: Set<string>): boolean {
  return !down.has(name) && system[name].every((need) => need.every((other) => works(system, other, down)));
}
function singlePoints(system: System, entry: string): string[] {
  return Object.keys(system).filter((name) => name !== entry && !works(system, entry, new Set([name]))).sort();
}
function fatalDomains(system: System, entry: string, domains: Record<string, string[]>): string[] {
  return Object.keys(domains).filter((d) => !works(system, entry, new Set(domains[d]))).sort();
}
```

hint: "All needs, and for each need any alternative" is `every` around `some`.
hint: `works` has to ask the same question about each alternative, so it calls itself.
hint: The other two functions only call `works` with different sets: one component, or all the members of a domain.
why: The flag service is on nobody's diagram, because it is not part of any request. It is asked once, when a server starts. Then one evening it is down during a deployment, and four healthy servers become none. The fix costs little: start with the last known flags.

## code | budget | Spend the error budget
see: error-budget

Write `budget(slo, days)`. `days` holds the requests of each day, oldest first, as `{ good, bad }`. Only the last 30 days count. Return:

- `allowed`: how many requests of those 30 days may fail under the objective
- `spent`: the share of that budget already used, where 1 means all of it
- `advice`: `'freeze'` when the budget is used up, `'take more risk'` when less than a tenth of it is used, and `'ship'` otherwise

```ts setup
interface Day { good: number; bad: number }
```

```ts starter
function budget(slo: number, days: Day[]): { allowed: number; spent: number; advice: 'ship' | 'freeze' | 'take more risk' } {
  const daily = days.map((d) => d.good / (d.good + d.bad));
  const average = daily.reduce((a, b) => a + b, 0) / daily.length;
  return { allowed: 0, spent: (1 - average) / (1 - slo), advice: average >= slo ? 'ship' : 'freeze' };
}
```

```ts tests
const quiet = (n: number, total = 1_000_000): Day[] => Array.from({ length: n }, () => ({ good: total, bad: 0 }));
test('30 million requests at 99.9% leave room for 30,000 failures', () => {
  const b = budget(0.999, [...quiet(20), { good: 985_000, bad: 15_000 }, ...quiet(9)]);
  assert.close(b.allowed, 30_000, 1);
  assert.close(b.spent, 0.5, 0.001);
  assert.equal(b.advice, 'ship');
});
test('an outage at the evening peak costs more than a longer one at night', () => {
  const night = budget(0.999, [...quiet(29), { good: 999_000, bad: 1_000 }]);
  const peak = budget(0.999, [...quiet(29), { good: 965_000, bad: 35_000 }]);
  assert.equal(night.advice, 'take more risk');
  assert.equal(peak.advice, 'freeze', '35,000 failures against a budget of 30,000');
});
test('the advice changes at a tenth of the budget and at all of it', () => {
  const advice = (bad: number) => budget(0.999, [...quiet(29), { good: 1_000_000 - bad, bad }]).advice;
  assert.equal(advice(2_900), 'take more risk', '2,900 of 30,000 is less than a tenth');
  assert.equal(advice(3_300), 'ship', '3,300 of 30,000 is more than a tenth');
  assert.equal(advice(29_700), 'ship', '99% of the budget is not all of it');
  assert.equal(advice(30_300), 'freeze', 'one percent over is over');
});
test('a busy day counts for more than a quiet one', () => {
  const days = [...quiet(29, 100_000), { good: 9_960_000, bad: 40_000 }];
  assert.close(budget(0.999, days).spent, 40_000 / 12_900, 0.01, 'the bad day had most of the traffic of the month');
});
test('the window rolls: on day 31 the outage of day 1 is forgiven', () => {
  const outage = { good: 940_000, bad: 60_000 };
  assert.equal(budget(0.999, [outage, ...quiet(29)]).advice, 'freeze');
  assert.equal(budget(0.999, [outage, ...quiet(30)]).advice, 'take more risk');
});
```

```ts solution
function budget(slo: number, days: Day[]): { allowed: number; spent: number; advice: 'ship' | 'freeze' | 'take more risk' } {
  const window = days.slice(-30);
  const bad = window.reduce((sum, d) => sum + d.bad, 0);
  const total = window.reduce((sum, d) => sum + d.good + d.bad, 0);
  const allowed = (1 - slo) * total;
  const spent = bad / allowed;
  return { allowed, spent, advice: spent >= 1 ? 'freeze' : spent < 0.1 ? 'take more risk' : 'ship' };
}
```

```ts wrong | Averages the daily percentages, so a busy day weighs as much as a quiet one
function budget(slo: number, days: Day[]): { allowed: number; spent: number; advice: 'ship' | 'freeze' | 'take more risk' } {
  const window = days.slice(-30);
  const failing = window.reduce((sum, d) => sum + d.bad / (d.good + d.bad), 0) / window.length;
  const allowed = (1 - slo) * window.reduce((sum, d) => sum + d.good + d.bad, 0);
  const spent = failing / (1 - slo);
  return { allowed, spent, advice: spent >= 1 ? 'freeze' : spent < 0.1 ? 'take more risk' : 'ship' };
}
```

```ts wrong | Counts everything since the first day, so one outage freezes the team for good
function budget(slo: number, days: Day[]): { allowed: number; spent: number; advice: 'ship' | 'freeze' | 'take more risk' } {
  const bad = days.reduce((sum, d) => sum + d.bad, 0);
  const allowed = (1 - slo) * days.reduce((sum, d) => sum + d.good + d.bad, 0);
  const spent = bad / allowed;
  return { allowed, spent, advice: spent >= 1 ? 'freeze' : spent < 0.1 ? 'take more risk' : 'ship' };
}
```

```ts wrong | Asks for more risk while a quarter of the budget is gone
function budget(slo: number, days: Day[]): { allowed: number; spent: number; advice: 'ship' | 'freeze' | 'take more risk' } {
  const last = days.slice(-30);
  const bad = last.reduce((a, d) => a + d.bad, 0), total = last.reduce((a, d) => a + d.good + d.bad, 0);
  const allowed = total * (1 - slo), spent = bad / allowed;
  return { allowed, spent, advice: spent >= 1 ? 'freeze' : spent < 0.25 ? 'take more risk' : 'ship' };
}
```

hint: `days.slice(-30)` gives the last 30 days, or all of them if there are fewer.
hint: Add up the bad requests and all requests over the window first. Divide once, at the end.
why: "Take more risk" is the half of this policy that teams forget. A service that never touches its budget is paying for caution that nobody asked for, in features that ship late.

## code | rollout | Let a bad file hurt one server in a hundred
see: cloudflare-2025

A generated file with more entries than the software allows once stopped servers all over the world. Build both defenses.

`load(current, text)` runs on each server. It parses the new file, which should look like `{"entries": ["…", "…"]}`. If it is valid and holds 1 to 200 entries, return those entries. In every other case return `current`: keep the last good file. It must never throw.

`rollOut(fleet, next)` pushes the version `next` to the fleet in three waves: to 1% of the servers, then to 10%, then to all (rounded up, counted from the first server). After each wave, check every server that has the new version with `fleet.healthy(i)`. If one is not healthy, push the previous version, `fleet.version(i)` as it was, back to all the servers you touched, and return `false`. Return `true` when all servers run `next` and are healthy.

```ts setup
class Fleet {
  crashedOnce = new Set<number>();
  private versions: string[];
  /** `fault` says which servers crash with which version. */
  constructor(readonly size: number, private fault: (version: string, server: number) => boolean) { this.versions = Array(size).fill('v1'); }
  version(server: number): string { return this.versions[server]; }
  push(server: number, version: string) {
    this.versions[server] = version;
    if (this.fault(version, server)) this.crashedOnce.add(server);
  }
  healthy(server: number): boolean { return !this.fault(this.versions[server], server); }
}
```

```ts starter
function load(current: string[], text: string): string[] {
  const entries = JSON.parse(text).entries;
  if (entries.length > 200) throw new Error('too many entries');
  return entries;
}

function rollOut(fleet: Fleet, next: string): boolean {
  for (let i = 0; i < fleet.size; i += 1) fleet.push(i, next);
  return true;
}
```

```ts tests
const file = (n: number) => JSON.stringify({ entries: Array.from({ length: n }, (_, i) => `feature-${i}`) });
test('a good file is used', () => {
  assert.equal(load(['old'], file(60)).length, 60);
  assert.equal(load(['old'], file(200)).length, 200, 'the limit itself is allowed');
});
test('a doubled, empty, cut-off or strange file leaves the last good one in place', () => {
  for (const [name, text] of [['240 entries', file(240)], ['no entries', file(0)], ['a file cut in half', file(60).slice(0, 80)], ['the word null', 'null'], ['a list of the wrong kind', '{"entries": 7}']]) {
    assert.deepEqual(load(['old'], text), ['old'], name);
  }
});
test('a good version reaches every server', () => {
  const fleet = new Fleet(300, () => false);
  assert.equal(rollOut(fleet, 'v2'), true);
  assert.ok(Array.from({ length: 300 }, (_, i) => fleet.version(i)).every((v) => v === 'v2'));
});
test('a version that crashes everything stops at 3 of 300 servers, and is undone', () => {
  const fleet = new Fleet(300, (v) => v === 'v2');
  assert.equal(rollOut(fleet, 'v2'), false);
  assert.ok(fleet.crashedOnce.size <= 3, `${fleet.crashedOnce.size} servers crashed`);
  assert.ok(Array.from({ length: 300 }, (_, i) => i).every((i) => fleet.healthy(i) && fleet.version(i) === 'v1'), 'every server must be back on v1');
});
test('a fault on one server in 20 slips through the first wave and is caught by the second', () => {
  const fleet = new Fleet(300, (v, i) => v === 'v2' && i % 20 === 19);
  assert.equal(rollOut(fleet, 'v2'), false);
  assert.ok(fleet.crashedOnce.size <= 1, `${fleet.crashedOnce.size} servers crashed`);
  assert.ok(Array.from({ length: 300 }, (_, i) => i).every((i) => fleet.version(i) === 'v1'), 'the first wave has to go back as well');
});
test('a server of the first wave that falls ill during the second is noticed', () => {
  const fleet: Fleet = new Fleet(300, (v, i) => v === 'v2' && i === 1 && fleet.version(29) === 'v2');
  assert.equal(rollOut(fleet, 'v2'), false, 'after each wave, check every server that has the new version');
  assert.equal(fleet.version(299), 'v1', 'the third wave must not start');
});
test('a small fleet has a first wave too, and each server gets its own old version back', () => {
  const fleet = new Fleet(50, (v) => v === 'v2');
  fleet.push(0, 'v0'); fleet.push(3, 'v1-fix');
  assert.equal(rollOut(fleet, 'v2'), false);
  assert.ok(fleet.crashedOnce.size <= 1, `${fleet.crashedOnce.size} of 50 servers crashed: 1% is rounded up to one server`);
  assert.deepEqual([0, 1, 2, 3].map((i) => fleet.version(i)), ['v0', 'v1', 'v1', 'v1-fix'], 'versions after the way back');
});
test('servers that ran different versions get them back', () => {
  const fleet = new Fleet(300, (v, i) => v === 'v2' && i === 20);
  fleet.push(3, 'v1-fix');
  rollOut(fleet, 'v2');
  assert.equal(fleet.version(3), 'v1-fix', 'server 3 did not run what server 0 ran');
});
test('text where the list should be is not a list', () => {
  assert.deepEqual(load(['good'], '{"entries": "all of them"}'), ['good']);
  assert.deepEqual(load(['good'], '{"entries": {"length": 3}}'), ['good']);
});
```

```ts solution
function load(current: string[], text: string): string[] {
  try {
    const entries: unknown = JSON.parse(text).entries;
    return Array.isArray(entries) && entries.length > 0 && entries.length <= 200 ? entries : current;
  } catch {
    return current;
  }
}

function rollOut(fleet: Fleet, next: string): boolean {
  const before: string[] = []; // the previous version of every server touched so far
  for (const share of [0.01, 0.1, 1]) {
    const until = Math.ceil(fleet.size * share);
    while (before.length < until) {
      before.push(fleet.version(before.length));
      fleet.push(before.length - 1, next);
    }
    if (!before.every((_, i) => fleet.healthy(i))) {
      before.forEach((version, i) => fleet.push(i, version));
      return false;
    }
  }
  return true;
}
```

```ts wrong | Rolls back only the servers that crashed, and leaves the bad version on the rest
function load(current: string[], text: string): string[] {
  try {
    const entries: unknown = JSON.parse(text).entries;
    return Array.isArray(entries) && entries.length > 0 && entries.length <= 200 ? entries : current;
  } catch { return current; }
}
function rollOut(fleet: Fleet, next: string): boolean {
  let done = 0;
  for (const share of [0.01, 0.1, 1]) {
    const until = Math.ceil(fleet.size * share);
    for (; done < until; done += 1) fleet.push(done, next);
    const bad = Array.from({ length: done }, (_, i) => i).filter((i) => !fleet.healthy(i));
    if (bad.length > 0) { for (const i of bad) fleet.push(i, 'v1'); return false; }
  }
  return true;
}
```

```ts wrong | Checks once at the end, when every server already has the new version
function load(current: string[], text: string): string[] {
  try {
    const entries: unknown = JSON.parse(text).entries;
    return Array.isArray(entries) && entries.length > 0 && entries.length <= 200 ? entries : current;
  } catch { return current; }
}
function rollOut(fleet: Fleet, next: string): boolean {
  const all = Array.from({ length: fleet.size }, (_, i) => i);
  const before = all.map((i) => fleet.version(i));
  for (const share of [0.01, 0.1, 1]) for (const i of all.slice(0, Math.ceil(fleet.size * share))) fleet.push(i, next);
  if (all.every((i) => fleet.healthy(i))) return true;
  all.forEach((i) => fleet.push(i, before[i]));
  return false;
}
```

```ts wrong | Looks only at the servers of the newest wave
function load(current: string[], text: string): string[] {
  try { const e = JSON.parse(text)?.entries; return Array.isArray(e) && e.length >= 1 && e.length <= 200 ? e : current; } catch { return current; }
}
function rollOut(fleet: Fleet, next: string): boolean {
  const before: string[] = [];
  for (const share of [0.01, 0.1, 1]) {
    const from = before.length;
    const until = Math.ceil(fleet.size * share);
    for (let i = from; i < until; i++) { before.push(fleet.version(i)); fleet.push(i, next); }
    for (let i = from; i < until; i++) if (!fleet.healthy(i)) { before.forEach((v, j) => fleet.push(j, v)); return false; }
  }
  return true;
}
```

```ts wrong | Gives every server the old version of server 0
function load(current: string[], text: string): string[] {
  try { const e = JSON.parse(text)?.entries; return Array.isArray(e) && e.length >= 1 && e.length <= 200 ? e : current; } catch { return current; }
}
function rollOut(fleet: Fleet, next: string): boolean {
  const old = fleet.version(0); let done = 0;
  for (const share of [0.01, 0.1, 1]) {
    const until = Math.ceil(fleet.size * share);
    for (; done < until; done++) fleet.push(done, next);
    for (let i = 0; i < done; i++) if (!fleet.healthy(i)) { for (let j = 0; j < done; j++) fleet.push(j, old); return false; }
  }
  return true;
}
```

```ts wrong | Rounds the waves down, so a small fleet gets everything at once
function load(current: string[], text: string): string[] {
  try { const e = JSON.parse(text)?.entries; return Array.isArray(e) && e.length >= 1 && e.length <= 200 ? e : current; } catch { return current; }
}
function rollOut(fleet: Fleet, next: string): boolean {
  const before: string[] = [];
  for (const share of [0.01, 0.1, 1]) {
    const until = Math.floor(fleet.size * share);
    for (let i = before.length; i < until; i++) { before.push(fleet.version(i)); fleet.push(i, next); }
    for (let i = 0; i < before.length; i++) if (!fleet.healthy(i)) { before.forEach((v, j) => fleet.push(j, v)); return false; }
  }
  return true;
}
```

hint: Put the whole body of `load` into a `try`. There are more ways to be broken than you can list, and the answer to all of them is `current`.
hint: Remember the version of each server before you touch it. That list also tells you how many you have touched.
hint: The waves are cumulative: 3, then 30, then 300 of 300 servers.
why: Adding servers would not have helped that day, because every one of them read the same file. The two defenses work on different sides: the server refuses what it cannot use, and the rollout stops what the server did not recognize. A few crashed servers out of 300 fit into any error budget.
