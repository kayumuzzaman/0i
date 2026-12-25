---
title: Resolve names, repair a zone and move without an outage
minutes: 50
goal: Write the resolver that walks from the root and caches what it learns, repair a zone file with five real mistakes in it, move a name to a new server without losing a visitor, and work out what a short TTL costs.
---
DNS is a cache that you do not control. You will build one of those caches first, so that you know exactly what it remembers and for how long. Then you change sides: you own `example.com`, and its records have to be right and have to move.

## code | resolver | Walk the tree once, then remember
see: namespace

Finish `Resolver.lookup(name, now)`. Times are in seconds. It returns the address of the name or `null` if the name does not exist.

Ask a server with `net.ask(server, name)`. The first server is always `'root'`. A reply is one of three kinds: an `address`, a `referral` to the `server` that knows more about a `zone`, or `missing`. Every reply has a `ttl`.

Cache all three. A cached reply may be used while its age is below its TTL. For a new name, start at the closest server you already know: with a valid referral for `example.com`, a question about `api.example.com` goes straight there.

```ts setup
type Reply =
  | { kind: 'address'; address: string; ttl: number }
  | { kind: 'referral'; zone: string; server: string; ttl: number }
  | { kind: 'missing'; ttl: number };

class Internet {
  asked: string[] = [];
  private zones: Record<string, Record<string, string>> = {
    root: { com: 'ns.com' }, 'ns.com': { 'example.com': 'ns1.example', 'myexample.com': 'ns1.other' },
  };
  private names = new Map<string, { address: string; ttl: number }>();
  constructor() { this.publish('www.example.com', '203.0.113.10', 300); this.publish('www.myexample.com', '192.0.2.99', 300); }
  publish(name: string, address: string, ttl: number) { this.names.set(name, { address, ttl }); }
  ask(server: string, name: string): Reply {
    this.asked.push(server);
    if (this.asked.length > 1000) throw new Error('more than 1,000 questions: is the resolver going round in circles?');
    for (const [zone, next] of Object.entries(this.zones[server] ?? {})) {
      if (name === zone || name.endsWith(`.${zone}`)) return { kind: 'referral', zone, server: next, ttl: 172800 };
    }
    const authority = name.endsWith('.myexample.com') ? 'ns1.other' : 'ns1.example';
    const record = server === authority ? this.names.get(name) : undefined;
    return record ? { kind: 'address', ...record } : { kind: 'missing', ttl: 600 };
  }
}
```

```ts starter
class Resolver {
  constructor(private net: Internet) {}

  lookup(name: string, now: number): string | null {
    const reply = this.net.ask('root', name);
    return reply.kind === 'address' ? reply.address : null;
  }
}
```

