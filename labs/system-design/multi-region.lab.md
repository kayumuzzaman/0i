---
title: Place replicas, route users and plan a failover
minutes: 35
goal: Compute what a cross-region commit costs, build a home-region router that respects residency, and repair a failover plan that would have stalled.
---
The photo app is going to a second continent. Distance now has a price on every write, Ana's data has a home, and someone has to be able to move traffic at three in the morning while the cloud provider is having a bad night.

## code | commit-latency | What one write costs
see: consensus-across

A consensus group commits a write when a **majority** of replicas, the leader included, has stored it. Write `commitMs(leader, replicas)`: the milliseconds the leader waits. `replicas` includes the leader. Then write `userWriteMs(user, leader, replicas)`: the round trip from the user to the leader plus that commit. `rtt(a, b)` gives the round trip between two places.

```ts setup
type Region = 'virginia' | 'ohio' | 'oregon' | 'ireland' | 'tokyo';
const table: Record<string, number> = {
  'ohio virginia': 7, 'oregon virginia': 53, 'ireland virginia': 82, 'tokyo virginia': 163,
  'ohio oregon': 49, 'ireland ohio': 89, 'ohio tokyo': 155,
  'ireland oregon': 106, 'oregon tokyo': 116, 'ireland tokyo': 144,
};
function rtt(a: Region, b: Region): number {
  return a === b ? 0 : table[[a, b].sort().join(' ')];
}
```

```ts starter
function commitMs(leader: Region, replicas: Region[]): number {
  // How many followers must answer before a majority has the write?
  return 0;
}

function userWriteMs(user: Region, leader: Region, replicas: Region[]): number {
  return 0;
}
```

```ts tests
const world: Region[] = ['virginia', 'ireland', 'tokyo'];
test('three replicas: the leader waits for the nearer follower only', () => {
  assert.equal(commitMs('virginia', ['virginia', 'ohio', 'oregon']), 7);
  assert.equal(commitMs('virginia', world), 82);
});
test('moving the leader to Tokyo makes every commit slower', () => {
  assert.equal(commitMs('tokyo', world), 144);
});
test('five replicas need two followers, so more copies can mean more latency', () => {
  assert.equal(commitMs('virginia', ['virginia', 'ohio', 'oregon', 'ireland', 'tokyo']), 53);
});
test('four replicas need three of the four, not two', () => {
  assert.equal(commitMs('virginia', ['virginia', 'ohio', 'oregon', 'ireland']), 53);
});
test('a lone replica waits for nobody', () => {
  assert.equal(commitMs('tokyo', ['tokyo']), 0);
});
test('a user in Tokyo pays to reach Virginia before the commit starts', () => {
  assert.equal(userWriteMs('tokyo', 'virginia', world), 245);
});
```

```ts solution
function commitMs(leader: Region, replicas: Region[]): number {
  const others = replicas.filter((r) => r !== leader).map((r) => rtt(leader, r)).sort((a, b) => a - b);
  const needed = Math.floor(replicas.length / 2);
  return needed === 0 ? 0 : others[needed - 1];
}

function userWriteMs(user: Region, leader: Region, replicas: Region[]): number {
  return rtt(user, leader) + commitMs(leader, replicas);
}
```

```ts wrong | Waits for every follower, not for a majority
function commitMs(leader: Region, replicas: Region[]): number {
  return Math.max(0, ...replicas.map((r) => rtt(leader, r)));
}
function userWriteMs(user: Region, leader: Region, replicas: Region[]): number {
  return rtt(user, leader) + commitMs(leader, replicas);
}
```

```ts wrong | Sorts the round trips as text
function commitMs(leader: Region, replicas: Region[]): number {
  const others = replicas.filter((r) => r !== leader).map((r) => rtt(leader, r)).sort();
  const needed = Math.floor(replicas.length / 2);
  return needed === 0 ? 0 : others[needed - 1];
}
function userWriteMs(user: Region, leader: Region, replicas: Region[]): number {
  return rtt(user, leader) + commitMs(leader, replicas);
}
```

hint: A majority of `n` is `Math.floor(n / 2) + 1`, and the leader already counts as one.
hint: Sort the followers' round trips with `(a, b) => a - b` and take the last one you need.
why: You wait for the slowest member of the fastest majority. With 7 ms neighbors a consensus write is almost free, and with replicas on three continents every write costs most of a hundred milliseconds or more.

