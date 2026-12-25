---
title: Address, route and translate your own packets
minutes: 50
goal: Do the arithmetic of address blocks in code, forward packets by the longest match and refuse a hijacked route, build a NAT gateway with all its side effects, and lay out a cloud network that can grow.
---
In this lab you are the router. Each task is one device on the path of a packet: the one that decides whether an address belongs to a block, the one that picks the next hop, the gateway that hides a whole office behind one address, and the cloud network at the end.

## code | cidr | Find out what a block contains
see: ipv4

Write two functions for IPv4 blocks such as `10.20.0.0/22`.

- `range(block)` returns `{ first, last, size }`: the first and the last address as text, and the number of addresses. The address before the slash may lie anywhere in the block, so `10.0.5.130/20` describes the same block as `10.0.0.0/20`.
- `contains(block, address)` returns whether the address lies in the block. It must work from `/32` to `/0`.

```ts starter
function range(block: string): { first: string; last: string; size: number } {
  const [address, bits] = block.split('/');
  return { first: address, last: address, size: Number(bits) };
}

function contains(block: string, address: string): boolean {
  const [network] = block.split('/');
  return address.startsWith(network.replace(/(\.0)+$/, '.'));
}
```

```ts tests
test('the /22 from the chapter: 1,024 addresses, up to 10.20.3.255', () => {
  assert.deepEqual(range('10.20.0.0/22'), { first: '10.20.0.0', last: '10.20.3.255', size: 1024 });
});
test('an address in the middle names the same block', () => {
  assert.deepEqual(range('10.0.5.130/20'), { first: '10.0.0.0', last: '10.0.15.255', size: 4096 });
});
test('blocks do not have to end at a dot', () => {
  assert.equal(contains('10.0.0.0/20', '10.0.5.130'), true);
  assert.equal(contains('10.0.0.0/20', '10.0.16.1'), false, 'the next block');
  assert.equal(contains('10.0.0.0/20', '10.0.15.255'), true, 'the last address');
  assert.equal(contains('10.1.0.0/16', '10.10.0.1'), false, '10.1 and 10.10 are different networks');
  assert.equal(contains('10.0.5.130/20', '10.0.0.9'), true, '10.0.5.130/20 is another name for 10.0.0.0/20');
});
test('addresses above 127 work too', () => {
  assert.deepEqual(range('203.0.113.10/24'), { first: '203.0.113.0', last: '203.0.113.255', size: 256 });
  assert.equal(contains('192.168.0.0/16', '192.168.200.7'), true);
});
test('the two extremes: one machine and everywhere', () => {
  assert.deepEqual(range('198.51.100.7/32'), { first: '198.51.100.7', last: '198.51.100.7', size: 1 });
  assert.equal(contains('198.51.100.7/32', '198.51.100.8'), false);
  assert.equal(range('0.0.0.0/0').size, 4294967296);
  assert.equal(contains('0.0.0.0/0', '203.0.113.10'), true, '/0 matches every address');
});
test('an address below the block is outside it', () => {
  assert.equal(contains('10.20.0.0/22', '10.19.255.255'), false, 'one address too low');
  assert.equal(contains('10.20.0.0/22', '10.20.0.0'), true, 'the first address');
});
```

```ts solution
const toNumber = (address: string) => address.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const toText = (n: number) => [24, 16, 8, 0].map((shift) => Math.floor(n / 2 ** shift) % 256).join('.');

function range(block: string): { first: string; last: string; size: number } {
  const [address, bits] = block.split('/');
  const size = 2 ** (32 - Number(bits));
  const first = Math.floor(toNumber(address) / size) * size;
  return { first: toText(first), last: toText(first + size - 1), size };
}

function contains(block: string, address: string): boolean {
  const { first, size } = range(block);
  const n = toNumber(address);
  return n >= toNumber(first) && n < toNumber(first) + size;
}
```

