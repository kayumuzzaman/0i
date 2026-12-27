---
title: Cross the network yourself
minutes: 60
goal: Find the address, address every frame along the way, count bytes as TCP does, survive a lost packet, and ask for the page on a connection that stays open.
---
This is the longest stretch of the journey, and the one where most of the waiting happens. You will play the computer, then a router, then the receiver at the other end. Nothing here touches the real network: the machines are small objects, so you can see every packet they send.

## code | lookup | Walk the four DNS steps
see: s09

Write `lookup(name, m)`. It tries the steps in the order of the chapter and stops at the first answer:

1. the browser's cache, `m.browser`
2. the hosts file, `m.hosts`
3. the operating system's cache, `m.os`
4. the DNS server, `m.askServer(name)`, which costs a trip over the network

A cached answer is good only while `m.now` is before its `until`. Return `{ ip, from }`, or `null` if nobody knows the name.

Then make the next lookup cheaper, the way Chrome does when it asks the operating system. The browser reaches the server through the operating system's `getaddrinfo`, which hands back the address but **not the time to live**:

- An answer from the server is stored in the operating system's cache until `m.now + ttl`.
- Whenever the browser gets an answer from the operating system, from its cache or from the server, it keeps its own copy for a fixed `COPY_SECONDS` (60) from that moment, because it cannot know the real time to live.
- The hosts file is never copied, so that a changed line works at once.

```ts setup
interface Answer { ip: string; until: number }
type From = 'browser' | 'hosts' | 'os' | 'server';
const COPY_SECONDS = 60; // Chromium's kCacheEntryTTLSeconds for answers from getaddrinfo
class Machine {
  now = 0;
  browser = new Map<string, Answer>();
  hosts = new Map<string, string>();
  os = new Map<string, Answer>();
  asked: string[] = [];
  constructor(private zone: Record<string, { ip: string; ttl: number }>) {}
  askServer(name: string): { ip: string; ttl: number } | null {
    this.asked.push(name);
    return this.zone[name] ?? null;
  }
}
```

```ts starter
function lookup(name: string, m: Machine): { ip: string; from: From } | null {
  const answer = m.askServer(name);
  return answer && { ip: answer.ip, from: 'server' };
}
```

```ts tests
const machine = () => new Machine({ 'google.com': { ip: '203.0.113.80', ttl: 300 } });
test('the first lookup asks the server, the second does not', () => {
  const m = machine();
  assert.deepEqual(lookup('google.com', m), { ip: '203.0.113.80', from: 'server' });
  assert.deepEqual(lookup('google.com', m), { ip: '203.0.113.80', from: 'browser' });
  assert.equal(m.asked.length, 1, 'questions sent over the network');
});
test('the browser\'s copy lasts 60 seconds, the operating system\'s the full time to live', () => {
  const m = machine();
  lookup('google.com', m); m.now = 59;
  assert.equal(lookup('google.com', m)?.from, 'browser');
  m.now = 60;
  assert.equal(lookup('google.com', m)?.from, 'os', 'getaddrinfo gave the browser no time to live, so its copy ends after 60 seconds');
  m.now = 300;
  assert.equal(lookup('google.com', m)?.from, 'server', 'at 300 seconds the operating system\'s answer is no longer good');
});
test('the hosts file beats the operating system\'s cache and is not copied', () => {
  const m = machine();
  m.os.set('google.com', { ip: '203.0.113.80', until: 999 }); m.hosts.set('google.com', '127.0.0.1');
  assert.deepEqual(lookup('google.com', m), { ip: '127.0.0.1', from: 'hosts' });
  m.hosts.delete('google.com');
  assert.equal(lookup('google.com', m)?.from, 'os', 'the old line of the hosts file still answers');
});
test('the browser\'s own cache is asked before the hosts file', () => {
  const m = machine();
  lookup('google.com', m); m.hosts.set('google.com', '127.0.0.1');
  assert.equal(lookup('google.com', m)?.from, 'browser', 'a new line in the hosts file waits until the browser\'s copy has run out');
  m.now = 60;
  assert.deepEqual(lookup('google.com', m), { ip: '127.0.0.1', from: 'hosts' });
});
test('a copy from the operating system lasts 60 seconds, whatever time it had left', () => {
  const m = machine();
  m.os.set('google.com', { ip: '203.0.113.9', until: 100 }); m.now = 90;
  assert.equal(lookup('google.com', m)?.from, 'os');
  m.now = 149;
  assert.deepEqual(lookup('google.com', m), { ip: '203.0.113.9', from: 'browser' }, 'the browser never learned that the answer ran out at 100');
  m.now = 150;
  assert.deepEqual(lookup('google.com', m), { ip: '203.0.113.80', from: 'server' }, 'the copy made at 90 ends at 150');
});
test('an unknown name is null', () => { assert.equal(lookup('gogle.example', machine()), null); });
test('an answer from the server is kept by the operating system as well', () => {
  const m = machine();
  lookup('google.com', m);
  m.browser.clear();
  assert.equal(lookup('google.com', m)?.from, 'os', 'another browser on this machine needs no trip over the network');
});
```

