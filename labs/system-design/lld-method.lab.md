---
title: Run the method on a new problem
minutes: 40
goal: Take a paragraph about meeting rooms through the steps, from sorting its words to code with every refusal, then absorb a follow-up without touching the rules.
---
The interviewer says: "Design meeting room booking for our office. People book a room for a time. A room cannot be double booked. One person may hold at most two upcoming bookings, and only the person who made a booking may cancel it."

Do the steps in order. The words come first, then the rules, then the code.

## sort | words | Sort the words
see: model

Sort each phrase from the problem by what it becomes in the model.

item: A room || Entity || It is tracked one by one and rules attach to it.
item: A booking, which connects a person to a room || Entity || A relationship with data of its own is a class.
item: The time from 10:00 to 10:30 || Value || It only describes, and two equal ones are interchangeable.
item: Cancel || Operation || A verb becomes a method.
item: A room cannot be double booked || Invariant or policy || "Cannot" marks a rule that needs one owner.
item: At most two upcoming bookings || Invariant or policy || A rule, with a number that may vary.

why: Nouns, verbs and "must" words give most of the model before any box is drawn.

## code | book | Code the core, refusals first
see: code

Write `class Office` with `book(room, person, start, end, now)` and `cancel(id, person)`. Times are whole minutes. A booking covers `start` up to, not including, `end`, so one may begin the minute another ends.

`book` returns the new booking's id (any string), or throws `BookingError` when: `end` is not after `start`; `start` is before `now`; the room already has an overlapping booking; or the person already holds `limit` bookings that end after `now`. `cancel` throws `BookingError` for an unknown id or another person's booking. The constructor takes `limit`, 2 by default.

```ts setup
class BookingError extends Error {}
```

```ts starter
class Office {
  private limit: number;
  constructor(limit = 2) {
    this.limit = limit;
  }

  book(room: string, person: string, start: number, end: number, now: number): string {
    return 'b1';
  }

  cancel(id: string, person: string): void {}
}
```

```ts tests
const refused = (act: () => unknown, msg: string) => {
  try { act(); } catch (e) { assert.ok(e instanceof BookingError, `${msg}: threw something that is not a BookingError`); return; }
  assert.ok(false, `${msg}: nothing was refused`);
};
test('a room cannot be double booked, even partly', () => {
  const o = new Office();
  o.book('blue', 'ana', 600, 660, 0);
  refused(() => o.book('blue', 'bo', 630, 690, 0), 'overlaps the end');
  refused(() => o.book('blue', 'bo', 570, 601, 0), 'overlaps the start');
  refused(() => o.book('blue', 'bo', 610, 620, 0), 'inside');
  refused(() => o.book('blue', 'bo', 500, 700, 0), 'around');
});
test('back to back bookings and other rooms are fine', () => {
  const o = new Office();
  o.book('blue', 'ana', 600, 660, 0);
  o.book('blue', 'bo', 660, 690, 0);
  o.book('blue', 'cy', 540, 600, 0);
  o.book('red', 'di', 600, 660, 0);
});
test('impossible times are refused', () => {
  const o = new Office();
  refused(() => o.book('blue', 'ana', 600, 600, 0), 'empty booking');
  refused(() => o.book('blue', 'ana', 600, 660, 601), 'starts in the past');
  o.book('blue', 'ana', 600, 660, 600); // starting this very minute is allowed
});
test('the limit counts only bookings that are not over', () => {
  const o = new Office();
  o.book('blue', 'ana', 100, 110, 0);
  o.book('red', 'ana', 200, 210, 0);
  refused(() => o.book('blue', 'ana', 300, 310, 0), 'third upcoming booking');
  o.book('blue', 'ana', 300, 310, 110);
});
test('a meeting that has started and is not over still counts', () => {
  const o = new Office(1);
  o.book('blue', 'ana', 100, 160, 0);
  refused(() => o.book('red', 'ana', 200, 210, 130), 'the first booking ends at 160, which is after 130');
});
test('every booking keeps an id of its own, also after a cancellation', () => {
  const o = new Office(3);
  const first = o.book('blue', 'ana', 100, 110, 0);
  const second = o.book('blue', 'ana', 200, 210, 0);
  o.cancel(first, 'ana');
  const third = o.book('blue', 'bo', 300, 310, 0);
  assert.notEqual(third, second, 'two live bookings share one id');
  refused(() => o.book('blue', 'cy', 200, 210, 0), 'the second booking is still there');
});
test('only the owner can cancel, and cancelling frees the room', () => {
  const o = new Office(1);
  const id = o.book('blue', 'ana', 600, 660, 0);
  refused(() => o.cancel(id, 'bo'), 'someone else cancels');
  refused(() => o.cancel('nope', 'ana'), 'unknown id');
  o.cancel(id, 'ana');
  o.book('blue', 'ana', 600, 660, 0);
});
```

