---
title: Keep a load balancer honest
minutes: 40
goal: Write the choice, the health check and the address lookup of a layer 7 balancer, then repair the NGINX file that should do all three.
---
The photo app has a layer 7 balancer in front of its servers. Four things go wrong with it in one week: the slowest requests are far too slow, one broken server swallows most of the traffic, a client gets round the rate limit, and connections fail while every machine looks idle.

You will fix them in that order. The small simulators given here stand in for the servers, so every run gives the same numbers.

## code | two-choices | Pick the less busy of two
see: algorithms

Write `pick(servers, load, random)`. It returns the number of a server, from 0 to `servers - 1`. Choose two servers at random, ask how busy each one is, and return the less busy one.

- `load(i)` gives the number of requests in progress on server `i`. In a real fleet each call is a stale, partial answer, so ask for **at most two** per request.
- `random()` gives a number from 0 up to 1.

The given `simulate` runs 20 servers at 80% utilization, as the chapter does, and returns the average and the 99th percentile response time.

```ts setup
type Pick = (servers: number, load: (i: number) => number, random: () => number) => number;

function simulate(pick: Pick, requests = 60000) {
  const servers = 20;
  const random = seeded(11);
  const queues: number[][] = Array.from({ length: servers }, () => []); // finish times
  const times: number[] = [];
  let now = 0;
  let asked = 0;
  for (let r = 0; r < requests; r += 1) {
    now += -Math.log(1 - random()) / (servers * 0.8);
    const load = (i: number) => {
      asked += 1;
      const q = queues[i];
      while (q.length && q[0] <= now) q.shift();
      return q.length;
    };
    const chosen = pick(servers, load, random);
    const q = queues[chosen];
    if (!q) throw new Error(`pick returned ${chosen}, and the servers are 0 to ${servers - 1}`);
    while (q.length && q[0] <= now) q.shift();
    const start = q.length ? q[q.length - 1] : now;
    const finish = start - Math.log(1 - random());
    q.push(finish);
    times.push(finish - now);
  }
  times.sort((a, b) => a - b);
  return {
    average: times.reduce((s, t) => s + t, 0) / requests,
    p99: times[Math.floor(requests * 0.99)],
    askedPerRequest: asked / requests,
  };
}
```

```ts starter
function pick(servers: number, load: (i: number) => number, random: () => number): number {
  // This is the "random" row of the chapter's chart.
  return Math.floor(random() * servers);
}

console.log(simulate(pick));
```

```ts tests
test('the slowest 1 in 100 requests take less than 10 service times', () => {
  const { p99 } = simulate(pick);
  assert.ok(p99 < 10, `the 99th percentile is ${p99.toFixed(1)}; random gives about 23 and two choices about 8`);
});
test('it asks at most two servers how busy they are', () => {
  const { askedPerRequest } = simulate(pick, 5000);
  assert.ok(askedPerRequest <= 2, `it asked ${askedPerRequest.toFixed(1)} servers for every request`);
});
test('of the two it looked at, it returns the less busy one', () => {
  const random = seeded(3);
  for (let round = 0; round < 200; round += 1) {
    const loads = Array.from({ length: 8 }, () => Math.floor(random() * 50));
    const seen: number[] = [];
    const chosen = pick(8, (i) => { seen.push(i); return loads[i]; }, random);
    assert.ok(seen.length > 0, 'it never asked how busy a server is');
    assert.equal(loads[chosen], Math.min(...seen.map((i) => loads[i])), 'load of the chosen server');
  }
});
test('every server can be chosen', () => {
  const random = seeded(5);
  const chosen = new Set(Array.from({ length: 2000 }, () => pick(6, () => 1, random)));
  assert.deepEqual([...chosen].sort(), [0, 1, 2, 3, 4, 5]);
});
```

```ts solution
function pick(servers: number, load: (i: number) => number, random: () => number): number {
  const a = Math.floor(random() * servers);
  const b = Math.floor(random() * servers);
  return load(a) <= load(b) ? a : b;
}
```

```ts wrong | Scans the whole fleet for the least busy server
function pick(servers: number, load: (i: number) => number, random: () => number): number {
  let best = 0;
  let least = load(0);
  for (let i = 1; i < servers; i += 1) { const l = load(i); if (l < least) { least = l; best = i; } }
  return best;
}
```

```ts wrong | Compares the two and keeps the busier one
function pick(servers: number, load: (i: number) => number, random: () => number): number {
  const a = Math.floor(random() * servers);
  const b = Math.floor(random() * servers);
  return load(a) > load(b) ? a : b;
}
```

