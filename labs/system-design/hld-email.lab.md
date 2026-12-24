---
title: Judge a message, then run the outgoing queue
minutes: 35
goal: Apply DMARC the way a receiver should, answer SMTP replies correctly, and keep one dead domain from delaying everyone else's mail.
---
Your mail service stands on both sides of strangers. Coming in, you decide what a message's authentication results mean. Going out, you read three-digit replies from servers you do not control, and one very large one has just stopped answering.

## code | dmarc | Decide what DMARC says
see: trust

SPF and DKIM have already been checked. Write `verdict(m, policy)`, returning `{ dmarc, action }`:

- DMARC passes if SPF passed for a domain **aligned** with `from`, or DKIM passed for an aligned domain. Here two domains are aligned when `org` gives the same result for both.
- A pass is `'inbox'`.
- A fail follows the policy: `'none'` is `'inbox'`, `'quarantine'` is `'spam'`.
- A fail under `'reject'` is `'reject'` only if the content looks suspicious too (`suspicious: true`). On the policy alone it is `'spam'`, as RFC 9989 asks, because mailing lists break honest mail.

```ts setup
type Message = {
  from: string;                                    // the domain the reader sees
  spf: { pass: boolean; domain: string };          // the envelope sender's domain
  dkim: { pass: boolean; domain: string };         // the signing domain
  suspicious: boolean;
};
type Policy = 'none' | 'quarantine' | 'reject';
type Verdict = { dmarc: 'pass' | 'fail'; action: 'inbox' | 'spam' | 'reject' };
// Enough for this lab: the last two labels of a name.
const org = (domain: string) => domain.split('.').slice(-2).join('.');
```

```ts starter
function verdict(m: Message, policy: Policy): Verdict {
  const pass = m.spf.pass || m.dkim.pass;
  return { dmarc: pass ? 'pass' : 'fail', action: pass ? 'inbox' : 'reject' };
}
```

```ts tests
const msg = (spfPass: boolean, spfDomain: string, dkimPass: boolean, dkimDomain: string, suspicious = false): Message =>
  ({ from: 'shop.example', spf: { pass: spfPass, domain: spfDomain }, dkim: { pass: dkimPass, domain: dkimDomain }, suspicious });
test('forwarded mail: SPF breaks, DKIM carries it through', () => {
  assert.deepEqual(verdict(msg(false, 'shop.example', true, 'shop.example'), 'reject'), { dmarc: 'pass', action: 'inbox' });
});
test('a subdomain is aligned', () => {
  assert.equal(verdict(msg(true, 'bounce.shop.example', false, ''), 'reject').dmarc, 'pass');
});
test("passing for somebody else's domain is not enough", () => {
  assert.equal(verdict(msg(true, 'attacker.test', true, 'attacker.test'), 'quarantine').dmarc, 'fail');
});
test('policy none only watches, quarantine goes to spam', () => {
  const forged = msg(false, 'shop.example', false, '');
  assert.equal(verdict(forged, 'none').action, 'inbox');
  assert.equal(verdict(forged, 'quarantine').action, 'spam');
});
test('a mailing list copy is not rejected on the policy alone', () => {
  assert.equal(verdict(msg(true, 'lists.test', false, 'shop.example'), 'reject').action, 'spam');
});
test('a forgery that also looks like spam is refused', () => {
  assert.equal(verdict(msg(false, 'shop.example', false, '', true), 'reject').action, 'reject');
});
test('quarantine means spam, even when the content looks suspicious', () => {
  assert.equal(verdict(msg(false, 'shop.example', false, '', true), 'quarantine').action, 'spam');
});
```

```ts solution
function verdict(m: Message, policy: Policy): Verdict {
  const aligned = (d: string) => org(d) === org(m.from);
  const pass = (m.spf.pass && aligned(m.spf.domain)) || (m.dkim.pass && aligned(m.dkim.domain));
  if (pass) return { dmarc: 'pass', action: 'inbox' };
  if (policy === 'none') return { dmarc: 'fail', action: 'inbox' };
  const action = policy === 'reject' && m.suspicious ? 'reject' : 'spam';
  return { dmarc: 'fail', action };
}
```

```ts wrong | Accepts any pass, whoever it is for
function verdict(m: Message, policy: Policy): Verdict {
  if (m.spf.pass || m.dkim.pass) return { dmarc: 'pass', action: 'inbox' };
  if (policy === 'none') return { dmarc: 'fail', action: 'inbox' };
  return { dmarc: 'fail', action: policy === 'reject' && m.suspicious ? 'reject' : 'spam' };
}
```

```ts wrong | Requires both SPF and DKIM, which loses all forwarded mail
function verdict(m: Message, policy: Policy): Verdict {
  const aligned = (d: string) => org(d) === org(m.from);
  if (m.spf.pass && aligned(m.spf.domain) && m.dkim.pass && aligned(m.dkim.domain)) return { dmarc: 'pass', action: 'inbox' };
  if (policy === 'none') return { dmarc: 'fail', action: 'inbox' };
  return { dmarc: 'fail', action: policy === 'reject' && m.suspicious ? 'reject' : 'spam' };
}
```