```ts solution
function lookup(name: string, m: Machine): { ip: string; from: From } | null {
  const inBrowser = m.browser.get(name);
  if (inBrowser && m.now < inBrowser.until) return { ip: inBrowser.ip, from: 'browser' };
  const inHosts = m.hosts.get(name);
  if (inHosts) return { ip: inHosts, from: 'hosts' };
  const copy = (ip: string) => m.browser.set(name, { ip, until: m.now + COPY_SECONDS });
  const inOs = m.os.get(name);
  if (inOs && m.now < inOs.until) {
    copy(inOs.ip);
    return { ip: inOs.ip, from: 'os' };
  }
  const answer = m.askServer(name);
  if (!answer) return null;
  m.os.set(name, { ip: answer.ip, until: m.now + answer.ttl });
  copy(answer.ip);
  return { ip: answer.ip, from: 'server' };
}
```

```ts wrong | Gives the browser's copy the operating system's end time, which getaddrinfo never tells it
function lookup(name: string, m: Machine): { ip: string; from: From } | null {
  const b = m.browser.get(name);
  if (b && m.now < b.until) return { ip: b.ip, from: 'browser' };
  const h = m.hosts.get(name);
  if (h) return { ip: h, from: 'hosts' };
  const o = m.os.get(name);
  if (o && m.now < o.until) { m.browser.set(name, o); return { ip: o.ip, from: 'os' }; }
  const a = m.askServer(name);
  if (!a) return null;
  const stored = { ip: a.ip, until: m.now + a.ttl };
  m.os.set(name, stored); m.browser.set(name, stored);
  return { ip: a.ip, from: 'server' };
}
```

```ts wrong | Copies an answer from the server but not one from the operating system's cache
function lookup(name: string, m: Machine): { ip: string; from: From } | null {
  const b = m.browser.get(name);
  if (b && m.now < b.until) return { ip: b.ip, from: 'browser' };
  const h = m.hosts.get(name);
  if (h) return { ip: h, from: 'hosts' };
  const o = m.os.get(name);
  if (o && m.now < o.until) return { ip: o.ip, from: 'os' };
  const a = m.askServer(name);
  if (!a) return null;
  m.os.set(name, { ip: a.ip, until: m.now + a.ttl }); m.browser.set(name, { ip: a.ip, until: m.now + COPY_SECONDS });
  return { ip: a.ip, from: 'server' };
}
```

```ts wrong | Never checks whether a cached answer has run out
function lookup(name: string, m: Machine): { ip: string; from: From } | null {
  const b = m.browser.get(name); if (b) return { ip: b.ip, from: 'browser' };
  const h = m.hosts.get(name); if (h) return { ip: h, from: 'hosts' };
  const o = m.os.get(name); if (o) { m.browser.set(name, { ip: o.ip, until: m.now + COPY_SECONDS }); return { ip: o.ip, from: 'os' }; }
  const a = m.askServer(name); if (!a) return null;
  m.os.set(name, { ip: a.ip, until: m.now + a.ttl }); m.browser.set(name, { ip: a.ip, until: m.now + COPY_SECONDS });
  return { ip: a.ip, from: 'server' };
}
```