```ts wrong | Shifts by 32 bits for /0, which JavaScript turns into a shift by 0
const num = (a: string) => a.split('.').reduce((n, p) => ((n << 8) | Number(p)) >>> 0, 0);
const txt = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
function range(block: string): { first: string; last: string; size: number } {
  const [address, bits] = block.split('/');
  const mask = (0xffffffff << (32 - Number(bits))) >>> 0;
  const first = (num(address) & mask) >>> 0;
  return { first: txt(first), last: txt((first | ~mask) >>> 0), size: 2 ** (32 - Number(bits)) };
}
function contains(block: string, address: string): boolean {
  const [network, bits] = block.split('/');
  const mask = (0xffffffff << (32 - Number(bits))) >>> 0;
  return (num(network) & mask) === (num(address) & mask);
}
```

```ts wrong | Takes the address before the slash as the start of the block
const num = (a: string) => a.split('.').reduce((n, p) => n * 256 + Number(p), 0);
const txt = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');
function range(block: string): { first: string; last: string; size: number } {
  const [address, bits] = block.split('/');
  const size = 2 ** (32 - Number(bits));
  return { first: address, last: txt(num(address) + size - 1), size };
}
function contains(block: string, address: string): boolean {
  const { first, size } = range(block);
  return num(address) >= num(first) && num(address) < num(first) + size;
}
```

```ts wrong | Lets contains start at the address before the slash
function toN(a: string) { return a.split('.').reduce((n, p) => n * 256 + Number(p), 0); }
function toA(n: number) { return [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.'); }
function range(block: string): { first: string; last: string; size: number } {
  const [a, b] = block.split('/'); const size = 2 ** (32 - Number(b)); const start = Math.floor(toN(a) / size) * size;
  return { first: toA(start), last: toA(start + size - 1), size };
}
function contains(block: string, address: string): boolean {
  const [a, b] = block.split('/'); const size = 2 ** (32 - Number(b)); const n = toN(address);
  return n >= toN(a) && n < toN(a) + size;
}
```

hint: Turn an address into one number: `((a * 256 + b) * 256 + c) * 256 + d`. A block of `size` addresses begins at a multiple of `size`.
hint: The size is `2 ** (32 - bits)`. Ordinary arithmetic is safer here than `<<`, which works on signed 32-bit numbers and cannot shift by 32.
hint: To get the four parts back, divide by 2 to the power 24, 16, 8 and 0, round down, and take the remainder by 256.
why: Firewall rules, allow lists and rate limits are full of blocks, and code that compares them as text works until the first `/20`. PostgreSQL has a type for this. If you use it, the database does this arithmetic for you.

## code | route | Send the packet to the best match
see: routing

A router hears announcements from its neighbors: "through me you reach this block, and it belongs to this AS". Write two functions. `contains` from the first task is given, along with `bits(block)`.

- `nextHop(table, address)` returns the `via` of the most specific route that contains the address, or `null` if no route does.
- `accept(heard, statements)` returns the announcements to put in the table. A statement says that one AS may announce a block and any smaller block inside it. If at least one statement covers an announcement, keep it only if one of those statements names its `origin`. An announcement that no statement covers is kept, because most of the internet would vanish otherwise.

```ts setup
interface Route { block: string; origin: number; via: string }
interface Statement { block: string; as: number }
const toNumber = (address: string) => address.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const bits = (block: string) => Number(block.split('/')[1]);
function contains(block: string, address: string): boolean {
  const size = 2 ** (32 - bits(block));
  return Math.floor(toNumber(block.split('/')[0]) / size) === Math.floor(toNumber(address) / size);
}
```

```ts starter
function nextHop(table: Route[], address: string): string | null {
  return table.find((r) => contains(r.block, address))?.via ?? null;
}

function accept(heard: Route[], statements: Statement[]): Route[] {
  return heard;
}
```