```ts tests
const fresh = () => { const net = new Internet(); return { net, r: new Resolver(net), count: () => net.asked.splice(0) }; };
test('an empty cache asks three servers', () => {
  const { r, count } = fresh();
  assert.equal(r.lookup('www.example.com', 0), '203.0.113.10');
  assert.deepEqual(count(), ['root', 'ns.com', 'ns1.example']);
});
test('for 300 seconds the answer comes from the cache, and then only the last server is asked', () => {
  const { r, count } = fresh();
  r.lookup('www.example.com', 0); count();
  for (const t of [1, 150, 299]) assert.equal(r.lookup('www.example.com', t), '203.0.113.10');
  assert.deepEqual(count(), [], 'questions while the answer is fresh');
  r.lookup('www.example.com', 300);
  assert.deepEqual(count(), ['ns1.example'], 'the referrals are valid for two days');
});
test('a change is seen when the old answer expires, not earlier and not later', () => {
  const { net, r } = fresh();
  r.lookup('www.example.com', 0);
  net.publish('www.example.com', '198.51.100.7', 300);
  assert.equal(r.lookup('www.example.com', 200), '203.0.113.10', 'nothing is pushed to a cache');
  assert.equal(r.lookup('www.example.com', 301), '198.51.100.7', 'reading an answer must not extend its life');
});
test('another name in a known zone needs one question', () => {
  const { net, r, count } = fresh();
  net.publish('api.example.com', '203.0.113.20', 60);
  r.lookup('www.example.com', 0); count();
  assert.equal(r.lookup('api.example.com', 5), '203.0.113.20');
  assert.deepEqual(count(), ['ns1.example']);
});
test('myexample.com does not belong to example.com', () => {
  const { r, count } = fresh();
  r.lookup('www.example.com', 0); count();
  assert.equal(r.lookup('www.myexample.com', 1), '192.0.2.99');
  assert.deepEqual(count(), ['ns.com', 'ns1.other']);
});
test('looking too early costs ten minutes: "no such name" is cached as well', () => {
  const { net, r, count } = fresh();
  assert.equal(r.lookup('new.example.com', 0), null); count();
  net.publish('new.example.com', '203.0.113.30', 300);
  assert.equal(r.lookup('new.example.com', 500), null);
  assert.deepEqual(count(), [], 'questions while the negative answer is fresh');
  assert.equal(r.lookup('new.example.com', 600), '203.0.113.30');
});
test('a referral is used only while it is valid', () => {
  const { r, count } = fresh();
  r.lookup('www.example.com', 0); count();
  assert.equal(r.lookup('www.example.com', 172800), '203.0.113.10');
  assert.deepEqual(count(), ['root', 'ns.com', 'ns1.example'], 'after two days the referrals are too old');
});
```

```ts solution
class Resolver {
  private answers = new Map<string, { address: string | null; until: number }>();
  private servers = new Map<string, { server: string; until: number }>();
  constructor(private net: Internet) {}

  lookup(name: string, now: number): string | null {
    const known = this.answers.get(name);
    if (known && now < known.until) return known.address;

    let server = this.closest(name, now);
    for (;;) {
      const reply = this.net.ask(server, name);
      if (reply.kind === 'referral') {
        this.servers.set(reply.zone, { server: reply.server, until: now + reply.ttl });
        server = reply.server;
        continue;
      }
      const address = reply.kind === 'address' ? reply.address : null;
      this.answers.set(name, { address, until: now + reply.ttl });
      return address;
    }
  }

  private closest(name: string, now: number): string {
    const labels = name.split('.');
    for (let i = 0; i < labels.length; i += 1) {
      const known = this.servers.get(labels.slice(i).join('.'));
      if (known && now < known.until) return known.server;
    }
    return 'root';
  }
}
```

```ts wrong | Caches answers but walks from the root every time
class Resolver {
  private answers = new Map<string, { address: string | null; until: number }>();
  constructor(private net: Internet) {}
  lookup(name: string, now: number): string | null {
    const known = this.answers.get(name);
    if (known && now < known.until) return known.address;
    let server = 'root';
    for (;;) {
      const reply = this.net.ask(server, name);
      if (reply.kind === 'referral') { server = reply.server; continue; }
      const address = reply.kind === 'address' ? reply.address : null;
      this.answers.set(name, { address, until: now + reply.ttl });
      return address;
    }
  }
}
```

```ts wrong | Matches zones by the end of the text, so myexample.com is asked at example.com
class Resolver {
  private answers = new Map<string, { address: string | null; until: number }>();
  private servers = new Map<string, { server: string; until: number }>();
  constructor(private net: Internet) {}
  lookup(name: string, now: number): string | null {
    const known = this.answers.get(name);
    if (known && now < known.until) return known.address;
    const zones = [...this.servers].filter(([zone, s]) => name.endsWith(zone) && now < s.until).sort((a, b) => b[0].length - a[0].length);
    let server = zones[0]?.[1].server ?? 'root';
    for (;;) {
      const reply = this.net.ask(server, name);
      if (reply.kind === 'referral') { this.servers.set(reply.zone, { server: reply.server, until: now + reply.ttl }); server = reply.server; continue; }
      const address = reply.kind === 'address' ? reply.address : null;
      this.answers.set(name, { address, until: now + reply.ttl });
      return address;
    }
  }
}
```