hint: Write the four steps as four `if` blocks that return. An expired entry simply does not match, so the walk goes on.
hint: Store `until`, a moment in time. The operating system's entry ends at `m.now + ttl`, the browser's copy at `m.now + COPY_SECONDS`, because the browser never sees the ttl.
why: Each cache is a promise that an address may be out of date for a while. Through the operating system, Chrome cannot see the time to live, so after a site moves to a new server the wait can reach the operating system's time to live plus the browser's 60 seconds. With its own resolver or DNS over HTTPS, Chrome sees the record and keeps its time to live instead, with a minimum of 60 seconds.

## code | hops | Address the frame at every hop
see: s10

A packet carries IP addresses, and each frame around it carries hardware (MAC) addresses. Write two functions.

`send(node, packet)` returns the frame that leaves this machine:

- If `packet.to` is in the node's own subnet, the next stop is the destination itself. Otherwise it is `node.gateway`.
- Take the next stop's MAC address from `node.arp`. If it is not there, ask everybody with `node.whoHas(ip)` and remember the answer. If nobody answers, return `null`.

`relay(node, packet)` is what a router does. It lowers `ttl` by one, returns `null` when that reaches 0, and otherwise sends the packet on. It works on a copy and leaves the packet it was given alone.

```ts setup
interface Packet { from: string; to: string; ttl: number }
interface Frame { fromMac: string; toMac: string; packet: Packet }
const toNumber = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
function inSubnet(ip: string, subnet: string): boolean {
  const [start, bits] = subnet.split('/');
  const size = 2 ** (32 - Number(bits));
  return Math.floor(toNumber(ip) / size) === Math.floor(toNumber(start) / size);
}
class Device {
  arp = new Map<string, string>();
  broadcasts: string[] = [];
  constructor(readonly mac: string, readonly subnet: string, readonly gateway: string, private neighbors: Record<string, string>) {}
  whoHas(ip: string): string | undefined { this.broadcasts.push(ip); return this.neighbors[ip]; }
}
```

```ts starter
function send(node: Device, packet: Packet): Frame | null {
  const toMac = node.whoHas(packet.to);
  return toMac ? { fromMac: node.mac, toMac, packet } : null;
}

function relay(node: Device, packet: Packet): Frame | null {
  return send(node, packet);
}
```

```ts tests
const GOOGLE = '203.0.113.80';
const laptop = () => new Device('mac-laptop', '192.168.1.0/24', '192.168.1.1', { '192.168.1.1': 'mac-home-router', '192.168.1.7': 'mac-printer' });
const home = () => new Device('mac-home-router-outside', '198.51.100.0/24', '198.51.100.1', { '198.51.100.1': 'mac-provider' });
const provider = () => new Device('mac-provider-far-side', '203.0.113.0/24', '203.0.113.1', { [GOOGLE]: 'mac-google' });
const packet: Packet = { from: '192.168.1.20', to: GOOGLE, ttl: 64 };
test('a printer in the same subnet is addressed directly', () => {
  assert.equal(send(laptop(), { ...packet, to: '192.168.1.7' })?.toMac, 'mac-printer');
});
test('a packet for Google goes to the home router first', () => {
  const node = laptop();
  assert.deepEqual(send(node, packet), { fromMac: 'mac-laptop', toMac: 'mac-home-router', packet }, 'only the frame names the router; the packet still names Google');
  assert.deepEqual(node.broadcasts, ['192.168.1.1'], 'Google cannot hear a broadcast in your living room');
});
test('the second packet finds the address in the ARP cache', () => {
  const node = laptop(); send(node, packet); send(node, packet);
  assert.equal(node.broadcasts.length, 1, 'broadcasts');
  assert.equal(send(node, { ...packet, to: '198.51.100.9' })?.toMac, 'mac-home-router');
  assert.equal(node.broadcasts.length, 1, 'another far address goes to the same router, whose MAC address you already know');
});
test('at every hop the frame changes and the IP addresses stay', () => {
  const one = send(laptop(), packet); const two = relay(home(), one!.packet); const three = relay(provider(), two!.packet);
  assert.deepEqual([one, two, three].map((f) => f?.toMac), ['mac-home-router', 'mac-provider', 'mac-google']);
  assert.deepEqual([one, two, three].map((f) => f?.packet.ttl), [64, 63, 62], 'TTL after each hop');
  assert.equal(three?.packet.from, '192.168.1.20'); assert.equal(three?.packet.to, GOOGLE);
  assert.equal(packet.ttl, 64, 'the first packet was changed');
});
test('a packet that has used up its hops is dropped', () => {
  assert.equal(relay(home(), { ...packet, ttl: 1 }), null);
  assert.equal(relay(home(), { ...packet, ttl: 2 })?.packet.ttl, 1);
});
test('nobody answers for an address that is not there', () => { assert.equal(send(laptop(), { ...packet, to: '192.168.1.99' }), null); });
```