```ts tests
const table: Route[] = [
  { block: '0.0.0.0/0', origin: 0, via: 'default' },
  { block: '203.0.0.0/16', origin: 64497, via: 'transit A' },
  { block: '203.0.113.0/24', origin: 64499, via: 'transit B' },
];
test('the /24 wins over the /16, and the /16 over the default route', () => {
  assert.equal(nextHop(table, '203.0.113.10'), 'transit B');
  assert.equal(nextHop(table, '203.0.7.1'), 'transit A');
  assert.equal(nextHop(table, '198.51.100.7'), 'default');
  assert.equal(nextHop([...table].reverse(), '203.0.113.10'), 'transit B', 'the order of the table must not matter');
});
test('without a default route, some addresses lead nowhere', () => {
  assert.equal(nextHop(table.slice(1), '198.51.100.7'), null);
});
const hijack: Route = { block: '203.0.113.0/25', origin: 64511, via: 'transit A' };
const signed: Statement[] = [{ block: '203.0.113.0/24', as: 64499 }];
test('a hijacker who announces a smaller block gets the traffic, unless you check', () => {
  assert.equal(nextHop([...table, hijack], '203.0.113.10'), 'transit A', 'this is what the attack relies on');
  assert.equal(nextHop(accept([...table, hijack], signed), '203.0.113.10'), 'transit B', 'after the check');
});
test('the owner may announce the block, and parts of it', () => {
  const own = [table[2], { block: '203.0.113.128/25', origin: 64499, via: 'transit B' }];
  assert.deepEqual(accept(own, signed), own);
});
test('blocks without a statement stay reachable', () => {
  assert.deepEqual(accept(table, signed), table, 'the /16 contains the signed /24, but the statement does not cover the /16');
});
test('two statements for one block allow two origins', () => {
  const heard = [{ ...table[2], origin: 64500 }];
  assert.deepEqual(accept(heard, [...signed, { block: '203.0.113.0/24', as: 64500 }]), heard);
});
test('a statement speaks only for its own block', () => {
  const other: Route[] = [{ block: '192.0.2.0/25', origin: 64501, via: 'transit A' }];
  assert.deepEqual(accept(other, signed), other, 'the statement is about another network');
  const wider: Route[] = [{ block: '203.0.113.0/16', origin: 64497, via: 'transit A' }];
  assert.deepEqual(accept(wider, signed), wider, 'a statement for a /24 does not cover a /16');
});
```

```ts solution
function nextHop(table: Route[], address: string): string | null {
  let best: Route | null = null;
  for (const r of table) {
    if (contains(r.block, address) && (!best || bits(r.block) > bits(best.block))) best = r;
  }
  return best ? best.via : null;
}

function accept(heard: Route[], statements: Statement[]): Route[] {
  return heard.filter((r) => {
    const covering = statements.filter((s) => bits(s.block) <= bits(r.block) && contains(s.block, r.block.split('/')[0]));
    return covering.length === 0 || covering.some((s) => s.as === r.origin);
  });
}
```

```ts wrong | Checks only announcements of exactly the signed block, so a smaller one slips through
function nextHop(table: Route[], address: string): string | null {
  const hits = table.filter((r) => contains(r.block, address)).sort((a, b) => bits(b.block) - bits(a.block));
  return hits[0]?.via ?? null;
}
function accept(heard: Route[], statements: Statement[]): Route[] {
  return heard.filter((r) => {
    const same = statements.filter((s) => s.block === r.block);
    return same.length === 0 || same.some((s) => s.as === r.origin);
  });
}
```

```ts wrong | Drops every route that nobody signed
function nextHop(table: Route[], address: string): string | null {
  const hits = table.filter((r) => contains(r.block, address)).sort((a, b) => bits(b.block) - bits(a.block));
  return hits[0]?.via ?? null;
}
function accept(heard: Route[], statements: Statement[]): Route[] {
  return heard.filter((r) => statements.some((s) => bits(s.block) <= bits(r.block) && contains(s.block, r.block.split('/')[0]) && s.as === r.origin));
}
```

hint: The most specific route is the one with the most `bits` among those that contain the address.
hint: A statement covers an announcement if the announced block starts inside the signed one and is not larger than it.
why: Longest match is what makes a hijack effective: the attacker does not have to be closer, only more specific. The check stops this one, because the origin is wrong. An attacker who also fakes the origin at the end of a false path gets past it. And it would not have helped Facebook in 2021. Nobody announced anything false that day. The routes were withdrawn, and then `nextHop` has nothing to return.

## code | nat | Build the gateway that hides an office
see: nat

Finish `Nat`. Addresses are written with their port, like `10.0.1.5:51000`.

- `outbound(p, now)` handles a packet from inside. It returns the packet with its `from` replaced by the public address and a port, or `null` if no port is free. A connection, meaning the same `from` and `to`, keeps its port. A new one gets the first port of `ports` that is not in use **toward that destination**. The same port may serve two connections that go to different destinations.
- `inbound(p, now)` handles a packet from outside. If it answers a connection in the table, return it with `to` replaced by the private address. Otherwise return `null`: the packet is dropped.
- A mapping that carried no packet in either direction for `idleMs` milliseconds or more is gone, and its port is free again.