## code | home-route | Route to the home region without breaking residency
see: home-region

Each user has a home region and a standby region that holds a copy of their private data. The router below ignores both rules that matter. Finish `route(request, directory, healthy)`:

- a `public-read` is served where the request landed
- `own-data` is served in the user's home region
- if the home region is down, it may be served in the standby, but only if the standby is in the **same jurisdiction** as the home
- otherwise return `null`: unavailable is the correct answer

```ts setup
type Request = { user: string; landedIn: string; kind: 'public-read' | 'own-data' };
type Home = { home: string; standby: string };

const jurisdiction: Record<string, string> = {
  'eu-west': 'eu', 'eu-central': 'eu', 'us-east': 'us', 'us-west': 'us',
};
```

```ts starter
function route(request: Request, directory: Map<string, Home>, healthy: Set<string>): string | null {
  return request.landedIn;
}
```

```ts tests
const directory = new Map<string, Home>([
  ['ana', { home: 'eu-west', standby: 'eu-central' }],
  ['ben', { home: 'us-east', standby: 'us-west' }],
  ['cem', { home: 'eu-central', standby: 'us-east' }],
]);
const all = new Set(['eu-west', 'eu-central', 'us-east', 'us-west']);
const without = (...down: string[]) => new Set([...all].filter((r) => !down.includes(r)));
const own = (user: string, landedIn = 'us-east'): Request => ({ user, landedIn, kind: 'own-data' });

test('public data is read where the request landed, even if home is down', () => {
  assert.equal(route({ user: 'ana', landedIn: 'us-west', kind: 'public-read' }, directory, without('eu-west')), 'us-west');
});
test('Ana traveling in New York is forwarded home', () => {
  assert.equal(route(own('ana'), directory, all), 'eu-west');
});
test('when a home fails, a standby in the same jurisdiction takes over', () => {
  assert.equal(route(own('ana'), directory, without('eu-west')), 'eu-central');
  assert.equal(route(own('ben'), directory, without('us-east')), 'us-west');
});
test('residency outranks availability: European data is never served from the US', () => {
  assert.equal(route(own('cem'), directory, without('eu-central')), null);
});
test('with home and standby both down, the answer is null, not the nearest region', () => {
  assert.equal(route(own('ana'), directory, without('eu-west', 'eu-central')), null);
});
test('a user nobody has heard of gets null, not an error', () => {
  assert.equal(route(own('zoe'), directory, all), null);
});
```

```ts solution
function route(request: Request, directory: Map<string, Home>, healthy: Set<string>): string | null {
  if (request.kind === 'public-read') return request.landedIn;
  const entry = directory.get(request.user);
  if (!entry) return null;
  if (healthy.has(entry.home)) return entry.home;
  const allowed = jurisdiction[entry.standby] === jurisdiction[entry.home];
  return allowed && healthy.has(entry.standby) ? entry.standby : null;
}
```

```ts wrong | Fails over to any healthy standby and forgets residency
function route(request: Request, directory: Map<string, Home>, healthy: Set<string>): string | null {
  if (request.kind === 'public-read') return request.landedIn;
  const entry = directory.get(request.user);
  if (!entry) return null;
  if (healthy.has(entry.home)) return entry.home;
  return healthy.has(entry.standby) ? entry.standby : null;
}
```

```ts wrong | Serves private data wherever the request landed when home is down
function route(request: Request, directory: Map<string, Home>, healthy: Set<string>): string | null {
  if (request.kind === 'public-read') return request.landedIn;
  const home = directory.get(request.user)?.home ?? request.landedIn;
  return healthy.has(home) ? home : request.landedIn;
}
```

hint: Handle public reads first and return early.
hint: Compare `jurisdiction[standby]` with `jurisdiction[home]` before you look at health.
why: The pattern keeps each region independent of the others, but it gives no protection from a region's own failure unless a current copy exists somewhere it is allowed to be. Writing down "unavailable" for that case is a design decision, and it is better than a quiet transfer.

## number | survivors | Size the survivors
see: capacity

The app runs in **three** regions, each able to serve 9,000 requests per second. Peak traffic is 16,200 requests per second in total, spread evenly. One region is lost.

