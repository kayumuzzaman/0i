---
title: Make four services talk to each other properly
minutes: 40
goal: Catch a breaking change in the provider's build, balance gRPC over every ready pod, repair a policy that lets anyone in, and pass the deadline and the trace along.
---
The web front end calls the feed service, and the feed service calls others. Each task is one line of the chapter's opening table that the photo app got wrong: contracts, balancing, security, and the time that is left.

## code | contract | Catch the breaking change before it is deployed
see: contracts

The feed team renamed `caption` to `title` and deployed. Every caller failed at once. Write the check that belongs in their build.

Each contract lists what one consumer really reads, as a path and a type. `photos[].id` means the field `id` of every item in the list `photos`. Write `broken(contracts, response)`. It returns `"consumer: path"` for each need that the response does not meet, in any order. Fields that nobody asked for are fine.

```ts setup
type Kind = 'string' | 'number' | 'boolean' | 'list';
interface Contract { consumer: string; needs: Record<string, Kind> }
```

```ts starter
function broken(contracts: Contract[], response: any): string[] {
  return [];
}
```

```ts tests
const contracts: Contract[] = [
  { consumer: 'web', needs: { 'photos[].id': 'number', 'photos[].caption': 'string', 'photos[].owner.name': 'string', next: 'string' } },
  { consumer: 'digest', needs: { photos: 'list', 'photos[].id': 'number' } },
];
const photo = (extra: object) => ({ id: 871, owner: { name: 'Ana' }, ...extra });
const page = (...photos: object[]) => ({ photos, next: 'p2' });
test('a response that meets every need is fine, and an added field too', () => {
  assert.deepEqual(broken(contracts, page(photo({ caption: 'Sunrise' }), photo({ caption: 'Boats', likes: 3 }))), []);
});
test('the rename breaks web, and leaves the digest alone', () => {
  assert.deepEqual(broken(contracts, page(photo({ title: 'Sunrise' }))), ['web: photos[].caption']);
});
test('sending both names for a while breaks nobody', () => {
  assert.deepEqual(broken(contracts, page(photo({ title: 'Sunrise', caption: 'Sunrise' }))), []);
});
test('one bad item in the list is enough, and it is named once', () => {
  assert.deepEqual(broken(contracts, page(photo({ caption: 'ok' }), photo({}), photo({}))), ['web: photos[].caption']);
});
test('a change of type is a break', () => {
  assert.deepEqual(broken(contracts, page({ ...photo({ caption: 'ok' }), id: '871' })).sort(), ['digest: photos[].id', 'web: photos[].id']);
});
test('a missing object on the way is a break, not a crash', () => {
  assert.deepEqual(broken(contracts, page({ id: 1, caption: 'ok' })), ['web: photos[].owner.name']);
  assert.ok(broken(contracts, {}).includes('digest: photos'), 'the list itself is missing');
});
```

```ts solution
function valuesAt(value: any, path: string): any[] {
  let values = [value];
  for (const part of path.split('.')) {
    const name = part.replace('[]', '');
    values = values.map((v) => v?.[name]);
    if (part.endsWith('[]')) values = values.flatMap((v) => (Array.isArray(v) ? v : [undefined]));
  }
  return values;
}
function broken(contracts: Contract[], response: any): string[] {
  const fits = (v: any, kind: Kind) => (kind === 'list' ? Array.isArray(v) : typeof v === kind);
  return contracts.flatMap((c) => Object.entries(c.needs)
    .filter(([path, kind]) => !valuesAt(response, path).every((v) => fits(v, kind)))
    .map(([path]) => `${c.consumer}: ${path}`));
}
```

```ts wrong | Checks only the first item of a list
function broken(contracts: Contract[], response: any): string[] {
  const at = (path: string) => path.split('.').reduce((v: any, p) => (p.endsWith('[]') ? v?.[p.slice(0, -2)]?.[0] : v?.[p]), response);
  return contracts.flatMap((c) => Object.entries(c.needs)
    .filter(([path, kind]) => (kind === 'list' ? !Array.isArray(at(path)) : typeof at(path) !== kind))
    .map(([path]) => `${c.consumer}: ${path}`));
}
```

```ts wrong | Checks that a field exists and ignores its type
function broken(contracts: Contract[], response: any): string[] {
  const at = (path: string) => path.split('.').reduce((vs: any[], p) => {
    const next = vs.map((v) => v?.[p.replace('[]', '')]);
    return p.endsWith('[]') ? next.flatMap((v) => v ?? [undefined]) : next;
  }, [response]);
  return contracts.flatMap((c) => Object.keys(c.needs).filter((path) => at(path).some((v) => v === undefined)).map((path) => `${c.consumer}: ${path}`));
}
```