```ts setup
interface Packet { from: string; to: string }
interface Mapping { inside: string; remote: string; port: number; lastUsed: number }
```

```ts starter
class Nat {
  private table: Mapping[] = [];
  constructor(private publicIp: string, private ports: number[], private idleMs: number) {}

  outbound(p: Packet, now: number): Packet | null {
    const port = p.from.split(':')[1];
    return { from: `${this.publicIp}:${port}`, to: p.to };
  }

  inbound(p: Packet, now: number): Packet | null {
    return null;
  }
}
```

```ts tests
const server = '203.0.113.10:443';
const make = (ports = [40001, 40002]) => new Nat('198.51.100.7', ports, 300_000);
test('the laptop and the phone use the same private port and never mix', () => {
  const nat = make();
  assert.deepEqual(nat.outbound({ from: '10.0.1.5:51000', to: server }, 0), { from: '198.51.100.7:40001', to: server });
  assert.deepEqual(nat.outbound({ from: '10.0.1.6:51000', to: server }, 0), { from: '198.51.100.7:40002', to: server });
  assert.deepEqual(nat.inbound({ from: server, to: '198.51.100.7:40002' }, 5), { from: server, to: '10.0.1.6:51000' });
  assert.deepEqual(nat.inbound({ from: server, to: '198.51.100.7:40001' }, 5), { from: server, to: '10.0.1.5:51000' });
});
test('later packets of a connection keep its port', () => {
  const nat = make();
  for (let i = 0; i < 5; i += 1) assert.equal(nat.outbound({ from: '10.0.1.5:51000', to: server }, i)?.from, '198.51.100.7:40001');
});
test('a packet that nobody asked for is dropped', () => {
  const nat = make();
  nat.outbound({ from: '10.0.1.5:51000', to: server }, 0);
  assert.equal(nat.inbound({ from: server, to: '198.51.100.7:40002' }, 1), null, 'a port without a mapping');
  assert.equal(nat.inbound({ from: '192.0.2.66:443', to: '198.51.100.7:40001' }, 1), null, 'the right port, and a sender the laptop never spoke to');
  assert.equal(nat.inbound({ from: '203.0.113.10:8080', to: '198.51.100.7:40001' }, 1), null, 'the right machine, and a port on it that the laptop never spoke to');
});
test('a database connection that is quiet for 20 minutes is dead, and nobody is told', () => {
  const nat = make();
  nat.outbound({ from: '10.0.1.5:51000', to: server }, 0);
  assert.equal(nat.inbound({ from: server, to: '198.51.100.7:40001' }, 20 * 60_000), null);
});
test('keepalives save it, in either direction', () => {
  const nat = make();
  nat.outbound({ from: '10.0.1.5:51000', to: server }, 0);
  for (let minute = 4; minute <= 20; minute += 4) assert.ok(nat.inbound({ from: server, to: '198.51.100.7:40001' }, minute * 60_000), `after ${minute} minutes`);
});
test('ports run out toward one destination, and a port that is idle can be used again', () => {
  const nat = make();
  nat.outbound({ from: '10.0.1.5:51000', to: server }, 0);
  nat.outbound({ from: '10.0.1.6:51000', to: server }, 200_000);
  assert.equal(nat.outbound({ from: '10.0.1.7:51000', to: server }, 200_000), null, 'both ports are taken');
  assert.equal(nat.outbound({ from: '10.0.1.7:51000', to: '192.0.2.20:443' }, 200_000)?.from, '198.51.100.7:40001', 'another destination has all ports free');
  assert.equal(nat.outbound({ from: '10.0.1.7:51000', to: server }, 300_000)?.from, '198.51.100.7:40001', 'the laptop was idle for five minutes');
});
test('one private port may talk to two servers, and each reply finds its way back', () => {
  const nat = make();
  const other = '192.0.2.20:443';
  const a = nat.outbound({ from: '10.0.1.5:51000', to: server }, 0)!.from;
  const b = nat.outbound({ from: '10.0.1.5:51000', to: other }, 0)!.from;
  assert.deepEqual(nat.inbound({ from: server, to: a }, 1), { from: server, to: '10.0.1.5:51000' });
  assert.deepEqual(nat.inbound({ from: other, to: b }, 1), { from: other, to: '10.0.1.5:51000' });
});
test('packets that only go out keep a connection alive too', () => {
  const nat = make();
  for (let minute = 0; minute <= 20; minute += 4) nat.outbound({ from: '10.0.1.5:51000', to: server }, minute * 60_000);
  assert.ok(nat.inbound({ from: server, to: '198.51.100.7:40001' }, 21 * 60_000));
});
```