hint: `Math.floor(random() * servers)` gives one server number. Call it twice.
hint: It does no harm if both draws land on the same server now and then.
why: One comparison cuts the slowest requests to about a third. Asking all twenty would do a little better here, but in a real system many balancers ask at once, all see the same emptiest server and overload it together. Two random candidates avoid that herd.

## code | black-hole | Throw out the server that fails fast
see: health

A server that returns errors in 1 ms always has the fewest requests in progress, so least connections keeps choosing it. The given `night` function runs ten servers for a minute with `photo-3` broken in exactly this way.

Write the passive health check `Ejector`:

- `record(server, ok, now)` is called after every response. Five failures **in a row** take the server out for 30,000 ms. Any success sets its count back to zero.
- `candidates(now)` returns the names that may receive traffic, in the original order. A server whose 30 seconds are over is back, with a clean record.
- If **fewer than half** of all servers are left, return every server. The health data is then more likely to be wrong than the fleet.

```ts setup
interface HealthCheck {
  record(server: string, ok: boolean, now: number): void;
  candidates(now: number): string[];
}
const FLEET = Array.from({ length: 10 }, (_, i) => `photo-${i}`);

/** One request every 2 ms, least connections. photo-3 fails in 1 ms, the others answer in 100 ms. */
function night(check: HealthCheck) {
  const active = new Map(FLEET.map((s) => [s, 0]));
  const pending: { at: number; server: string }[] = [];
  let failed = 0;
  let total = 0;
  for (let now = 0; now < 60000; now += 1) {
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      const { at, server } = pending[i];
      if (at > now) continue;
      pending.splice(i, 1);
      active.set(server, active.get(server)! - 1);
      if (server === 'photo-3') failed += 1;
      check.record(server, server !== 'photo-3', now);
    }
    if (now % 2) continue;
    const allowed = check.candidates(now);
    if (!allowed.length) throw new Error('candidates returned no server at all');
    const server = allowed.reduce((a, b) => (active.get(b)! < active.get(a)! ? b : a));
    active.set(server, active.get(server)! + 1);
    pending.push({ at: now + (server === 'photo-3' ? 1 : 100), server });
    total += 1;
  }
  return failed / total;
}
```

```ts starter
class Ejector implements HealthCheck {
  constructor(private servers: string[]) {}

  record(server: string, ok: boolean, now: number): void {
    // Count failures in a row. At five, note until when the server is out.
  }

  candidates(now: number): string[] {
    return this.servers;
  }
}

console.log('share of requests that fail:', night(new Ejector(FLEET)));
```

```ts tests
const fail = (e: Ejector, server: string, times: number, now = 0) => { for (let i = 0; i < times; i += 1) e.record(server, false, now); };
const without = (...out: string[]) => FLEET.filter((s) => !out.includes(s));

test('the broken server no longer absorbs the traffic', () => {
  const share = night(new Ejector(FLEET));
  assert.ok(share < 0.01, `${(share * 100).toFixed(1)}% of all requests still failed`);
});
test('four failures are not enough, the fifth takes the server out', () => {
  const e = new Ejector(FLEET);
  fail(e, 'photo-1', 4);
  assert.deepEqual(e.candidates(0), FLEET, 'after four failures');
  fail(e, 'photo-1', 1);
  assert.deepEqual(e.candidates(0), without('photo-1'), 'after five failures');
});
test('a success in between starts the count again', () => {
  const e = new Ejector(FLEET);
  for (let i = 0; i < 20; i += 1) e.record('photo-1', i % 4 === 0, i);
  assert.deepEqual(e.candidates(20), FLEET, 'a server that fails now and then is not dead');
});
test('after 30 seconds the server gets another chance, with a clean record', () => {
  const e = new Ejector(FLEET);
  fail(e, 'photo-1', 5, 1000);
  assert.deepEqual(e.candidates(30999), without('photo-1'), 'one millisecond too early');
  assert.deepEqual(e.candidates(31000), FLEET, 'when the 30 seconds are over');
  e.record('photo-1', false, 31001);
  assert.deepEqual(e.candidates(31002), FLEET, 'one new failure is not five');
});
test('with exactly half of the servers left, the sick ones stay out', () => {
  const e = new Ejector(FLEET);
  for (const s of FLEET.slice(0, 5)) fail(e, s, 5);
  assert.deepEqual(e.candidates(0), FLEET.slice(5));
});
test('with fewer than half left, it fails open and uses every server', () => {
  const e = new Ejector(FLEET);
  for (const s of FLEET.slice(0, 6)) fail(e, s, 5);
  assert.deepEqual(e.candidates(0), FLEET, 'four servers would now carry the load of ten');
});
```