```ts wrong | Remembers only good news, so a missing name is asked for again and again
class Resolver {
  private answers = new Map<string, { address: string; until: number }>();
  private servers = new Map<string, { server: string; until: number }>();
  constructor(private net: Internet) {}
  lookup(name: string, now: number): string | null {
    const known = this.answers.get(name);
    if (known && now < known.until) return known.address;
    let server = 'root';
    for (const zone of name.split('.').map((_, i, l) => l.slice(i).join('.')).reverse()) { const s = this.servers.get(zone); if (s && now < s.until) server = s.server; }
    for (;;) {
      const reply = this.net.ask(server, name);
      if (reply.kind === 'referral') { this.servers.set(reply.zone, { server: reply.server, until: now + reply.ttl }); server = reply.server; continue; }
      if (reply.kind === 'missing') return null;
      this.answers.set(name, { address: reply.address, until: now + reply.ttl });
      return reply.address;
    }
  }
}
```

hint: Keep two maps: finished answers by name, and servers by zone. Store the moment each entry expires, `now + ttl`.
hint: To find the closest server, try the whole name, then drop the first label, and so on: `www.example.com`, `example.com`, `com`.
hint: Loop until the reply is not a referral. Each referral tells you the next server to ask, and is worth remembering.
why: The root was asked once in two days, although every name in the world hangs below it. That is how a small number of servers can hold up the whole tree. The price is the third test: you published a new address and the world kept using the old one, exactly as it was told to.

## text | zone | Repair the zone file
see: records

The zone below has been edited by many hands. A name that ends with a dot is complete. A name without one gets `example.com.` added to it, which is what `@` and `www` rely on. Fix the zone so that all of this holds:

- `example.com` answers with the address `203.0.113.10`.
- `www` is an alias of the CDN's name `photoapp.cdn.example.net`.
- `api` stays at `203.0.113.20`. It moves next week, so its answer may be cached for 5 minutes at most.
- Mail goes to `mail.example.com`, which is the machine at `203.0.113.25`.
- The `promo` campaign is over and its cloud site was deleted.

Leave the NS, `ns1` and CAA records as they are. In the SOA, raise only the first number, the serial: it goes up with every edit, so that the second name server notices the new version. (The checks do not insist on it.)

```text starter
$ORIGIN example.com.
$TTL 3600
@      IN SOA   ns1.example.com. hostmaster.example.com. ( 2026101001 7200 900 1209600 300 )
@      IN NS    ns1.example.com.
@      IN NS    ns2.example.net.
ns1    IN A     203.0.113.53
@      IN CNAME photoapp.cdn.example.net.
www    IN CNAME photoapp.cdn.example.net
api    86400 IN A 203.0.113.20
@      IN MX    10 mail.example.com.
promo  IN CNAME photoapp-promo.oldcloud.example.org.
@      IN CAA   0 issue "letsencrypt.org"
```