```ts solution
class Nat {
  private table: Mapping[] = [];
  constructor(private publicIp: string, private ports: number[], private idleMs: number) {}

  outbound(p: Packet, now: number): Packet | null {
    this.table = this.table.filter((m) => now - m.lastUsed < this.idleMs);
    let mapping = this.table.find((m) => m.inside === p.from && m.remote === p.to);
    if (!mapping) {
      const port = this.ports.find((n) => !this.table.some((m) => m.port === n && m.remote === p.to));
      if (port === undefined) return null;
      mapping = { inside: p.from, remote: p.to, port, lastUsed: now };
      this.table.push(mapping);
    }
    mapping.lastUsed = now;
    return { from: `${this.publicIp}:${mapping.port}`, to: p.to };
  }

  inbound(p: Packet, now: number): Packet | null {
    this.table = this.table.filter((m) => now - m.lastUsed < this.idleMs);
    const mapping = this.table.find((m) => p.to === `${this.publicIp}:${m.port}` && m.remote === p.from);
    if (!mapping) return null;
    mapping.lastUsed = now;
    return { from: p.from, to: mapping.inside };
  }
}
```

```ts wrong | Lets any sender in through an open port
class Nat {
  private table: Mapping[] = [];
  constructor(private publicIp: string, private ports: number[], private idleMs: number) {}
  outbound(p: Packet, now: number): Packet | null {
    this.table = this.table.filter((m) => now - m.lastUsed < this.idleMs);
    let m = this.table.find((x) => x.inside === p.from && x.remote === p.to);
    if (!m) {
      const port = this.ports.find((n) => !this.table.some((x) => x.port === n && x.remote === p.to));
      if (port === undefined) return null;
      m = { inside: p.from, remote: p.to, port, lastUsed: now }; this.table.push(m);
    }
    m.lastUsed = now;
    return { from: `${this.publicIp}:${m.port}`, to: p.to };
  }
  inbound(p: Packet, now: number): Packet | null {
    const m = this.table.find((x) => p.to === `${this.publicIp}:${x.port}` && now - x.lastUsed < this.idleMs);
    if (!m) return null;
    m.lastUsed = now;
    return { from: p.from, to: m.inside };
  }
}
```

```ts wrong | Never forgets a mapping, so the ports run out for good
class Nat {
  private table: Mapping[] = [];
  constructor(private publicIp: string, private ports: number[], private idleMs: number) {}
  outbound(p: Packet, now: number): Packet | null {
    let m = this.table.find((x) => x.inside === p.from && x.remote === p.to);
    if (!m) {
      const port = this.ports.find((n) => !this.table.some((x) => x.port === n && x.remote === p.to));
      if (port === undefined) return null;
      m = { inside: p.from, remote: p.to, port, lastUsed: now }; this.table.push(m);
    }
    return { from: `${this.publicIp}:${m.port}`, to: p.to };
  }
  inbound(p: Packet, now: number): Packet | null {
    const m = this.table.find((x) => p.to === `${this.publicIp}:${x.port}` && x.remote === p.from);
    return m ? { from: p.from, to: m.inside } : null;
  }
}
```