```ts solution
function send(node: Device, packet: Packet): Frame | null {
  const next = inSubnet(packet.to, node.subnet) ? packet.to : node.gateway;
  const toMac = node.arp.get(next) ?? node.whoHas(next);
  if (!toMac) return null;
  node.arp.set(next, toMac);
  return { fromMac: node.mac, toMac, packet };
}

function relay(node: Device, packet: Packet): Frame | null {
  const ttl = packet.ttl - 1;
  return ttl <= 0 ? null : send(node, { ...packet, ttl });
}
```

```ts wrong | Writes the router's address into the packet, so nobody knows that it was for Google
function send(node: Device, packet: Packet): Frame | null {
  const next = inSubnet(packet.to, node.subnet) ? packet.to : node.gateway;
  const toMac = node.arp.get(next) ?? node.whoHas(next);
  if (!toMac) return null;
  node.arp.set(next, toMac);
  return { fromMac: node.mac, toMac, packet: { ...packet, to: next } };
}
function relay(node: Device, packet: Packet): Frame | null {
  return packet.ttl <= 1 ? null : send(node, { ...packet, ttl: packet.ttl - 1 });
}
```

```ts wrong | Forwards a packet with no hops left, so a loop never ends
function send(node: Device, packet: Packet): Frame | null {
  const next = inSubnet(packet.to, node.subnet) ? packet.to : node.gateway;
  const toMac = node.arp.get(next) ?? node.whoHas(next);
  if (!toMac) return null;
  node.arp.set(next, toMac);
  return { fromMac: node.mac, toMac, packet };
}
function relay(node: Device, packet: Packet): Frame | null {
  return packet.ttl < 0 ? null : send(node, { ...packet, ttl: packet.ttl - 1 });
}
```

hint: `inSubnet(ip, subnet)` is given. Use it once to choose between the destination and the gateway.
hint: `{ ...packet, ttl: packet.ttl - 1 }` makes a changed copy.
why: The two kinds of address answer two questions: where in the end, and where next. The real home router also swaps your private address for its public one, a step called NAT that this model leaves out.

## code | receiver | Count bytes like TCP
see: s13

You are the server. Segments arrive, sometimes out of order or twice. Finish `receive(segment)`. It returns the acknowledgment number: the next sequence number you expect.

- `SYN` carries the client's first number x and uses up one number, so you answer x + 1. `FIN` uses up one number too.
- Data uses up one number per character here.
- A segment that arrives too early is kept until the gap is filled. Until then you repeat the old number.
- A segment you already have is not added again. That includes the SYN: a second copy of it changes nothing.

`text` holds all data received so far without a gap. Segments never overlap in part.

```ts setup
interface Segment { seq: number; syn?: boolean; fin?: boolean; data?: string }
```

```ts starter
class Receiver {
  text = '';
  private expected = 0;

  receive(segment: Segment): number {
    this.text += segment.data ?? '';
    this.expected = segment.seq + (segment.data ?? '').length;
    return this.expected;
  }
}
```