```ts solution
class Ejector implements HealthCheck {
  private failures = new Map<string, number>();
  private outUntil = new Map<string, number>();

  constructor(private servers: string[]) {}

  record(server: string, ok: boolean, now: number): void {
    const count = ok ? 0 : (this.failures.get(server) ?? 0) + 1;
    if (count >= 5) {
      this.outUntil.set(server, now + 30000);
      this.failures.set(server, 0);
    } else {
      this.failures.set(server, count);
    }
  }

  candidates(now: number): string[] {
    const healthy = this.servers.filter((s) => (this.outUntil.get(s) ?? 0) <= now);
    return healthy.length < this.servers.length / 2 ? this.servers : healthy;
  }
}
```

```ts wrong | Counts all failures ever, not failures in a row
class Ejector implements HealthCheck {
  private failures = new Map<string, number>();
  private outUntil = new Map<string, number>();
  constructor(private servers: string[]) {}
  record(server: string, ok: boolean, now: number): void {
    if (ok) return;
    const count = (this.failures.get(server) ?? 0) + 1;
    this.failures.set(server, count);
    if (count >= 5) { this.outUntil.set(server, now + 30000); this.failures.set(server, 0); }
  }
  candidates(now: number): string[] {
    const healthy = this.servers.filter((s) => (this.outUntil.get(s) ?? 0) <= now);
    return healthy.length < this.servers.length / 2 ? this.servers : healthy;
  }
}
```

```ts wrong | Never fails open, so a wrong signal can empty the fleet
class Ejector implements HealthCheck {
  private failures = new Map<string, number>();
  private outUntil = new Map<string, number>();
  constructor(private servers: string[]) {}
  record(server: string, ok: boolean, now: number): void {
    const count = ok ? 0 : (this.failures.get(server) ?? 0) + 1;
    this.failures.set(server, count >= 5 ? 0 : count);
    if (count >= 5) this.outUntil.set(server, now + 30000);
  }
  candidates(now: number): string[] { return this.servers.filter((s) => (this.outUntil.get(s) ?? 0) <= now); }
}
```

hint: Keep two maps: the failures in a row for each server, and the time until which it is out.
hint: A server is available when its "out until" time is not after `now`. For a server that was never thrown out, treat that time as 0.
hint: Do the "fewer than half" check last, on the filtered list.
why: Before your check, more than eight requests in ten went to the one broken server. An active probe with a 30-second interval and two failures needs up to a minute to notice. The passive check needed five requests.

## code | client-ip | Find the address you can trust
see: client-ip

The rate limiter counts requests per client address, and someone is getting round it by sending their own `X-Forwarded-For` header.

Write `clientIp(header, proxies)`. `header` is the value the application received, or `undefined`. `proxies` is how many proxies **you** operate in front of the application. Each of them appended the address it received the request from.

Return the entry that your outermost proxy added, without spaces around it. If the header is missing or has fewer entries than you have proxies, the request did not come through your proxies: return `null`.

```ts setup
/** What one of your proxies does to the header before it passes a request on. */
function append(header: string | undefined, from: string): string {
  return header ? `${header}, ${from}` : from;
}
```

```ts starter
function clientIp(header: string | undefined, proxies: number): string | null {
  return header ? header.split(',')[0].trim() : null;
}
```

```ts tests
test('one proxy and an honest client', () => {
  assert.equal(clientIp(append(undefined, '203.0.113.7'), 1), '203.0.113.7');
});
test('two proxies: the last entry is your own outer proxy, not the client', () => {
  assert.equal(clientIp('203.0.113.7, 198.51.100.20', 2), '203.0.113.7');
});
test('a client that sends its own header does not choose its address', () => {
  assert.equal(clientIp('10.9.9.9, 203.0.113.7, 198.51.100.20', 2), '203.0.113.7');
});
test('100 invented addresses still count as one client', () => {
  const seen = new Set<string | null>();
  for (let i = 0; i < 100; i += 1) seen.add(clientIp(append(append(`1.2.3.${i}`, '203.0.113.7'), '198.51.100.20'), 2));
  assert.deepEqual([...seen], ['203.0.113.7'], 'the rate limiter would see these addresses');
});
test('spaces around the commas do not matter', () => {
  assert.equal(clientIp('10.9.9.9 ,203.0.113.7,   198.51.100.20 ', 2), '203.0.113.7');
});
test('a request that skipped the proxies has no trusted address', () => {
  assert.equal(clientIp(undefined, 1), null, 'no header');
  assert.equal(clientIp('203.0.113.7', 2), null, 'one entry, two proxies');
});
```