```ts wrong | Checks the address of the sender and not its port
class Nat {
  private table: Mapping[] = [];
  constructor(private publicIp: string, private ports: number[], private idleMs: number) {}
  private clean(now: number) { this.table = this.table.filter((m) => now - m.lastUsed < this.idleMs); }
  outbound(p: Packet, now: number): Packet | null {
    this.clean(now);
    let m = this.table.find((x) => x.inside === p.from && x.remote === p.to);
    if (!m) {
      const port = this.ports.find((q) => !this.table.some((x) => x.port === q && x.remote === p.to));
      if (port === undefined) return null;
      m = { inside: p.from, remote: p.to, port, lastUsed: now }; this.table.push(m);
    }
    m.lastUsed = now;
    return { from: `${this.publicIp}:${m.port}`, to: p.to };
  }
  inbound(p: Packet, now: number): Packet | null {
    this.clean(now);
    const m = this.table.find((x) => x.remote.split(':')[0] === p.from.split(':')[0] && x.port === Number(p.to.split(':')[1]));
    if (!m) return null;
    m.lastUsed = now;
    return { from: p.from, to: m.inside };
  }
}
```

hint: Begin both methods by throwing out the mappings that have been idle for too long. Everything after that can trust the table.
hint: A port is taken for a destination if some mapping has the same `port` and the same `remote`.
hint: Update `lastUsed` in both directions. The keepalive test sends its packets from outside.
why: You have now seen four rows of the chapter's table happen in your own code: the peer who cannot call in, the connection that dies in silence, the ports that run out toward one busy API, and a server log in which laptop and phone look like one visitor.

## text | network | Lay out a network you will not regret
see: cloud-networks

Repair this plan for the photo app's new production network. It copied the block from a tutorial. The company already uses `10.0.0.0/16` for staging and `10.16.0.0/12` for its offices, and production must be able to reach both later.

- `network` is a `/16` from one of the private ranges, and it overlaps neither of those two.
- In each of the zones `a` and `b` there is a `public`, a `private` and a `data` subnet, all inside the network, and none overlaps another.
- Each private subnet offers at least 4,096 addresses, for containers. The others offer at least 256.
- `default` says where the default route leads: `internet-gateway`, `nat-a`, `nat-b` or `none`. The NAT gateway of a zone stands in its public subnet. A zone must keep its way out when the other zone is lost, and databases have no route to the internet at all.

```json starter
{
  "network": "10.0.0.0/16",
  "subnets": [
    { "tier": "public",  "zone": "a", "block": "10.0.0.0/24", "default": "internet-gateway" },
    { "tier": "private", "zone": "a", "block": "10.0.0.0/20", "default": "nat-a" },
    { "tier": "data",    "zone": "a", "block": "10.0.2.0/24", "default": "internet-gateway" },
    { "tier": "private", "zone": "b", "block": "10.0.3.0/24", "default": "nat-a" }
  ]
}
```

```ts setup
interface Subnet { tier: string; zone: string; block: string; default: string }
interface Plan { network: string; subnets: Subnet[] }
function span(block: string): [number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)\/(\d+)$/.exec(block);
  if (!m || m.slice(1, 5).some((x) => Number(x) > 255) || Number(m[5]) > 32) throw new Error(`"${block}" is not a block such as 10.0.0.0/16`);
  const size = 2 ** (32 - Number(m[5]));
  const n = m.slice(1, 5).reduce((sum, part) => sum * 256 + Number(part), 0);
  if (n % size !== 0) throw new Error(`${block} does not start where a /${m[5]} can start`);
  return [n, n + size - 1];
}
const inside = (a: string, b: string) => span(a)[0] >= span(b)[0] && span(a)[1] <= span(b)[1];
const overlap = (a: string, b: string) => span(a)[0] <= span(b)[1] && span(b)[0] <= span(a)[1];
```