field: Load on each region before the loss || 60 || 1% || % of capacity
field: Load on each survivor after the loss || 90 || 1% || % of capacity
field: Highest total peak that two survivors could carry at 100% || 18000 || 0 || requests/s

hint: Divide the total by the number of regions that are serving, then by one region's capacity.
why: With N regions, each must normally run below (N − 1) / N of its capacity. At 90% the survivors have almost nothing left for cold caches and retries, so treat the formula as a ceiling, not a target.

## text | static-plan | Repair the failover plan
see: planes

This runbook is for losing `eu-west`. It would stall: some steps ask a control plane to create or change something at the worst possible moment, and one lets a machine make a decision that can lose data.

Edit the JSON so that the failover is **statically stable**. Each step has a `when` (`before` the incident or `during` it), an `action`, and `by` (`automatic` or `human`). The actions you may use are `run-standby-servers`, `launch-servers`, `health-checked-routing`, `edit-dns-records`, `shift-traffic-on-health-check`, `promote-database` and `fence-old-primary`.

```json starter
[
  { "when": "during", "action": "launch-servers", "by": "automatic" },
  { "when": "during", "action": "edit-dns-records", "by": "human" },
  { "when": "during", "action": "promote-database", "by": "automatic" }
]
```

```ts tests
type Step = { when: string; action: string; by: string };
const steps = JSON.parse(answer) as Step[];
const at = (when: string, action: string) => steps.findIndex((s) => s.when === when && s.action === action);

test('nothing is launched or edited during the incident', () => {
  const bad = steps.filter((s) => s.when === 'during' && ['launch-servers', 'edit-dns-records'].includes(s.action));
  assert.equal(bad.length, 0, 'these call a control plane that may be impaired: ' + bad.map((s) => s.action).join(', '));
});
test('standby servers and health-checked routing are in place beforehand', () => {
  assert.ok(at('before', 'run-standby-servers') >= 0, 'servers in the second region must already be running');
  assert.ok(at('before', 'health-checked-routing') >= 0, 'both regions must already be in routing, with health checks');
});
test('traffic moves by itself when health checks fail', () => {
  const step = steps[at('during', 'shift-traffic-on-health-check')];
  assert.ok(step && step.by === 'automatic', 'routing away from a dead region can and should be automatic');
});
test('a person decides to promote the database', () => {
  const step = steps[at('during', 'promote-database')];
  assert.ok(step && step.by === 'human', 'promotion can discard writes and is hard to undo');
});
test('the old primary is fenced before the standby is promoted', () => {
  const fence = at('during', 'fence-old-primary');
  assert.ok(fence >= 0 && fence < at('during', 'promote-database'), 'a primary that is still alive would keep accepting writes and the two would diverge');
});
```

```json solution
[
  { "when": "before", "action": "run-standby-servers", "by": "human" },
  { "when": "before", "action": "health-checked-routing", "by": "human" },
  { "when": "during", "action": "shift-traffic-on-health-check", "by": "automatic" },
  { "when": "during", "action": "fence-old-primary", "by": "human" },
  { "when": "during", "action": "promote-database", "by": "human" }
]
```

```json wrong | Keeps scaling up as part of the recovery
[
  { "when": "before", "action": "run-standby-servers", "by": "human" },
  { "when": "before", "action": "health-checked-routing", "by": "human" },
  { "when": "during", "action": "shift-traffic-on-health-check", "by": "automatic" },
  { "when": "during", "action": "launch-servers", "by": "automatic" },
  { "when": "during", "action": "fence-old-primary", "by": "human" },
  { "when": "during", "action": "promote-database", "by": "human" }
]
```

```json wrong | Promotes first and never fences the old primary
[
  { "when": "before", "action": "run-standby-servers", "by": "human" },
  { "when": "before", "action": "health-checked-routing", "by": "human" },
  { "when": "during", "action": "shift-traffic-on-health-check", "by": "automatic" },
  { "when": "during", "action": "promote-database", "by": "human" }
]
```

hint: Move the work to `before`: what already runs needs nothing from a control plane.
hint: Order matters for the database: stop the old primary from writing, then promote.
why: A statically stable plan costs money every day, because idle servers are running. It is what still works when the launch API is queued behind every other customer of the failed region.