hint: Follow the path one part at a time and carry a list of values. A part that ends in `[]` replaces each value by the items of its list.
hint: `value?.[name]` gives `undefined` when something on the way is missing.
why: The provider's own tests all passed, because the provider had renamed the field there too. A contract holds what callers rely on, so the failure moves from their production into the provider's build. The safe rename is in your tests as well: send both names until the last caller has moved.

## code | channel | Balance gRPC over every ready pod
see: pitfalls

After the move to gRPC, one feed pod is at 90% CPU and the others are idle. The starter shows why: a connection through the Service's virtual address gets one pod, and every request then uses that connection.

Write the client-side balancer. `update(ips)` is called with the full list of ready pods whenever it changes. `send(now)` sends one request and lets an error through to the caller.

- Spread requests evenly over the ready pods. Open one connection for each pod with `cluster.connect(ip)` and keep it.
- Send nothing to a pod that has left the list.
- After three failures in a row, rest a pod for 30,000 ms. If every pod is resting, use them anyway.

```ts setup
interface Connection { ip: string; request(): void }                        // throws if the pod fails
class Cluster {
  served = new Map<string, number>(); connects = 0; failing = new Set<string>();
  constructor(public pods: string[]) {}
  connect(ip?: string): Connection {
    this.connects += 1;
    const pod = ip ?? this.pods[0];                                         // no address: the kernel picks a pod, once
    return { ip: pod, request: () => {
      this.served.set(pod, (this.served.get(pod) ?? 0) + 1);
      if (this.failing.has(pod)) throw new Error(`${pod} is unavailable`);
    } };
  }
}
```

```ts starter
class FeedClient {
  private connection: Connection;
  constructor(private cluster: Cluster) { this.connection = cluster.connect(); }

  update(ips: string[]): void {}

  send(now: number): void { this.connection.request(); }
}
```

```ts tests
function start(...pods: string[]) {
  const cluster = new Cluster(pods);
  const client = new FeedClient(cluster);
  client.update(pods);
  const send = (n: number, now = 0) => {
    cluster.served.clear();
    let errors = 0;
    for (let i = 0; i < n; i += 1) try { client.send(now); } catch { errors += 1; }
    return { errors, on: (ip: string) => cluster.served.get(ip) ?? 0 };
  };
  return { cluster, client, send };
}
test('600 requests are spread over all three pods', () => {
  const r = start('p1', 'p2', 'p3').send(600);
  for (const ip of ['p1', 'p2', 'p3']) assert.close(r.on(ip), 200, 60, `requests on ${ip}`);
});
test('connections are kept, not opened for every request', () => {
  const s = start('p1', 'p2', 'p3');
  s.send(600);
  assert.ok(s.cluster.connects <= 4, `${s.cluster.connects} connections for three pods`);
});
test('a pod added by autoscaling gets its share', () => {
  const s = start('p1', 'p2');
  s.send(50);
  s.client.update(['p1', 'p2', 'p3']);
  assert.close(s.send(600).on('p3'), 200, 60, 'requests on the new pod');
});
test('a pod that has left the list gets nothing', () => {
  const s = start('p1', 'p2', 'p3');
  s.send(50);
  s.client.update(['p2', 'p3']);
  assert.equal(s.send(100).on('p1'), 0, 'requests on the removed pod');
});
test('a pod that refuses everything costs three errors and then rests for 30 seconds', () => {
  const s = start('p1', 'p2', 'p3');
  s.cluster.failing.add('p2');
  assert.equal(s.send(300, 0).errors, 3, 'errors that callers saw');
  assert.equal(s.send(300, 29_000).on('p2'), 0, 'requests after 29 s');
  s.cluster.failing.clear();
  assert.ok(s.send(300, 30_000).on('p2') > 50, 'after 30 s the pod should get traffic again');
});
test('when every pod is failing, requests still go out', () => {
  const s = start('p1', 'p2');
  s.cluster.failing.add('p1').add('p2');
  s.send(50, 0);
  const r = s.send(50, 1000);
  assert.equal(r.on('p1') + r.on('p2'), 50, 'requests sent while every pod is resting');
});
test('failures that are not in a row do not rest a pod', () => {
  const s = start('p1');
  for (let i = 0; i < 5; i += 1) {
    s.cluster.failing.add('p1'); s.send(1);
    s.cluster.failing.delete('p1'); s.send(1);
  }
  s.client.update(['p1', 'p2']);
  assert.ok(s.send(100).on('p1') > 20, 'p1 never failed twice in a row, and it is resting');
});
```