```ts tests
const plan = (): Plan => { try { return JSON.parse(answer); } catch (e) { throw new Error(`this is not valid JSON: ${(e as Error).message}`); } };
const pick = (tier: string, zone: string) => {
  const found = plan().subnets.filter((s) => s.tier === tier && s.zone === zone);
  assert.equal(found.length, 1, `${tier} subnets in zone ${zone}`);
  return found[0];
};
const all = () => ['public', 'private', 'data'].flatMap((t) => ['a', 'b'].map((z) => pick(t, z)));
test('the network is a private /16 that can be joined to staging and to the offices', () => {
  const { network } = plan();
  assert.match(network, /\/16$/);
  assert.ok(['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'].some((r) => inside(network, r)), `${network} is not a private block`);
  assert.ok(!overlap(network, '10.0.0.0/16'), 'overlaps with staging, 10.0.0.0/16');
  assert.ok(!overlap(network, '10.16.0.0/12'), 'overlaps with the offices, which end at 10.31.255.255');
});
test('both zones have all three tiers', () => { assert.equal(all().length, 6); });
test('every subnet lies inside the network, and no two overlap', () => {
  const list = all();
  for (const s of list) assert.ok(inside(s.block, plan().network), `${s.block} is outside ${plan().network}`);
  list.forEach((s, i) => list.slice(i + 1).forEach((o) => assert.ok(!overlap(s.block, o.block), `${s.block} (${s.tier} ${s.zone}) and ${o.block} (${o.tier} ${o.zone}) overlap`)));
});
test('the subnets are large enough', () => {
  for (const s of all()) {
    const size = span(s.block)[1] - span(s.block)[0] + 1; const least = s.tier === 'private' ? 4096 : 256;
    assert.ok(size >= least, `${s.tier} ${s.zone} has ${size} addresses and needs ${least}`);
  }
});
test('each tier has the right way out, and no zone depends on the other', () => {
  for (const zone of ['a', 'b']) {
    assert.equal(pick('public', zone).default, 'internet-gateway', `public ${zone}`);
    assert.equal(pick('private', zone).default, `nat-${zone}`, `private ${zone}`);
    assert.equal(pick('data', zone).default, 'none', `data ${zone}`);
  }
});
```

```json solution
{
  "network": "10.40.0.0/16",
  "subnets": [
    { "tier": "public",  "zone": "a", "block": "10.40.0.0/24",  "default": "internet-gateway" },
    { "tier": "public",  "zone": "b", "block": "10.40.1.0/24",  "default": "internet-gateway" },
    { "tier": "private", "zone": "a", "block": "10.40.16.0/20", "default": "nat-a" },
    { "tier": "private", "zone": "b", "block": "10.40.32.0/20", "default": "nat-b" },
    { "tier": "data",    "zone": "a", "block": "10.40.48.0/24", "default": "none" },
    { "tier": "data",    "zone": "b", "block": "10.40.49.0/24", "default": "none" }
  ]
}
```

```json wrong | Picks 10.20.0.0/16, which is in the middle of the office range
{
  "network": "10.20.0.0/16",
  "subnets": [
    { "tier": "public",  "zone": "a", "block": "10.20.0.0/24",  "default": "internet-gateway" },
    { "tier": "public",  "zone": "b", "block": "10.20.1.0/24",  "default": "internet-gateway" },
    { "tier": "private", "zone": "a", "block": "10.20.16.0/20", "default": "nat-a" },
    { "tier": "private", "zone": "b", "block": "10.20.32.0/20", "default": "nat-b" },
    { "tier": "data",    "zone": "a", "block": "10.20.48.0/24", "default": "none" },
    { "tier": "data",    "zone": "b", "block": "10.20.49.0/24", "default": "none" }
  ]
}
```

```json wrong | Sends both zones out through one NAT gateway
{
  "network": "10.40.0.0/16",
  "subnets": [
    { "tier": "public",  "zone": "a", "block": "10.40.0.0/24",  "default": "internet-gateway" },
    { "tier": "public",  "zone": "b", "block": "10.40.1.0/24",  "default": "internet-gateway" },
    { "tier": "private", "zone": "a", "block": "10.40.16.0/20", "default": "nat-a" },
    { "tier": "private", "zone": "b", "block": "10.40.32.0/20", "default": "nat-a" },
    { "tier": "data",    "zone": "a", "block": "10.40.48.0/24", "default": "none" },
    { "tier": "data",    "zone": "b", "block": "10.40.49.0/24", "default": "none" }
  ]
}
```

hint: `10.16.0.0/12` runs from 10.16.0.0 to 10.31.255.255. Choose a second number that is outside it and is not 0.
hint: A `/20` holds 4,096 addresses and starts at a third number that is a multiple of 16: 0, 16, 32, 48 and so on. The small subnets must not sit inside one of them.
why: Two of these choices can never be changed quietly: the block of the network, and the size of a subnet that is in use. The other two show up on the worst day. With one NAT gateway for both zones, losing zone a also cuts zone b off from every partner API.
