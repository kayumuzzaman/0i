---
title: Build the parts of a chat that survive a dropped connection
minutes: 35
goal: Number messages so that retries are harmless, show them in order with no holes, and compute ticks from two positions per member.
---
The chapter's rule is that a connection is not a queue: packets vanish, phones go into tunnels, and senders retry. You will write the three small pieces that make this harmless, first on the server, then on the phone that receives, then on the phone that wants to know whether to draw two ticks.

## code | number-once | Number each message once
see: delivery

Write the class `Conversation`, the server side of one conversation. `send(msg)` returns the message's sequence number.

- New messages get 1, 2, 3 and so on, and are pushed onto `log`.
- A retry (an `id` already stored) returns the number it got the first time and stores nothing.
- Each device numbers its own messages with `deviceSeq`, starting at 1. A message that has overtaken an earlier one from the same device returns `null` and stores nothing. The phone will retry it.

```ts setup
type Msg = { id: string; device: string; deviceSeq: number; text: string };
```

```ts starter
class Conversation {
  log: Msg[] = [];

  send(msg: Msg): number | null {
    this.log.push(msg);
    return this.log.length;
  }
}
```

```ts tests
const m = (device: string, deviceSeq: number): Msg => ({ id: `${device}:${deviceSeq}`, device, deviceSeq, text: 'hi' });
test('messages from two devices share one numbering', () => {
  const c = new Conversation();
  assert.deepEqual([c.send(m('ana', 1)), c.send(m('ben', 1)), c.send(m('ana', 2))], [1, 2, 3]);
});
test('a retry gets the same number and is stored once', () => {
  const c = new Conversation();
  c.send(m('ana', 1)); c.send(m('ben', 1));
  assert.equal(c.send(m('ana', 1)), 1, 'the acknowledgment was lost, so Ana sent it again');
  assert.equal(c.log.length, 2);
});
test('a message that overtook an earlier one waits for its retry', () => {
  const c = new Conversation();
  assert.equal(c.send(m('ana', 2)), null, 'message 1 from this phone has not arrived yet');
  assert.equal(c.log.length, 0);
  assert.equal(c.send(m('ana', 1)), 1);
  assert.equal(c.send(m('ana', 2)), 2);
});
```

```ts solution
class Conversation {
  log: Msg[] = [];
  private seqOf = new Map<string, number>();
  private next = new Map<string, number>();

  send(msg: Msg): number | null {
    const known = this.seqOf.get(msg.id);
    if (known !== undefined) return known;
    if (msg.deviceSeq !== (this.next.get(msg.device) ?? 1)) return null;
    this.next.set(msg.device, msg.deviceSeq + 1);
    this.log.push(msg);
    this.seqOf.set(msg.id, this.log.length);
    return this.log.length;
  }
}
```

```ts wrong | Removes duplicates but numbers messages in the order they happen to arrive
class Conversation {
  log: Msg[] = [];
  private seqOf = new Map<string, number>();
  send(msg: Msg): number | null {
    const known = this.seqOf.get(msg.id);
    if (known !== undefined) return known;
    this.log.push(msg);
    this.seqOf.set(msg.id, this.log.length);
    return this.log.length;
  }
}
```

```ts wrong | Treats every retry as a new message
class Conversation {
  log: Msg[] = [];
  private next = new Map<string, number>();
  send(msg: Msg): number | null {
    if (msg.deviceSeq > (this.next.get(msg.device) ?? 1)) return null;
    this.next.set(msg.device, msg.deviceSeq + 1);
    this.log.push(msg);
    return this.log.length;
  }
}
```

hint: Keep a map from message id to the number you gave it, and check it first.
hint: Keep a second map: for each device, the `deviceSeq` you expect next.
why: The id turns "at least once" into "shown once", and the device counter keeps an answer from landing above its own question. The price is that one lost message briefly holds back the ones behind it.

## code | inbox | Show messages with no holes
see: delivery

Write the class `Inbox`, what Ben's phone does with what arrives. `receive(seq)` is called when message `seq` arrives. `ping(newest)` is called when the server's ping names the newest number in the conversation.

Both return `{ show, resumeAfter }`. `show` lists the numbers to put on screen now, in order. `resumeAfter` is the number after which the phone should ask the store for messages, or `null` if nothing is missing. A message stays missing until it arrives, so remember the newest number you have heard of, from a message or a ping. A message is never shown twice and never shown before every number below it. The phone starts with everything up to `lastShown`.

```ts setup
type Step = { show: number[]; resumeAfter: number | null };
```