```ts solution
function clientIp(header: string | undefined, proxies: number): string | null {
  if (!header) return null;
  const entries = header.split(',').map((entry) => entry.trim());
  return entries[entries.length - proxies] ?? null;
}
```

```ts wrong | Trusts the last entry, which is your own outer proxy
function clientIp(header: string | undefined, proxies: number): string | null {
  return header ? header.split(',').at(-1)!.trim() : null;
}
```

```ts wrong | Falls back to the first entry when the header is too short
function clientIp(header: string | undefined, proxies: number): string | null {
  if (!header) return null;
  const entries = header.split(',').map((entry) => entry.trim());
  return entries[Math.max(0, entries.length - proxies)];
}
```

hint: Turn the header into a list and count from its end. With one proxy the answer is the last entry, with two it is the one before.
hint: Reading an array outside its bounds gives `undefined`, and `?? null` turns that into the answer the task asks for.
why: Everything to the left of the entry your outermost proxy added is a claim by the client. The count only works while it is right: if you put a CDN in front and forget to raise `proxies` by one, every user of a CDN node shares one rate limit.

## text | nginx | Repair the configuration
see: ports

This file passes every request on, and it has caused trouble all week. The servers run an NGINX older than 1.29.7, where connections to the servers are not reused by default. Change the file so that:

1. each request goes to the server with the **fewest requests in progress**
2. `10.0.1.11` and `10.0.1.12` are skipped for 10 seconds after **3** failures, and `10.0.1.13` still serves only when both are down
3. up to **64** idle connections to the servers are kept, and they are really reused
4. the application receives the whole `X-Forwarded-For` chain, with the address this proxy saw at the end
5. a failed request is tried on another server after a connection error, a timeout or a 503, but **never** when repeating it could store a photo twice

```ts setup
type Directive = { name: string; args: string[]; body: Directive[] };
function parse(text: string): Directive[] {
  const tokens = text.replace(/#[^\n]*/g, '').match(/"[^"]*"|'[^']*'|[{};]|[^\s{};]+/g) ?? [];
  let at = 0;
  const block = (depth: number): Directive[] => {
    const out: Directive[] = [];
    while (at < tokens.length) {
      if (tokens[at] === '}') { at += 1; if (!depth) throw new Error('there is a } too many'); return out; }
      const words: string[] = [];
      while (at < tokens.length && !'{};'.includes(tokens[at])) { words.push(tokens[at].replace(/^(["'])(.*)\1$/, '$2')); at += 1; }
      const end = tokens[at]; at += 1;
      if (!words.length) throw new Error(`unexpected "${end}"`);
      if (end !== ';' && end !== '{') throw new Error(`"${words.join(' ')}" does not end with a semicolon`);
      out.push({ name: words[0], args: words.slice(1), body: end === '{' ? block(depth + 1) : [] });
    }
    if (depth) throw new Error('a block is never closed with }');
    return out;
  };
  return block(0);
}
const all = (list: Directive[], name: string) => list.filter((d) => d.name === name);
```

```nginx starter
upstream photo_api {
    ip_hash;
    server 10.0.1.11:8080 max_fails=0;
    server 10.0.1.12:8080 max_fails=0;
    server 10.0.1.13:8080 backup;
}

server {
    listen 443 ssl;
    server_name api.example.com;

    location /api/ {
        proxy_pass http://photo_api;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $http_x_forwarded_for;
        proxy_connect_timeout 2s;
        proxy_read_timeout 30s;
        proxy_next_upstream error timeout non_idempotent;
    }
}
```