```ts tests
function open(x: number) { const r = new Receiver(); assert.equal(r.receive({ seq: x, syn: true }), x + 1, 'the answer to SYN is x + 1'); return r; }
test('the SYN is acknowledged with x + 1', () => { open(1000); open(77); });
test('N bytes of data move the number up by N', () => {
  const r = open(1000);
  assert.equal(r.receive({ seq: 1001, data: 'GET / HTTP' }), 1011);
  assert.equal(r.receive({ seq: 1011, data: '/1.1' }), 1015);
  assert.equal(r.text, 'GET / HTTP/1.1');
});
test('a gap keeps the number where it is, and filling it moves past everything', () => {
  const r = open(0);
  assert.equal(r.receive({ seq: 1, data: 'aaa' }), 4);
  assert.equal(r.receive({ seq: 7, data: 'ccc' }), 4, 'bytes 4 to 6 are missing, so 4 is still the next one expected');
  assert.equal(r.receive({ seq: 10, data: 'ddd' }), 4);
  assert.equal(r.text, 'aaa', 'the program must not see data after a gap');
  assert.equal(r.receive({ seq: 4, data: 'bbb' }), 13, 'the kept segments count now');
  assert.equal(r.text, 'aaabbbcccddd');
});
test('a segment that arrives twice is acknowledged again and added once', () => {
  const r = open(0);
  r.receive({ seq: 1, data: 'abc' });
  assert.equal(r.receive({ seq: 1, data: 'abc' }), 4);
  assert.equal(r.text, 'abc');
});
test('a SYN that arrives a second time does not start the count again', () => {
  const r = open(0);
  r.receive({ seq: 1, data: 'abc' });
  assert.equal(r.receive({ seq: 0, syn: true }), 4, 'the network delivered an old copy of the first segment');
  assert.equal(r.receive({ seq: 4, data: 'def' }), 7);
  assert.equal(r.text, 'abcdef');
});
test('FIN uses up one number, but only after everything before it', () => {
  const r = open(0);
  assert.equal(r.receive({ seq: 4, fin: true }), 1, 'three bytes are still missing');
  assert.equal(r.receive({ seq: 1, data: 'bye' }), 5);
});
```

```ts solution
class Receiver {
  text = '';
  private expected = 0;
  private open = false;
  private early = new Map<number, Segment>();

  receive(segment: Segment): number {
    if (segment.syn) {
      if (!this.open) this.expected = segment.seq + 1; // a repeated SYN is old news
      this.open = true;
      return this.expected;
    }
    if (segment.seq >= this.expected) this.early.set(segment.seq, segment);
    for (let next = this.early.get(this.expected); next; next = this.early.get(this.expected)) {
      this.early.delete(this.expected);
      this.text += next.data ?? '';
      this.expected += (next.data ?? '').length + (next.fin ? 1 : 0);
    }
    return this.expected;
  }
}
```

```ts wrong | Acknowledges whatever arrived last, so the sender never learns about the gap
class Receiver {
  text = '';
  private seen = new Map<number, string>();
  receive(segment: Segment): number {
    this.seen.set(segment.seq, segment.data ?? '');
    this.text = [...this.seen].sort((a, b) => a[0] - b[0]).map(([, data]) => data).join('');
    return segment.seq + (segment.data ?? '').length + (segment.syn || segment.fin ? 1 : 0);
  }
}
```

```ts wrong | Throws early segments away, so everything after a loss must be sent again
class Receiver {
  text = '';
  private expected = 0;
  receive(segment: Segment): number {
    if (segment.syn) this.expected = segment.seq + 1;
    else if (segment.seq === this.expected) {
      this.text += segment.data ?? '';
      this.expected += (segment.data ?? '').length + (segment.fin ? 1 : 0);
    }
    return this.expected;
  }
}
```

hint: Keep early segments in a `Map` with their sequence number as the key.
hint: After each arrival, ask the map again and again for the segment that starts at the expected number.
why: The repeated number is the alarm. A sender that sees the same acknowledgment several times knows which byte is missing and sends that segment again at once, without waiting for a timer.

## order | tls | Put a TLS 1.3 handshake in order
see: s14

The TCP connection is open. Order the steps until the first request leaves. Each side can use only what it already has.

step: The client sends ClientHello with its half of the key exchange
step: The server sends ServerHello with its half of the key exchange
step: Both sides compute the same keys, each on its own machine
step: The server sends its certificate, already encrypted
step: The server sends CertificateVerify, a signature over the handshake so far, and Finished
step: The client checks the certificate and the signature, and sends its own Finished
step: The client sends `GET /`, encrypted