```ts solution
type Booking = { room: string; person: string; start: number; end: number };

class Office {
  private bookings = new Map<string, Booking>();
  private count = 0;
  private limit: number;
  constructor(limit = 2) {
    this.limit = limit;
  }

  book(room: string, person: string, start: number, end: number, now: number): string {
    if (end <= start || start < now) throw new BookingError('impossible time');
    const all = [...this.bookings.values()];
    if (all.some((b) => b.room === room && start < b.end && b.start < end)) throw new BookingError('room is taken');
    if (all.filter((b) => b.person === person && b.end > now).length >= this.limit) throw new BookingError('too many bookings');
    const id = `b${++this.count}`;
    this.bookings.set(id, { room, person, start, end });
    return id;
  }

  cancel(id: string, person: string): void {
    if (this.bookings.get(id)?.person !== person) throw new BookingError('not your booking');
    this.bookings.delete(id);
  }
}
```

```ts wrong | Treats a booking that starts as another ends as an overlap
class Office {
  private bookings = new Map<string, { room: string; person: string; start: number; end: number }>();
  private count = 0;
  private limit: number;
  constructor(limit = 2) {
    this.limit = limit;
  }
  book(room: string, person: string, start: number, end: number, now: number): string {
    if (end <= start || start < now) throw new BookingError('time');
    const all = [...this.bookings.values()];
    if (all.some((b) => b.room === room && start <= b.end && b.start <= end)) throw new BookingError('taken');
    if (all.filter((b) => b.person === person && b.end > now).length >= this.limit) throw new BookingError('many');
    const id = `b${++this.count}`;
    this.bookings.set(id, { room, person, start, end });
    return id;
  }
  cancel(id: string, person: string): void {
    if (this.bookings.get(id)?.person !== person) throw new BookingError('no');
    this.bookings.delete(id);
  }
}
```

```ts wrong | Counts bookings that are already over against the limit
class Office {
  private bookings = new Map<string, { room: string; person: string; start: number; end: number }>();
  private count = 0;
  private limit: number;
  constructor(limit = 2) {
    this.limit = limit;
  }
  book(room: string, person: string, start: number, end: number, now: number): string {
    if (end <= start || start < now) throw new BookingError('time');
    const all = [...this.bookings.values()];
    if (all.some((b) => b.room === room && start < b.end && b.start < end)) throw new BookingError('taken');
    if (all.filter((b) => b.person === person).length >= this.limit) throw new BookingError('many');
    const id = `b${++this.count}`;
    this.bookings.set(id, { room, person, start, end });
    return id;
  }
  cancel(id: string, person: string): void {
    if (this.bookings.get(id)?.person !== person) throw new BookingError('no');
    this.bookings.delete(id);
  }
}
```

```ts wrong | Numbers a booking by how many there are, so an id comes back after a cancellation
class Office {
  private bookings = new Map<string, { room: string; person: string; start: number; end: number }>();
  private limit: number;
  constructor(limit = 2) {
    this.limit = limit;
  }
  book(room: string, person: string, start: number, end: number, now: number): string {
    if (end <= start || start < now) throw new BookingError('time');
    const all = [...this.bookings.values()];
    if (all.some((b) => b.room === room && start < b.end && b.start < end)) throw new BookingError('taken');
    if (all.filter((b) => b.person === person && b.end > now).length >= this.limit) throw new BookingError('limit');
    const id = `b${this.bookings.size + 1}`;
    this.bookings.set(id, { room, person, start, end });
    return id;
  }
  cancel(id: string, person: string): void {
    if (this.bookings.get(id)?.person !== person) throw new BookingError('not yours');
    this.bookings.delete(id);
  }
}
```