```ts starter
class Inbox {
  constructor(private lastShown: number) {}

  receive(seq: number): Step {
    return { show: [seq], resumeAfter: null };
  }

  ping(newest: number): Step {
    return { show: [], resumeAfter: null };
  }
}
```

```ts tests
test('messages in order are shown at once', () => {
  const inbox = new Inbox(4102);
  assert.deepEqual(inbox.receive(4103), { show: [4103], resumeAfter: null });
});
test('4105 is held back until 4104 arrives', () => {
  const inbox = new Inbox(4103);
  assert.deepEqual(inbox.receive(4105), { show: [], resumeAfter: 4103 });
  assert.deepEqual(inbox.receive(4104), { show: [4104, 4105], resumeAfter: null });
});
test('a copy of something already shown is ignored', () => {
  const inbox = new Inbox(4105);
  assert.deepEqual(inbox.receive(4104), { show: [], resumeAfter: null });
  assert.deepEqual(inbox.receive(4106).show, [4106], 'the old copy must not leave anything behind');
});
test('a ping reveals that the last message was lost', () => {
  const inbox = new Inbox(4105);
  assert.deepEqual(inbox.ping(4106), { show: [], resumeAfter: 4105 });
  assert.deepEqual(new Inbox(4105).ping(4105), { show: [], resumeAfter: null }, 'nothing newer exists, so nothing is missing');
});
test('what a ping revealed stays missing until it arrives', () => {
  const inbox = new Inbox(4105);
  inbox.ping(4107);
  assert.deepEqual(inbox.receive(4106), { show: [4106], resumeAfter: 4106 }, 'the ping said that 4107 exists, and it has not arrived');
  assert.deepEqual(inbox.ping(4106), { show: [], resumeAfter: 4106 }, 'an older ping that arrives late does not make 4107 any less missing');
  assert.deepEqual(inbox.receive(4107), { show: [4107], resumeAfter: null });
});
```

```ts solution
class Inbox {
  private early = new Set<number>();
  private newest: number;
  constructor(private lastShown: number) { this.newest = lastShown; }

  receive(seq: number): Step {
    if (seq > this.lastShown) this.early.add(seq);
    const show: number[] = [];
    while (this.early.delete(this.lastShown + 1)) {
      this.lastShown += 1;
      show.push(this.lastShown);
    }
    return { show, resumeAfter: this.missing(seq) };
  }

  ping(newest: number): Step {
    return { show: [], resumeAfter: this.missing(newest) };
  }

  private missing(heardOf: number): number | null {
    this.newest = Math.max(this.newest, heardOf);
    return this.newest > this.lastShown ? this.lastShown : null;
  }
}
```

```ts wrong | Notices gaps only when a later message arrives, so a lost last message stays lost
class Inbox {
  private early = new Set<number>();
  constructor(private lastShown: number) {}
  receive(seq: number): Step {
    if (seq > this.lastShown) this.early.add(seq);
    const show: number[] = [];
    while (this.early.delete(this.lastShown + 1)) { this.lastShown += 1; show.push(this.lastShown); }
    return { show, resumeAfter: this.early.size > 0 ? this.lastShown : null };
  }
  ping(newest: number): Step { return { show: [], resumeAfter: null }; }
}
```

```ts wrong | Skips over the hole and drops the late message
class Inbox {
  constructor(private lastShown: number) {}
  receive(seq: number): Step {
    if (seq <= this.lastShown) return { show: [], resumeAfter: null };
    this.lastShown = seq;
    return { show: [seq], resumeAfter: null };
  }
  ping(newest: number): Step { return { show: [], resumeAfter: newest > this.lastShown ? this.lastShown : null }; }
}
```

```ts wrong | Forgets what the ping said as soon as another message arrives
class Inbox {
  private early = new Set<number>();
  constructor(private lastShown: number) {}
  receive(seq: number): Step {
    if (seq > this.lastShown) this.early.add(seq);
    const show: number[] = [];
    while (this.early.delete(this.lastShown + 1)) show.push(++this.lastShown);
    return { show, resumeAfter: this.early.size > 0 ? this.lastShown : null };
  }
  ping(newest: number): Step {
    return { show: [], resumeAfter: newest > this.lastShown ? this.lastShown : null };
  }
}
```

hint: Put arrivals above `lastShown` into a set, then take out `lastShown + 1` for as long as it is there.
hint: Keep the newest number you have heard of. If it is above `lastShown` after showing what you can, something is missing.
why: The phone never has to trust the connection. The numbers tell it what is missing, the store has it, and the ping covers the one case no later message can reveal.

## code | ticks | Compute ticks from positions
see: receipts

Receipts are positions. Write the class `Receipts` for one conversation.