```ts solution
class FeedClient {
  private pods = new Map<string, { connection: Connection; failures: number; restUntil: number }>();
  private turn = 0;
  constructor(private cluster: Cluster) {}

  update(ips: string[]): void {
    for (const ip of ips) if (!this.pods.has(ip)) this.pods.set(ip, { connection: this.cluster.connect(ip), failures: 0, restUntil: 0 });
    for (const ip of [...this.pods.keys()]) if (!ips.includes(ip)) this.pods.delete(ip);
  }

  send(now: number): void {
    const all = [...this.pods.values()];
    const awake = all.filter((p) => p.restUntil <= now);
    const pool = awake.length > 0 ? awake : all;
    const pod = pool[this.turn++ % pool.length];
    try {
      pod.connection.request();
      pod.failures = 0;
    } catch (error) {
      pod.failures += 1;
      if (pod.failures >= 3) pod.restUntil = now + 30_000;
      throw error;
    }
  }
}
```

```ts wrong | Balances well, but rests every pod at once and cuts itself off
class FeedClient {
  private pods = new Map<string, { connection: Connection; failures: number; restUntil: number }>(); private turn = 0;
  constructor(private cluster: Cluster) {}
  update(ips: string[]): void {
    for (const ip of ips) if (!this.pods.has(ip)) this.pods.set(ip, { connection: this.cluster.connect(ip), failures: 0, restUntil: 0 });
    for (const ip of [...this.pods.keys()]) if (!ips.includes(ip)) this.pods.delete(ip);
  }
  send(now: number): void {
    const pool = [...this.pods.values()].filter((p) => p.restUntil <= now);
    if (pool.length === 0) throw new Error('no healthy pod');
    const pod = pool[this.turn++ % pool.length];
    try { pod.connection.request(); pod.failures = 0; } catch (e) { pod.failures += 1; if (pod.failures >= 3) pod.restUntil = now + 30_000; throw e; }
  }
}
```

```ts wrong | Opens a connection for every request and never notices a failing pod
class FeedClient {
  private ips: string[] = []; private turn = 0;
  constructor(private cluster: Cluster) {}
  update(ips: string[]): void { this.ips = ips; }
  send(now: number): void { this.cluster.connect(this.ips[this.turn++ % this.ips.length]).request(); }
}
```

hint: Keep a `Map` from address to its connection, its failures in a row, and the time until which it rests. `update` adds what is new and deletes what is gone.
hint: In `send`, filter out the resting pods. If nothing is left, use the full list. Then take turns.
why: The kernel balances connections, and gRPC opens one connection and keeps it for hours, so balancing has to move up to the requests. The last rule looks odd until the day your client's own network breaks. Then every pod seems dead, and a client that has rested them all cannot notice the recovery.

## text | policy | Repair a policy that lets anyone in
see: mtls

This Istio policy should allow exactly two things on pods labeled `app: feed`:

- the web front end, `cluster.local/ns/web/sa/web-frontend`, may `GET` any path under `/feed/`,
- the digest job, `cluster.local/ns/jobs/sa/weekly-digest`, may `GET` the single path `/feed/top`.

A review found that any service can read any feed, and that the web front end can delete things. Repair it. The policy is written as JSON, which Kubernetes accepts as well as YAML. A call is allowed if one item of `rules` matches it, and an item matches if its `from` *and* its `to` both match. A missing `from` or `to` matches everything.

```json starter
{
  "apiVersion": "security.istio.io/v1",
  "kind": "AuthorizationPolicy",
  "metadata": { "name": "feed-callers", "namespace": "social" },
  "spec": {
    "selector": { "matchLabels": { "app": "feed" } },
    "action": "ALLOW",
    "rules": [
      { "from": [{ "source": { "principals": ["cluster.local/ns/web/sa/web-frontend"] } }] },
      { "to": [{ "operation": { "methods": ["GET"], "paths": ["/feed/*"] } }] }
    ]
  }
}
```