```ts setup
interface Rec { name: string; ttl: number; type: string; value: string }
/** Reads a simple zone file: one record per line, relative names completed with the origin. */
function parseZone(text: string): Rec[] {
  let ttl = 3600; let last = '';
  const full = (n: string) => (n === '@' ? 'example.com.' : n.endsWith('.') ? n : `${n}.example.com.`).toLowerCase();
  const out: Rec[] = [];
  for (const raw of text.replace(/;.*$/gm, '').replace(/\(([^)]*)\)/g, (_, x) => x.replace(/\s+/g, ' ')).split('\n')) {
    if (!raw.trim() || /^\$ORIGIN/i.test(raw)) continue;
    const t = /^\$TTL\s+(\d+)/i.exec(raw); if (t) { ttl = Number(t[1]); continue; }
    const words = raw.trim().split(/\s+/);
    const name = /^\s/.test(raw) ? last : full(words.shift() ?? '@'); last = name;
    let own = ttl;
    while (/^(\d+|IN)$/i.test(words[0] ?? '')) { const w = words.shift() ?? ''; if (/^\d+$/.test(w)) own = Number(w); }
    const type = (words.shift() ?? '').toUpperCase();
    if (!/^(SOA|NS|A|AAAA|CNAME|MX|TXT|CAA)$/.test(type)) throw new Error(`cannot read this line: ${raw.trim()}`);
    if (/^(CNAME|NS|MX)$/.test(type)) words.push(full(words.pop() ?? ''));
    out.push({ name, ttl: own, type, value: words.join(' ') });
  }
  return out;
}
```

```ts tests
const zone = () => parseZone(answer);
const get = (name: string, type: string) => zone().filter((r) => r.name === name && r.type === type).map((r) => r.value);
test('a name with a CNAME holds no other record', () => {
  for (const c of zone().filter((r) => r.type === 'CNAME')) assert.equal(zone().filter((r) => r.name === c.name).length, 1, `records at ${c.name}, which has a CNAME`);
});
test('the apex answers with its own address', () => { assert.deepEqual(get('example.com.', 'A'), ['203.0.113.10']); });
test('www leads to the CDN', () => { assert.deepEqual(get('www.example.com.', 'CNAME'), ['photoapp.cdn.example.net.'], 'what a resolver reads'); });
test('api can move next week: 300 seconds at most', () => {
  assert.deepEqual(get('api.example.com.', 'A'), ['203.0.113.20']);
  assert.ok(zone().filter((r) => r.name === 'api.example.com.').every((r) => r.ttl <= 300), 'the answer is cached for longer than 5 minutes');
});
test('a mail server can find the machine behind the MX record', () => {
  assert.deepEqual(get('example.com.', 'MX'), ['10 mail.example.com.']);
  assert.deepEqual(get('mail.example.com.', 'A'), ['203.0.113.25'], 'the address of mail.example.com');
});
test('nobody can take over the old campaign page', () => { assert.equal(zone().filter((r) => r.name === 'promo.example.com.').length, 0, 'records for promo'); });
test('the other records are still there, and only api has a short life', () => {
  assert.deepEqual(get('example.com.', 'NS').sort(), ['ns1.example.com.', 'ns2.example.net.']);
  assert.deepEqual(get('ns1.example.com.', 'A'), ['203.0.113.53']);
  assert.equal(get('example.com.', 'SOA').length, 1); assert.equal(get('example.com.', 'CAA').length, 1);
  assert.ok(zone().filter((r) => r.type === 'NS' || r.type === 'MX').every((r) => r.ttl >= 3600), 'NS and MX records almost never change, so let them be cached');
});
```

```text solution
$ORIGIN example.com.
$TTL 3600
@      IN SOA   ns1.example.com. hostmaster.example.com. ( 2026101002 7200 900 1209600 300 )
@      IN NS    ns1.example.com.
@      IN NS    ns2.example.net.
ns1    IN A     203.0.113.53
@      IN A     203.0.113.10
www    IN CNAME photoapp.cdn.example.net.
api    300 IN A 203.0.113.20
@      IN MX    10 mail.example.com.
mail   IN A     203.0.113.25
@      IN CAA   0 issue "letsencrypt.org"
```

```text wrong | Forgets the dot, so www points at a name inside example.com
$ORIGIN example.com.
$TTL 3600
@      IN SOA   ns1.example.com. hostmaster.example.com. ( 2026101002 7200 900 1209600 300 )
@      IN NS    ns1.example.com.
@      IN NS    ns2.example.net.
ns1    IN A     203.0.113.53
@      IN A     203.0.113.10
www    IN CNAME photoapp.cdn.example.net
api    300 IN A 203.0.113.20
@      IN MX    10 mail.example.com.
mail   IN A     203.0.113.25
@      IN CAA   0 issue "letsencrypt.org"
```