- `received(member, device, upTo)` and `read(member, upTo)` record a receipt. Receipts can arrive late or out of order, and a position never moves backwards.
- `status(sender, seq)` returns `{ deliveredTo, readBy }`: how many members **other than the sender** have message `seq` on at least one device, and how many have read it. Whoever has read a message has it, even if the other receipt is still on its way.

```ts starter
class Receipts {
  received(member: string, device: string, upTo: number): void {}

  read(member: string, upTo: number): void {}

  status(sender: string, seq: number): { deliveredTo: number; readBy: number } {
    return { deliveredTo: 0, readBy: 0 };
  }
}
```

```ts tests
function figure() {
  const r = new Receipts();
  r.received('ana', 'phone', 4112); r.read('ana', 4112);
  r.received('ben', 'phone', 4112); r.read('ben', 4108);
  r.received('ben', 'laptop', 4105);
  r.received('chi', 'phone', 4103); r.read('chi', 4101);
  return r;
}
test("Ana's view of 4112: delivered to 1 of the others, read by none", () => {
  assert.deepEqual(figure().status('ana', 4112), { deliveredTo: 1, readBy: 0 });
});
test("Ana's view of 4101: delivered to both, read by both", () => {
  assert.deepEqual(figure().status('ana', 4101), { deliveredTo: 2, readBy: 2 });
});
test('a late, older receipt changes nothing', () => {
  const r = figure();
  r.received('ben', 'phone', 4100); r.read('ben', 4100);
  assert.deepEqual(r.status('ana', 4108), { deliveredTo: 1, readBy: 1 });
});
test('a member with two devices counts once', () => {
  assert.equal(figure().status('ana', 4105).deliveredTo, 1, 'Ben has 4105 twice, Chi does not have it');
});
test('a read receipt that overtakes the other one counts as delivered too', () => {
  const r = new Receipts();
  r.read('ben', 4112);
  assert.deepEqual(r.status('ana', 4112), { deliveredTo: 1, readBy: 1 }, 'nobody can read a message they do not have');
});
```

```ts solution
class Receipts {
  private got = new Map<string, number>();
  private seen = new Map<string, number>();

  received(member: string, device: string, upTo: number): void {
    const key = JSON.stringify([member, device]);
    this.got.set(key, Math.max(upTo, this.got.get(key) ?? 0));
  }

  read(member: string, upTo: number): void {
    this.seen.set(member, Math.max(upTo, this.seen.get(member) ?? 0));
  }

  status(sender: string, seq: number): { deliveredTo: number; readBy: number } {
    const delivered = new Set<string>();
    for (const [key, upTo] of this.got) {
      const [member] = JSON.parse(key) as [string, string];
      if (member !== sender && upTo >= seq) delivered.add(member);
    }
    const readers = [...this.seen].filter(([member, upTo]) => member !== sender && upTo >= seq);
    for (const [member] of readers) delivered.add(member);
    return { deliveredTo: delivered.size, readBy: readers.length };
  }
}
```

```ts wrong | Lets a late receipt move a position backwards
class Receipts {
  private got = new Map<string, number>();
  private seen = new Map<string, number>();
  received(member: string, device: string, upTo: number): void { this.got.set(`${member}/${device}`, upTo); }
  read(member: string, upTo: number): void { this.seen.set(member, upTo); }
  status(sender: string, seq: number) {
    const delivered = new Set([...this.got].filter(([k, n]) => k.split('/')[0] !== sender && n >= seq).map(([k]) => k.split('/')[0]));
    return { deliveredTo: delivered.size, readBy: [...this.seen].filter(([m, n]) => m !== sender && n >= seq).length };
  }
}
```

```ts wrong | Counts devices instead of members
class Receipts {
  private got = new Map<string, number>();
  private seen = new Map<string, number>();
  received(member: string, device: string, upTo: number): void { const k = `${member}/${device}`; this.got.set(k, Math.max(upTo, this.got.get(k) ?? 0)); }
  read(member: string, upTo: number): void { this.seen.set(member, Math.max(upTo, this.seen.get(member) ?? 0)); }
  status(sender: string, seq: number) {
    return {
      deliveredTo: [...this.got].filter(([k, n]) => k.split('/')[0] !== sender && n >= seq).length,
      readBy: [...this.seen].filter(([m, n]) => m !== sender && n >= seq).length,
    };
  }
}
```

hint: Keep one number for each device and one for each member, and only ever raise it with `Math.max`.
hint: Collect the members who have the message into a `Set`, so two devices count once.
why: No message carries a flag. Two numbers per member answer every tick question for the whole history, and one receipt can cover a backlog of thousands.