```ts tests
const policy = JSON.parse(answer);
const hit = (patterns: string[] | undefined, value: string) => !patterns
  || patterns.some((p) => (p === '*' ? value !== '' : p.endsWith('*') ? value.startsWith(p.slice(0, -1)) : p.startsWith('*') ? value.endsWith(p.slice(1)) : p === value));
const allowed = (who: string, method: string, path: string) => (policy.spec.rules ?? []).some((r: any) =>
  (!r.from || r.from.some((f: any) => hit(f.source?.principals, who)))
  && (!r.to || r.to.some((t: any) => hit(t.operation?.methods, method) && hit(t.operation?.paths, path))));
const web = 'cluster.local/ns/web/sa/web-frontend';
const digest = 'cluster.local/ns/jobs/sa/weekly-digest';
test('it is still an ALLOW policy for the pods labeled app: feed', () => {
  assert.equal(policy.kind, 'AuthorizationPolicy');
  assert.equal(policy.spec.action ?? 'ALLOW', 'ALLOW');
  assert.deepEqual(policy.spec.selector?.matchLabels, { app: 'feed' });
});
test('the web front end reads feeds', () => { assert.ok(allowed(web, 'GET', '/feed/42')); });
test('the web front end can do nothing else', () => {
  assert.ok(!allowed(web, 'DELETE', '/feed/42'), 'DELETE /feed/42 is allowed');
  assert.ok(!allowed(web, 'GET', '/admin/flush'), 'GET /admin/flush is allowed');
});
test('no other service gets in, and neither does a caller with no identity', () => {
  assert.ok(!allowed('cluster.local/ns/billing/sa/billing', 'GET', '/feed/42'), 'billing can read feeds');
  assert.ok(!allowed('cluster.local/ns/web/sa/web-frontend-debug', 'GET', '/feed/42'), 'a similar name can read feeds');
  assert.ok(!allowed('', 'GET', '/feed/42'), 'a caller without a certificate can read feeds');
});
test('the digest job reads the top feed and nothing more', () => {
  assert.ok(allowed(digest, 'GET', '/feed/top'), 'GET /feed/top is refused');
  assert.ok(!allowed(digest, 'GET', '/feed/42'), 'the digest job can read the feed of any user');
  assert.ok(!allowed(digest, 'GET', '/feed/top/drafts'), 'GET /feed/top/drafts is allowed: a star at the end opens everything that starts like /feed/top');
  assert.ok(!allowed(digest, 'DELETE', '/feed/top'), 'DELETE /feed/top is allowed');
});
```

```json solution
{
  "apiVersion": "security.istio.io/v1",
  "kind": "AuthorizationPolicy",
  "metadata": { "name": "feed-callers", "namespace": "social" },
  "spec": {
    "selector": { "matchLabels": { "app": "feed" } },
    "action": "ALLOW",
    "rules": [
      {
        "from": [{ "source": { "principals": ["cluster.local/ns/web/sa/web-frontend"] } }],
        "to": [{ "operation": { "methods": ["GET"], "paths": ["/feed/*"] } }]
      },
      {
        "from": [{ "source": { "principals": ["cluster.local/ns/jobs/sa/weekly-digest"] } }],
        "to": [{ "operation": { "methods": ["GET"], "paths": ["/feed/top"] } }]
      }
    ]
  }
}
```

```json wrong | Puts both callers in one rule, so the digest job can read every feed
{
  "kind": "AuthorizationPolicy",
  "spec": {
    "selector": { "matchLabels": { "app": "feed" } }, "action": "ALLOW",
    "rules": [{
      "from": [{ "source": { "principals": ["cluster.local/ns/web/sa/web-frontend", "cluster.local/ns/jobs/sa/weekly-digest"] } }],
      "to": [{ "operation": { "methods": ["GET"], "paths": ["/feed/*"] } }]
    }]
  }
}
```

```json wrong | Ends the single path in a star
{ "apiVersion": "security.istio.io/v1", "kind": "AuthorizationPolicy", "metadata": { "name": "feed-callers", "namespace": "social" },
  "spec": { "selector": { "matchLabels": { "app": "feed" } }, "action": "ALLOW", "rules": [
    { "from": [{ "source": { "principals": ["cluster.local/ns/web/sa/web-frontend"] } }], "to": [{ "operation": { "methods": ["GET"], "paths": ["/feed/*"] } }] },
    { "from": [{ "source": { "principals": ["cluster.local/ns/jobs/sa/weekly-digest"] } }], "to": [{ "operation": { "methods": ["GET"], "paths": ["/feed/top*"] } }] } ] } }
```

hint: The starter has two items in `rules`. One says who and the other says what, and matching either of them is enough.
hint: Put `from` and `to` in the same item, and give each caller an item of its own.
why: In YAML this mistake is one extra dash in front of `to`, and the policy still looks right in a review. A policy needs tests like any other code, and the useful ones are the calls that must be refused. It also says nothing about users: the feed service still has to check the user's token.

## code | context | Pass the deadline and the trace along
see: contracts

Write `feedPage(incoming, clock, call)` for the feed service. It asks `photos`, which it needs, and then `tags`, which are optional.