```ts wrong | Counts only bookings that have not started yet
class Office {
  private bookings = new Map<string, { room: string; person: string; start: number; end: number }>();
  private count = 0;
  private limit: number;
  constructor(limit = 2) {
    this.limit = limit;
  }
  book(room: string, person: string, start: number, end: number, now: number): string {
    if (end <= start || start < now) throw new BookingError('time');
    const all = [...this.bookings.values()];
    if (all.some((b) => b.room === room && start < b.end && b.start < end)) throw new BookingError('taken');
    if (all.filter((b) => b.person === person && b.start > now).length >= this.limit) throw new BookingError('limit');
    const id = `b${++this.count}`;
    this.bookings.set(id, { room, person, start, end });
    return id;
  }
  cancel(id: string, person: string): void {
    if (this.bookings.get(id)?.person !== person) throw new BookingError('not yours');
    this.bookings.delete(id);
  }
}
```

hint: Two ranges overlap exactly when each starts before the other ends.
hint: Check everything before you store anything, so a refusal leaves no trace.
why: The refusals are the design. A version with only the success path would have shown that objects can call each other and nothing more.

## code | follow-up | "Now team leads may hold five"
see: varies

The interviewer adds: "Team leads may hold five upcoming bookings, visitors only one, everyone else two. Kinds of people will change."

Write `limitFor(person, rules)`. `rules.byKind` maps a kind to its limit, `rules.fallback` applies to any other kind. No subclasses and no `if` for a particular kind: the next kind must need only data.

```ts setup
type Person = { name: string; kind: string };
type Rules = { byKind: Record<string, number>; fallback: number };
```

```ts starter
function limitFor(person: Person, rules: Rules): number {
  if (person.kind === 'lead') return 5;
  return 2;
}
```

```ts tests
const rules: Rules = { byKind: { lead: 5, visitor: 1, banned: 0 }, fallback: 2 };
test('each listed kind gets its limit, and others the fallback', () => {
  assert.equal(limitFor({ name: 'a', kind: 'lead' }, rules), 5);
  assert.equal(limitFor({ name: 'b', kind: 'visitor' }, rules), 1);
  assert.equal(limitFor({ name: 'c', kind: 'engineer' }, rules), 2);
});
test('a new kind needs only data', () => {
  assert.equal(limitFor({ name: 'd', kind: 'intern' }, { byKind: { intern: 3 }, fallback: 2 }), 3);
});
test('a limit of zero is a real limit', () => {
  assert.equal(limitFor({ name: 'e', kind: 'banned' }, rules), 0);
});
test('a kind with an unlucky name still gets the fallback', () => {
  assert.equal(limitFor({ name: 'f', kind: 'constructor' }, rules), 2);
});
```

```ts solution
function limitFor(person: Person, rules: Rules): number {
  return Object.hasOwn(rules.byKind, person.kind) ? rules.byKind[person.kind] : rules.fallback;
}
```

```ts wrong | Uses `||`, which turns a limit of zero into the fallback
function limitFor(person: Person, rules: Rules): number {
  return Object.hasOwn(rules.byKind, person.kind) ? rules.byKind[person.kind] || rules.fallback : rules.fallback;
}
```

hint: `Object.hasOwn` tells a real entry from something every object inherits.
why: The rule for counting bookings did not change. Only the number it compares with now comes from data, which is the smallest thing that answers the follow-up.

## number | budget | Plan a longer round
see: method

Your round is 60 minutes and 8 of them go to introductions and closing questions. Use the chapter's shares: steps 1 to 4 take 12, 12, 6 and 16 percent, and coding takes 28 percent.

field: Working minutes spent when the class diagram should be done || 23.9 || 3% || minutes
field: Minutes available for coding || 14.6 || 3% || minutes

hint: Apply the shares to the 52 working minutes, not to 60.
why: Knowing the checkpoint tells you when to stop adding classes, which is the decision people miss.