```ts tests
const file = parse(answer);
const upstream = all(file, 'upstream').find((u) => u.args[0] === 'photo_api')?.body ?? [];
const server = all(file, 'server')[0]?.body ?? [];
const location = all(server, 'location').find((l) => l.args.at(-1) === '/api/')?.body ?? [];
// proxy_ settings may stand in the location or in the server block around it.
const setting = (name: string) => (all(location, name)[0] ?? all(server, name)[0])?.args;
const headers = () => (all(location, 'proxy_set_header').length ? all(location, 'proxy_set_header') : all(server, 'proxy_set_header'));
const header = (name: string) => headers().find((h) => h.args[0].toLowerCase() === name)?.args[1];
const machine = (ip: string) => all(upstream, 'server').find((s) => s.args[0].startsWith(ip))?.args ?? [];

test('requests go to the server with the fewest in progress', () => {
  assert.ok(all(upstream, 'least_conn').length === 1, 'the upstream needs least_conn');
  assert.ok(!['ip_hash', 'hash', 'random'].some((n) => all(upstream, n).length), 'only one balancing method can be active');
});
test('three failures take a server out for ten seconds', () => {
  for (const ip of ['10.0.1.11', '10.0.1.12']) {
    assert.ok(machine(ip).includes('max_fails=3'), `${ip}: max_fails=0 switches the passive check off`);
    const wait = machine(ip).find((a) => a.startsWith('fail_timeout='));
    assert.ok(!wait || wait === 'fail_timeout=10s' || wait === 'fail_timeout=10', `${ip}: fail_timeout should be 10s`);
    assert.ok(!machine(ip).includes('backup'), `${ip} is a normal server`);
  }
});
test('the third server is still only a standby', () => {
  assert.ok(machine('10.0.1.13').includes('backup'), '10.0.1.13 should keep the word backup');
});
test('connections to the servers are reused', () => {
  assert.equal(all(upstream, 'keepalive')[0]?.args[0], '64', 'idle connections kept open (keepalive in the upstream)');
  assert.equal(setting('proxy_http_version')?.[0], '1.1', 'the HTTP version used towards the servers');
  assert.equal(header('connection'), '', 'the Connection header must be cleared, or this NGINX sends "close" with every request');
});
test('keepalive stands after the balancing method', () => {
  const names = upstream.map((d) => d.name);
  assert.ok(names.indexOf('keepalive') > names.indexOf('least_conn') && names.includes('keepalive'), 'before 1.29.7 the balancing method must come first');
});
test('the application sees the address this proxy received the request from', () => {
  const chain = String(header('x-forwarded-for')).replace(/\s/g, '');
  assert.ok(['$proxy_add_x_forwarded_for', '$http_x_forwarded_for,$remote_addr'].includes(chain), `X-Forwarded-For is set to ${header('x-forwarded-for')}, which adds nothing to what the client claimed`);
  assert.equal(header('host'), '$host', 'the Host header should still be passed on');
});
test('failures are retried elsewhere, but not requests that may not be repeated', () => {
  const when = setting('proxy_next_upstream') ?? [];
  for (const w of ['error', 'timeout', 'http_503']) assert.ok(when.includes(w), `proxy_next_upstream should list ${w}`);
  assert.ok(!when.includes('non_idempotent'), 'non_idempotent also repeats a POST, which can store the same photo twice');
});
```

```nginx solution
upstream photo_api {
    least_conn;
    server 10.0.1.11:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.12:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.13:8080 backup;
    keepalive 64;
}

server {
    listen 443 ssl;
    server_name api.example.com;

    location /api/ {
        proxy_pass http://photo_api;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_connect_timeout 2s;
        proxy_read_timeout 30s;
        proxy_next_upstream error timeout http_503;
    }
}
```

```nginx wrong | Adds keepalive but not the two lines that make it work
upstream photo_api {
    least_conn;
    server 10.0.1.11:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.12:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.13:8080 backup;
    keepalive 64;
}

server {
    listen 443 ssl;
    server_name api.example.com;

    location /api/ {
        proxy_pass http://photo_api;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_connect_timeout 2s;
        proxy_read_timeout 30s;
        proxy_next_upstream error timeout http_503;
    }
}
```

```nginx wrong | Keeps retrying requests that are not safe to repeat
upstream photo_api {
    least_conn;
    server 10.0.1.11:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.12:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.13:8080 backup;
    keepalive 64;
}

server {
    listen 443 ssl;
    server_name api.example.com;

    location /api/ {
        proxy_pass http://photo_api;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_connect_timeout 2s;
        proxy_read_timeout 30s;
        proxy_next_upstream error timeout http_503 non_idempotent;
    }
}
```

hint: The chapter's own configuration, in the section on running out of ports, has a line for each of the five points.
hint: Reuse takes three lines: `keepalive` in the upstream, and HTTP version 1.1 plus an empty `Connection` header in the location.
hint: `$proxy_add_x_forwarded_for` is the header the client sent, with the address NGINX saw added at the end.
why: Without reuse, a proxy that opens a new connection for every request runs out of source ports towards three servers long before any machine is busy. Clearing one header is the difference, and nothing in the logs says so.