`incoming.headers` holds `traceparent`, `authorization`, and `x-timeout-ms`: the time that was left when the request arrived, which is the moment `feedPage` starts. `call(service, headers)` is a call to another service. It takes time on the clock.

- Every call carries `traceparent` and `authorization` as received, and in `x-timeout-ms` what is left *now*.
- Before each call, look at the time left. With none left, do not call `photos`: throw `deadline exceeded`.
- Tags take about 100 ms. With less than that left, skip them and return `tags: null`.

```ts setup
type Headers = Record<string, string>;
type Call = (service: 'photos' | 'tags', headers: Headers) => string[];
interface Clock { now(): number }
interface Page { photos: string[]; tags: string[] | null }
```

```ts starter
function feedPage(incoming: { headers: Headers }, clock: Clock, call: Call): Page {
  const headers = { 'x-timeout-ms': '1000' };
  return { photos: call('photos', headers), tags: call('tags', headers) };
}
```

```ts tests
function run(timeLeft: number, photosTake: number) {
  const clock = fakeClock(5_000);
  const calls: { service: string; headers: Headers }[] = [];
  const headers: Headers = { traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01', authorization: 'Bearer ana', 'x-timeout-ms': String(timeLeft) };
  const call: Call = (service, sent) => { calls.push({ service, headers: { ...sent } }); clock.tick(service === 'photos' ? photosTake : 100); return [service]; };
  return { calls, page: () => feedPage({ headers }, clock, call), headers };
}
test('both calls carry the trace and the token of the user', () => {
  const r = run(800, 50);
  assert.deepEqual(r.page(), { photos: ['photos'], tags: ['tags'] });
  assert.equal(r.calls.length, 2);
  for (const c of r.calls) {
    assert.equal(c.headers.traceparent, r.headers.traceparent, `traceparent sent to ${c.service}`);
    assert.equal(c.headers.authorization, 'Bearer ana', `authorization sent to ${c.service}`);
  }
});
test('each call is told what is left at that moment', () => {
  const r = run(800, 300);
  r.page();
  assert.deepEqual(r.calls.map((c) => Number(c.headers['x-timeout-ms'])), [800, 500]);
});
test('tags are skipped when they cannot finish in time', () => {
  const r = run(800, 701);
  assert.deepEqual(r.page(), { photos: ['photos'], tags: null });
  assert.equal(r.calls.length, 1, 'calls made');
});
test('with exactly 100 ms left, tags are still fetched', () => {
  assert.deepEqual(run(800, 700).page().tags, ['tags']);
});
test('a request that arrives with no time left starts no work', () => {
  const r = run(0, 50);
  assert.throws(() => r.page(), /deadline exceeded/);
  assert.equal(r.calls.length, 0, 'calls made for a user who has gone');
});
```

```ts solution
function feedPage(incoming: { headers: Headers }, clock: Clock, call: Call): Page {
  const { traceparent, authorization } = incoming.headers;
  const deadline = clock.now() + Number(incoming.headers['x-timeout-ms']);
  const left = () => deadline - clock.now();
  const send = (service: 'photos' | 'tags') => call(service, { traceparent, authorization, 'x-timeout-ms': String(left()) });
  if (left() <= 0) throw new Error('deadline exceeded');
  const photos = send('photos');
  return { photos, tags: left() >= 100 ? send('tags') : null };
}
```

```ts wrong | Copies the header it received, so the second service thinks it has more time than there is
function feedPage(incoming: { headers: Headers }, clock: Clock, call: Call): Page {
  const deadline = clock.now() + Number(incoming.headers['x-timeout-ms']);
  if (deadline <= clock.now()) throw new Error('deadline exceeded');
  const photos = call('photos', incoming.headers);
  return { photos, tags: deadline - clock.now() >= 100 ? call('tags', incoming.headers) : null };
}
```

```ts wrong | Passes the deadline and forgets the trace and the user
function feedPage(incoming: { headers: Headers }, clock: Clock, call: Call): Page {
  const deadline = clock.now() + Number(incoming.headers['x-timeout-ms']);
  const headers = () => ({ 'x-timeout-ms': String(deadline - clock.now()) });
  if (deadline <= clock.now()) throw new Error('deadline exceeded');
  const photos = call('photos', headers());
  return { photos, tags: deadline - clock.now() >= 100 ? call('tags', headers()) : null };
}
```

hint: Work out the deadline once, as a time on your own clock: now plus the time that was left.
hint: Build the headers again for every call. The time left is different each time.
why: No mesh can do this for you, because only the application knows which outgoing call belongs to which incoming request. gRPC passes deadlines along by itself. Over plain HTTP, one service that forgets the header ends both the trace and the deadline for everything behind it.