```text wrong | Shortens the TTL of the whole zone to change one record
$ORIGIN example.com.
$TTL 300
@      IN SOA   ns1.example.com. hostmaster.example.com. ( 2026101002 7200 900 1209600 300 )
@      IN NS    ns1.example.com.
@      IN NS    ns2.example.net.
ns1    IN A     203.0.113.53
@      IN A     203.0.113.10
www    IN CNAME photoapp.cdn.example.net.
api    IN A     203.0.113.20
@      IN MX    10 mail.example.com.
mail   IN A     203.0.113.25
@      IN CAA   0 issue "letsencrypt.org"
```

hint: The apex already has SOA and NS records, so it can never have a CNAME. Give it an A record.
hint: Read the `www` line as a resolver does: without a final dot, the name continues with `example.com.`.
hint: Two names are used as targets inside this zone, `ns1` and `mail`. Both need an address.
why: The forgotten dot and the forgotten `promo` are the expensive ones. The first breaks `www` the moment the old answers expire. The second works perfectly, for whoever registers the abandoned name next: their page then appears under your domain.

## code | move | Move a name without losing anyone
see: migration

A record points at the old server with a TTL of `oldTtl` seconds. The move is planned for `moveAt`, in seconds from now. Write `planMove(oldTtl, moveAt)`. It returns the edits to the record, in order of time, and the moment the old server may be switched off:

- Five minutes after the move, no cache may still send visitors to the old server, and moving back must be just as quick.
- The TTL goes back to `oldTtl` when the new server has run for a day. The old server is switched off then too, or later.
- If the move is so soon that this cannot work, throw an error.

`now` is 0. No edit can be made before that.

```ts setup
interface Edit { at: number; ttl: number; address: 'old' | 'new' }
interface Plan { edits: Edit[]; retireAt: number }

/** 500 caches fetch the record again whenever their copy expires. Returns what each believes at `time`. */
function caches(edits: Edit[], oldTtl: number, time: number): Edit[] {
  const random = seeded(3);
  const recordAt = (t: number) => edits.filter((e) => e.at <= t).pop() ?? { at: -Infinity, ttl: oldTtl, address: 'old' as const };
  return Array.from({ length: 500 }, () => {
    let fetched = -Math.floor(random() * oldTtl) - 1;
    let copy = recordAt(fetched);
    while (fetched + copy.ttl <= time) { fetched += copy.ttl; copy = recordAt(fetched); }
    return copy;
  });
}
const share = (list: Edit[], address: 'old' | 'new') => list.filter((c) => c.address === address).length / list.length;
```

```ts starter
function planMove(oldTtl: number, moveAt: number): Plan {
  return { edits: [{ at: moveAt, ttl: 300, address: 'new' }], retireAt: moveAt + 300 };
}
```