hint: A result counts only if it passed **and** its domain is aligned. One such result is enough.
why: A pass for the attacker's own domain proves nothing about the name the reader sees. Alignment is what ties the two checks to `From:`.

## code | reply | Read the reply code
see: sending

Your server sent a message and got an SMTP reply such as `451 try again later`. Write `next(reply, hoursQueued)`:

- a 2xx reply: `'delivered'`;
- a 5xx reply: `'bounce'`, at once;
- a 4xx reply: `'retry'`, until the message has waited 120 hours (5 days), then `'bounce'`.

```ts starter
function next(reply: string, hoursQueued: number): 'delivered' | 'retry' | 'bounce' {
  return reply.startsWith('250') ? 'delivered' : 'bounce';
}
```

```ts tests
test('250 means the other server now owns the message', () => {
  assert.equal(next('250 OK queued as 7f3a91c2', 0), 'delivered');
});
test('a greylisting refusal is kept and retried', () => {
  assert.equal(next('451 try again later', 0), 'retry');
  assert.equal(next('421 busy', 96), 'retry', 'still retrying after four days');
});
test('a permanent refusal bounces at once', () => {
  assert.equal(next('550 no such user', 0), 'bounce');
});
test('after five days it gives up', () => {
  assert.equal(next('451 try again later', 120), 'bounce');
});
```

```ts solution
function next(reply: string, hoursQueued: number): 'delivered' | 'retry' | 'bounce' {
  if (reply.startsWith('2')) return 'delivered';
  if (reply.startsWith('4') && hoursQueued < 120) return 'retry';
  return 'bounce';
}
```

```ts wrong | Retries everything that failed, including addresses that do not exist
function next(reply: string, hoursQueued: number): 'delivered' | 'retry' | 'bounce' {
  if (reply.startsWith('2')) return 'delivered';
  return hoursQueued < 120 ? 'retry' : 'bounce';
}
```

hint: The first digit is all you need.
why: Retrying a 550 again and again is how a sender loses its reputation, and bouncing a 451 is how it loses mail.

## code | per-domain | Keep a dead domain from taking every connection
see: sending

Outgoing mail shares 200 connections. Write the class `Scheduler`.

- `take()` removes and returns the next queued item that may start now: the oldest one whose domain has fewer than `perDomain` connections open and is not down. It returns `null` if nothing may start, including when `total` connections are already open.
- `done(domain, timedOut)` frees one connection. After 5 timeouts **in a row** the domain is down. An attempt that does not time out clears the count and brings the domain back.

```ts setup
type Mail = { id: number; domain: string };
```

```ts starter
class Scheduler {
  private queue: Mail[] = [];
  private open = 0;
  constructor(private total: number, private perDomain: number) {}

  add(mail: Mail): void { this.queue.push(mail); }

  take(): Mail | null {
    if (this.open >= this.total) return null;
    const mail = this.queue.shift() ?? null;
    if (mail) this.open += 1;
    return mail;
  }

  done(domain: string, timedOut: boolean): void {
    this.open -= 1;
  }
}
```

```ts tests
const fill = (s: Scheduler, domain: string, n: number, from = 0) => { for (let i = 0; i < n; i += 1) s.add({ id: from + i, domain }); };
const drain = (s: Scheduler) => { const out: Mail[] = []; for (let m = s.take(); m; m = s.take()) out.push(m); return out; };
test('one domain cannot use more than its limit, and others pass it', () => {
  const s = new Scheduler(10, 3);
  fill(s, 'big.example', 50); fill(s, 'small.example', 2, 100);
  assert.deepEqual(drain(s).map((m) => m.id), [0, 1, 2, 100, 101]);
});
test('a finished attempt frees a place for the same domain', () => {
  const s = new Scheduler(10, 3);
  fill(s, 'big.example', 5);
  drain(s);
  s.done('big.example', false);
  assert.equal(s.take()?.id, 3);
});
test('the total limit still holds', () => {
  const s = new Scheduler(4, 3);
  fill(s, 'a.example', 3); fill(s, 'b.example', 3, 10);
  assert.equal(drain(s).length, 4);
});
test('five timeouts in a row park the domain', () => {
  const s = new Scheduler(10, 5);
  fill(s, 'dead.example', 20); fill(s, 'ok.example', 1, 100);
  drain(s);
  for (let i = 0; i < 5; i += 1) s.done('dead.example', true);
  assert.equal(s.take(), null, 'a domain marked down was tried again');
});
test('an answer clears the count', () => {
  const s = new Scheduler(1, 1);
  fill(s, 'slow.example', 12);
  for (let i = 0; i < 10; i += 1) { s.take(); s.done('slow.example', i !== 4); if (i === 4) break; }
  for (let i = 0; i < 4; i += 1) { s.take(); s.done('slow.example', true); }
  assert.ok(s.take() !== null, 'four timeouts after an answer are not five in a row');
});
test('a late answer brings a parked domain back', () => {
  const s = new Scheduler(10, 6);
  for (let id = 1; id <= 7; id += 1) s.add({ id, domain: 'big.example' });
  for (let i = 0; i < 6; i += 1) s.take();
  for (let i = 0; i < 5; i += 1) s.done('big.example', true);
  assert.equal(s.take(), null, 'the domain is down');
  s.done('big.example', false);
  assert.equal(s.take()?.id, 7, 'an attempt that did not time out brings the domain back');
});
```