hint: Nothing can be encrypted before both halves of the key exchange are known.
hint: The signature covers what came before it, so the certificate goes first.
why: The certificate is public, so a copy proves nothing. The signature over this handshake is the proof, because only the owner of the private key can make it. In TLS 1.2 the certificate crossed the network readable, and the handshake took one round trip more.

## code | window | React to a dropped packet
see: s15

Rebuild the chart of the chapter. `nextRound(state, lost)` returns the state for the next round trip, following classic Reno:

- If a packet was lost, the threshold becomes half the window, rounded down and at least 2, and the window becomes that threshold.
- Otherwise, below the threshold the window doubles, but does not jump past the threshold.
- Otherwise, the window grows by 1.

Then write `roundsFor(segments, start)`: how many round trips it takes to send that many segments when nothing is lost, with a first window of `start` and a threshold of 16.

```ts setup
interface State { window: number; threshold: number }
```

```ts starter
function nextRound(state: State, lost: boolean): State {
  return { ...state, window: state.window * 2 };
}

function roundsFor(segments: number, start: number): number {
  return Math.ceil(segments / start);
}
```

```ts tests
function windows(rounds: number, lostIn: number, state: State = { window: 1, threshold: 16 }): number[] {
  const seen = [state.window];
  for (let i = 0; i < rounds; i += 1) { state = nextRound(state, i === lostIn); seen.push(state.window); }
  return seen;
}
test('slow start doubles up to the threshold, then grows by one', () => {
  assert.deepEqual(windows(7, -1), [1, 2, 4, 8, 16, 17, 18, 19]);
});
test('the whole chart: a packet is dropped at a window of 22', () => {
  assert.deepEqual(windows(16, 10), [1, 2, 4, 8, 16, 17, 18, 19, 20, 21, 22, 11, 12, 13, 14, 15, 16], 'after the cut the threshold is 11, so the window grows by one and does not double');
});
test('doubling stops at a threshold that is not a power of two', () => {
  assert.deepEqual(windows(6, -1, { window: 1, threshold: 11 }), [1, 2, 4, 8, 11, 12, 13]);
});
test('a loss with a tiny window does not stop the sender', () => {
  assert.deepEqual(nextRound({ window: 2, threshold: 16 }, true), { window: 2, threshold: 2 });
});
test('a 60-segment page takes 7 round trips from 1, and 4 from 10', () => {
  assert.equal(roundsFor(60, 1), 7, '1 + 2 + 4 + 8 + 16 + 17 is only 48');
  assert.equal(roundsFor(60, 10), 4, '10 + 16 + 17 + 18 is 61');
  assert.equal(roundsFor(1, 1), 1);
});
```

```ts solution
function nextRound({ window, threshold }: State, lost: boolean): State {
  if (lost) {
    const half = Math.max(2, Math.floor(window / 2));
    return { window: half, threshold: half };
  }
  if (window < threshold) return { window: Math.min(window * 2, threshold), threshold };
  return { window: window + 1, threshold };
}

function roundsFor(segments: number, start: number): number {
  let state: State = { window: start, threshold: 16 };
  let rounds = 1;
  for (let sent = start; sent < segments; sent += state.window) {
    state = nextRound(state, false);
    rounds += 1;
  }
  return rounds;
}
```

```ts wrong | Cuts the window but leaves the threshold, so it races back into the congestion
function nextRound({ window, threshold }: State, lost: boolean): State {
  if (lost) return { window: Math.max(2, Math.floor(window / 2)), threshold };
  return { window: window < threshold ? Math.min(window * 2, threshold) : window + 1, threshold };
}
function roundsFor(segments: number, start: number): number {
  let state: State = { window: start, threshold: 16 }; let rounds = 1; let sent = start;
  while (sent < segments) { state = nextRound(state, false); sent += state.window; rounds += 1; }
  return rounds;
}
```

```ts wrong | Doubles without looking at the threshold first
function nextRound({ window, threshold }: State, lost: boolean): State {
  if (lost) { const half = Math.max(2, Math.floor(window / 2)); return { window: half, threshold: half }; }
  return { window: window < threshold ? window * 2 : window + 1, threshold };
}
function roundsFor(segments: number, start: number): number {
  let state: State = { window: start, threshold: 16 }; let rounds = 1; let sent = start;
  while (sent < segments) { state = nextRound(state, false); sent += state.window; rounds += 1; }
  return rounds;
}
```