```ts tests
const DAY = 86400;
const believed = (oldTtl: number, moveAt: number, time: number) => caches(planMove(oldTtl, moveAt).edits, oldTtl, time);
for (const [oldTtl, moveAt] of [[DAY, 3 * DAY], [3600, 2 * DAY], [DAY, DAY]]) {
  test(`TTL ${oldTtl} s, move in ${moveAt / 3600} hours: five minutes later everyone is on the new server`, () => {
    assert.equal(share(believed(oldTtl, moveAt, moveAt - 1), 'new'), 0, 'share of caches that moved too early');
    assert.equal(share(believed(oldTtl, moveAt, moveAt + 300), 'old'), 0, 'share of caches that still send visitors to the old server');
  });
}
test('while you watch, no cache holds an answer for longer than five minutes', () => {
  const held = believed(DAY, 3 * DAY, 3 * DAY + 4000).map((c) => c.ttl);
  assert.ok(Math.max(...held) <= 300, `a cache holds the new address for ${Math.max(...held)} s, so going back would take that long`);
});
test('after a day the long TTL returns, and the old server may go', () => {
  const p = planMove(DAY, 3 * DAY);
  const last = p.edits[p.edits.length - 1];
  assert.deepEqual([last.ttl, last.address], [DAY, 'new'], 'the last edit');
  assert.ok(last.at >= 4 * DAY, 'raise the TTL only after a day of stable operation');
  assert.ok(p.retireAt >= 4 * DAY, 'late clients still arrive at the old server');
});
test('a move in two hours cannot be made clean with a TTL of a day', () => {
  assert.throws(() => planMove(DAY, 2 * 3600), undefined, 'some caches will hold the old answer until tomorrow, so say no');
});
test('edits are in order and none is in the past', () => {
  const at = planMove(3600, 2 * DAY).edits.map((e) => e.at);
  assert.deepEqual(at, [...at].sort((a, b) => a - b)); assert.ok(at.every((t) => t >= 0));
});
```

```ts solution
function planMove(oldTtl: number, moveAt: number): Plan {
  if (moveAt < oldTtl) throw new Error(`too soon: caches may hold the old answer for ${oldTtl} s`);
  const settled = moveAt + 86400;
  return {
    edits: [
      { at: 0, ttl: Math.min(300, oldTtl), address: 'old' },
      { at: moveAt, ttl: Math.min(300, oldTtl), address: 'new' },
      { at: settled, ttl: oldTtl, address: 'new' },
    ],
    retireAt: settled,
  };
}
```

```ts wrong | Lowers the TTL an hour before the move, whatever the old TTL was
function planMove(oldTtl: number, moveAt: number): Plan {
  if (moveAt < 3600) throw new Error('too soon');
  return {
    edits: [{ at: moveAt - 3600, ttl: 300, address: 'old' }, { at: moveAt, ttl: 300, address: 'new' }, { at: moveAt + 86400, ttl: oldTtl, address: 'new' }],
    retireAt: moveAt + 86400,
  };
}
```

```ts wrong | Moves with the long TTL already back, so a mistake stays for a day
function planMove(oldTtl: number, moveAt: number): Plan {
  if (moveAt < oldTtl) throw new Error('too soon');
  return {
    edits: [{ at: 0, ttl: 300, address: 'old' }, { at: moveAt, ttl: oldTtl, address: 'new' }, { at: moveAt + 86400, ttl: oldTtl, address: 'new' }],
    retireAt: moveAt + 86400,
  };
}
```

hint: The caches have to forget the long answer before the move. The slowest one fetched it just before your first edit, and keeps it for `oldTtl` seconds.
hint: Three edits are enough: a short TTL with the old address, the new address with the same short TTL, and the long TTL a day after the move.
why: The starter is what most people do: change the address and the TTL in one edit. Some of its visitors reach the old server for a whole day, because the short TTL is a promise about answers that nobody has fetched yet. The work of a DNS move is done a day before it.

## number | ttl | Put a price on a short TTL
see: caching

The photo app uses DNS failover between two regions. The DNS provider checks a region every 10 seconds and gives up on it after 3 failed checks in a row. About 40,000 resolvers have users of the app and ask again as soon as their answer expires.

field: Longest time until well-behaved caches leave a dead region, with a TTL of 300 s || 330 || 1% || seconds
field: The same with a TTL of 60 s || 90 || 1% || seconds
field: Questions per day at your provider with a TTL of 300 s || 11.52 || 2% || million
field: Questions per day with a TTL of 60 s || 57.6 || 2% || million

hint: The slowest cache fetched its answer just before the provider changed it. Add the detection time and one full TTL.
hint: Each resolver asks 86,400 / TTL times a day.
why: Five times as many questions buy four minutes on the day a region dies. There is a second price that the numbers do not show: with 60 seconds, an outage of the DNS provider itself reaches all your users within a minute.