```ts solution
class Scheduler {
  private queue: Mail[] = [];
  private open = 0;
  private busy = new Map<string, number>();
  private timeouts = new Map<string, number>();
  constructor(private total: number, private perDomain: number) {}

  add(mail: Mail): void { this.queue.push(mail); }

  take(): Mail | null {
    if (this.open >= this.total) return null;
    const i = this.queue.findIndex((m) =>
      (this.busy.get(m.domain) ?? 0) < this.perDomain && (this.timeouts.get(m.domain) ?? 0) < 5);
    if (i < 0) return null;
    const [mail] = this.queue.splice(i, 1);
    this.open += 1;
    this.busy.set(mail.domain, (this.busy.get(mail.domain) ?? 0) + 1);
    return mail;
  }

  done(domain: string, timedOut: boolean): void {
    this.open -= 1;
    this.busy.set(domain, (this.busy.get(domain) ?? 1) - 1);
    this.timeouts.set(domain, timedOut ? (this.timeouts.get(domain) ?? 0) + 1 : 0);
  }
}
```

```ts wrong | Limits each domain but keeps trying the dead one
class Scheduler {
  private queue: Mail[] = [];
  private open = 0;
  private busy = new Map<string, number>();
  constructor(private total: number, private perDomain: number) {}
  add(mail: Mail): void { this.queue.push(mail); }
  take(): Mail | null {
    if (this.open >= this.total) return null;
    const i = this.queue.findIndex((m) => (this.busy.get(m.domain) ?? 0) < this.perDomain);
    if (i < 0) return null;
    const [mail] = this.queue.splice(i, 1);
    this.open += 1;
    this.busy.set(mail.domain, (this.busy.get(mail.domain) ?? 0) + 1);
    return mail;
  }
  done(domain: string, timedOut: boolean): void { this.open -= 1; this.busy.set(domain, (this.busy.get(domain) ?? 1) - 1); }
}
```

```ts wrong | Stops at the head of the queue when its domain is full
class Scheduler {
  private queue: Mail[] = [];
  private open = 0;
  private busy = new Map<string, number>();
  private timeouts = new Map<string, number>();
  constructor(private total: number, private perDomain: number) {}
  add(mail: Mail): void { this.queue.push(mail); }
  take(): Mail | null {
    const m = this.queue[0];
    if (!m || this.open >= this.total || (this.busy.get(m.domain) ?? 0) >= this.perDomain || (this.timeouts.get(m.domain) ?? 0) >= 5) return null;
    this.queue.shift(); this.open += 1; this.busy.set(m.domain, (this.busy.get(m.domain) ?? 0) + 1);
    return m;
  }
  done(domain: string, timedOut: boolean): void {
    this.open -= 1; this.busy.set(domain, (this.busy.get(domain) ?? 1) - 1);
    this.timeouts.set(domain, timedOut ? (this.timeouts.get(domain) ?? 0) + 1 : 0);
  }
}
```

```ts wrong | Parks a domain for good
class Scheduler {
  private queue: Mail[] = [];
  private open = 0;
  private busy = new Map<string, number>();
  private timeouts = new Map<string, number>();
  private down = new Set<string>();
  constructor(private total: number, private perDomain: number) {}

  add(mail: Mail): void { this.queue.push(mail); }

  take(): Mail | null {
    if (this.open >= this.total) return null;
    const i = this.queue.findIndex((m) => (this.busy.get(m.domain) ?? 0) < this.perDomain && !this.down.has(m.domain));
    if (i < 0) return null;
    const [mail] = this.queue.splice(i, 1) as [Mail];
    this.open += 1;
    this.busy.set(mail.domain, (this.busy.get(mail.domain) ?? 0) + 1);
    return mail;
  }

  done(domain: string, timedOut: boolean): void {
    this.open -= 1;
    this.busy.set(domain, (this.busy.get(domain) ?? 1) - 1);
    this.timeouts.set(domain, timedOut ? (this.timeouts.get(domain) ?? 0) + 1 : 0);
    if ((this.timeouts.get(domain) ?? 0) >= 5) this.down.add(domain);
  }
}
```

hint: Count open connections per domain as well as in total.
hint: Do not just look at the head of the queue: search it for the first item that is allowed to start.
why: In the chapter's run, a shared pool made everyone else wait a median of 4 minutes. A limit per domain and a down list kept it at half a second. A real service also sends one probe now and then, or a down domain would stay down for ever.