hint: The three rules are three `return` lines. Test for the loss first.
hint: In `roundsFor`, the first round sends `start` segments. Keep adding windows until the total reaches the number of segments.
why: A new connection is slow because it is new, not because the line is. That is why browsers keep connections open, why today's systems start at about 10 segments instead of 1, and why a page that fits into the first window or two feels instant.

## text | request | Ask twice on one connection
see: s16

The browser has the home page of `www.google.com` in its cache, saved with the header `ETag: "page-7"`. Now it needs two things over **one** connection: first the page `/` again, but only if it has changed, and then the picture `/logo.png`. After the picture, the server should close the connection.

The two requests below have four faults between them. Repair them. End each block of headers with a blank line; the one after the last request may be left out.

```http starter
GET / HTTP/1.1
Host: www.google.com
ETag: "page-7"
Connection: close
GET /logo.png HTTP/1.1
Accept: image/*
```

```ts tests
const requests = answer.trim().replace(/\r/g, '').split(/\n[ \t]*\n+/).map((block) => {
  const [first, ...lines] = block.split('\n');
  const headers = lines.map((l) => { const at = l.indexOf(':'); return [l.slice(0, at).trim().toLowerCase(), l.slice(at + 1).trim(), l] as const; });
  return { first, headers, get: (name: string) => headers.find(([n]) => n === name)?.[1] };
});
const [page, logo] = requests;
test('a blank line separates the two requests', () => {
  assert.equal(requests.length, 2, 'without a blank line, the server reads the second request as headers of the first');
  for (const r of requests) for (const [name, , line] of r.headers) assert.match(name, /^[\w-]+$/, `"${line}" is not a header line`);
});
test('the first asks for the page, the second for the picture', () => {
  assert.equal(page.first, 'GET / HTTP/1.1'); assert.equal(logo?.first, 'GET /logo.png HTTP/1.1');
});
test('every request names its site', () => {
  assert.equal(page.get('host'), 'www.google.com'); assert.equal(logo?.get('host'), 'www.google.com', 'the server does not remember the Host of the request before');
});
test('the page is asked for only if it has changed', () => {
  assert.equal(page.get('if-none-match'), '"page-7"', 'ETag is what a server sends. The browser sends the saved value back under another name, with its quotes');
  assert.ok(!page.get('etag'), 'ETag does not belong in a request');
  assert.ok(!logo?.get('if-none-match'), 'the browser has no saved copy of the picture, and "page-7" names a version of the page');
});
test('the connection stays open for the picture and closes after it', () => {
  assert.notEqual(page.get('connection')?.toLowerCase(), 'close', 'the server would close before it reads the second request');
  assert.equal(logo?.get('connection')?.toLowerCase(), 'close');
});
```

```http solution
GET / HTTP/1.1
Host: www.google.com
If-None-Match: "page-7"

GET /logo.png HTTP/1.1
Host: www.google.com
Accept: image/*
Connection: close
```

```http wrong | Closes the connection after the page, so the picture is never asked for
GET / HTTP/1.1
Host: www.google.com
If-None-Match: "page-7"
Connection: close

GET /logo.png HTTP/1.1
Host: www.google.com
Accept: image/*
Connection: close
```

```http wrong | Repeats the page's tag for the picture, which has never been saved
GET / HTTP/1.1
Host: www.google.com
If-None-Match: "page-7"

GET /logo.png HTTP/1.1
Host: www.google.com
If-None-Match: "page-7"
Connection: close
```

```http wrong | Names the site only once
GET / HTTP/1.1
Host: www.google.com
If-None-Match: "page-7"

GET /logo.png HTTP/1.1
Accept: image/*
Connection: close
```

hint: HTTP/1.1 keeps a connection open unless somebody says `Connection: close`. Move that line to the last request.
hint: The header that carries a saved ETag back is `If-None-Match`.
why: If the page is unchanged, the answer is `304 Not Modified` with no body, and the second request skips the DNS lookup, the TCP handshake and the TLS handshake. Almost everything in this lab happens once per connection, so the cheapest connection is the one you already have.
