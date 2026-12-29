---
title: Catch a broken promise and free a business rule
minutes: 40
goal: Make pricing open to new plans, write a contract test that exposes false subtypes, and cut a rule loose from its database and clock.
---
The photo app is about to add plans, storage back ends and reminder emails. Each of those is a place where one of the five principles pays for itself. You will apply three of them and name the trouble with the rest.

## code | plans | Add a plan without opening the billing code
see: ocp

`monthlyBill` adds up what a list of customers pays. It works for the three plans it knows. Marketing is about to add more, each with its own price rule.

Change the code so that a new plan needs **no edit** to `monthlyBill`. A plan is an object with a `name` and a `price(gigabytes)` method, in cents. Each customer is `{ plan, gigabytes }`, where `plan` is now the plan object itself. Define `free` (always 0) and `plus` (300, plus 2 for each gigabyte over 100) to match.

```ts starter
type Customer = { plan: string; gigabytes: number };

function monthlyBill(customers: Customer[]): number {
  let total = 0;
  for (const c of customers) {
    if (c.plan === 'plus') total += 300 + Math.max(0, c.gigabytes - 100) * 2;
    else if (c.plan === 'family') total += 800 + Math.max(0, c.gigabytes - 500) * 2;
  }
  return total;
}
```

```ts tests
const bill = monthlyBill as unknown as (c: { plan: unknown; gigabytes: number }[]) => number;
test('free and plus cost what they did before', () => {
  assert.equal(bill([{ plan: free, gigabytes: 900 }]), 0);
  assert.equal(bill([{ plan: plus, gigabytes: 40 }, { plan: plus, gigabytes: 150 }]), 700);
});
test('a plan invented today is billed correctly', () => {
  const student = { name: 'student', price: (gb: number) => (gb > 50 ? 250 : 100) };
  assert.equal(bill([{ plan: student, gigabytes: 10 }, { plan: student, gigabytes: 60 }, { plan: plus, gigabytes: 0 }]), 650);
});
test('the bill asks the plan itself, whatever the plan is called', () => {
  class Blocks {
    readonly name: string;
    private readonly perBlock: number;
    constructor(name: string, perBlock: number) {
      this.name = name;
      this.perBlock = perBlock;
    }
    price(gb: number) { return Math.ceil(gb / 1000) * this.perBlock; }
  }
  assert.equal(bill([{ plan: new Blocks('team', 500), gigabytes: 1500 }]), 1000, 'call price on the plan object: a plan may keep numbers of its own');
  assert.equal(bill([{ plan: new Blocks('plus', 90), gigabytes: 10 }]), 90, 'monthlyBill still knows a plan by its name');
});
```

```ts solution
type Plan = { name: string; price(gigabytes: number): number };
type Customer = { plan: Plan; gigabytes: number };

const free: Plan = { name: 'free', price: () => 0 };
const plus: Plan = { name: 'plus', price: (gb) => 300 + Math.max(0, gb - 100) * 2 };

function monthlyBill(customers: Customer[]): number {
  return customers.reduce((total, c) => total + c.plan.price(c.gigabytes), 0);
}
```

```ts wrong | Moves the plans into a table and still looks them up by known names
type Customer = { plan: { name: string }; gigabytes: number };
const free = { name: 'free' };
const plus = { name: 'plus' };
const rules: Record<string, (gb: number) => number> = { free: () => 0, plus: (gb) => 300 + Math.max(0, gb - 100) * 2 };
function monthlyBill(customers: Customer[]): number {
  return customers.reduce((total, c) => total + (rules[c.plan.name]?.(c.gigabytes) ?? 0), 0);
}
```

```ts wrong | Asks new plans for their price and keeps the old branches for the old names
type Plan = { name: string; price(gigabytes: number): number };
type Customer = { plan: Plan; gigabytes: number };
const free: Plan = { name: 'free', price: () => 0 };
const plus: Plan = { name: 'plus', price: (gb) => 300 + Math.max(0, gb - 100) * 2 };
function monthlyBill(customers: Customer[]): number {
  let total = 0;
  for (const c of customers) {
    if (c.plan.name === 'plus') total += 300 + Math.max(0, c.gigabytes - 100) * 2;
    else total += c.plan.price(c.gigabytes);
  }
  return total;
}
```

hint: The loop should not ask which plan it has. It should ask the plan what it costs.
why: The `student` plan was written after your code, inside the test, and was billed without a line changing. In the starter it was billed at nothing, which is the quiet way a forgotten branch fails.

## code | contract | Write the test that catches a false store
see: lsp

The compiler accepts any object with `save`, `load` and `delete` as a `PhotoStore`. Only behavior tells whether it is one. The promise is:

- `load` returns the bytes last saved under that id, or `null` if there are none.
- `save` accepts any id and up to 10,000 bytes, and replaces what was there.
- `delete` removes that id only, and does nothing for an id that is not there.
- None of these throws.

Write `keepsPromise(make)`. `make()` returns a new, empty store. Return `true` only if the store behaves as promised. You will be given two honest stores and several impostors.

```ts setup
interface PhotoStore {
  save(id: string, bytes: number[]): void;
  load(id: string): number[] | null;
  delete(id: string): void;
}
```

```ts starter
function keepsPromise(make: () => PhotoStore): boolean {
  const store = make();
  store.save('a', [1, 2, 3]);
  return store.load('a') !== null;
}
```

```ts tests
class Good implements PhotoStore {
  protected files = new Map<string, number[]>();
  save(id: string, bytes: number[]) { this.files.set(id, [...bytes]); }
  load(id: string) { const f = this.files.get(id); return f ? [...f] : null; }
  delete(id: string) { this.files.delete(id); }
}
class Pairs implements PhotoStore {
  private rows: [string, number[]][] = [];
  save(id: string, bytes: number[]) { this.delete(id); this.rows.push([id, bytes.slice()]); }
  load(id: string) { return this.rows.find((r) => r[0] === id)?.[1].slice() ?? null; }
  delete(id: string) { this.rows = this.rows.filter((r) => r[0] !== id); }
}
const rejects = (Store: new () => PhotoStore, why: string) => assert.equal(keepsPromise(() => new Store()), false, why);

test('both honest stores pass', () => {
  assert.equal(keepsPromise(() => new Good()), true);
  assert.equal(keepsPromise(() => new Pairs()), true);
});
test('a snapshot that refuses writes fails', () => {
  rejects(class extends Good { save() { throw new Error('read only'); } }, 'save throws and you did not return false');
});
test('a store with a size limit of its own fails', () => {
  rejects(class extends Good {
    save(id: string, bytes: number[]) { if (bytes.length > 4096) throw new Error('too big'); super.save(id, bytes); }
  }, 'try a large file');
});
test('a store that keeps the first version fails', () => {
  rejects(class extends Good { save(id: string, bytes: number[]) { if (!this.files.has(id)) super.save(id, bytes); } }, 'save the same id twice');
});
test('a store that deletes too much fails', () => {
  rejects(class extends Good { delete() { this.files.clear(); } }, 'delete one of two files and look at the other');
});
test('a store that complains about a missing id fails', () => {
  rejects(class extends Good {
    delete(id: string) { if (!this.files.delete(id)) throw new Error('missing'); }
  }, 'delete an id that was never saved');
});
test('a store that answers for ids it never saw fails', () => {
  rejects(class extends Good { load(id: string) { return super.load(id) ?? []; } }, 'load an id that was never saved');
});
test('a store that stops just short of the largest file fails', () => {
  rejects(class extends Good {
    save(id: string, bytes: number[]) { if (bytes.length >= 10_000) throw new Error('too big'); super.save(id, bytes); }
  }, 'the promise covers exactly 10,000 bytes too: try the largest file it allows');
});
test('a store that quietly cuts a large file short fails', () => {
  rejects(class extends Good { save(id: string, bytes: number[]) { super.save(id, bytes.slice(0, 4096)); } }, 'load the large file again and compare it');
});
```

```ts solution
function keepsPromise(make: () => PhotoStore): boolean {
  try {
    const store = make();
    const same = (id: string, want: number[] | null) => JSON.stringify(store.load(id)) === JSON.stringify(want);
    const big = Array.from({ length: 10_000 }, (_, i) => i % 256);
    if (!same('a', null)) return false;
    store.save('a', [1]);
    store.save('b', big);
    store.save('a', [2, 3]);
    if (!same('a', [2, 3]) || !same('b', big)) return false;
    store.delete('a');
    store.delete('never-saved');
    return same('a', null) && same('b', big);
  } catch {
    return false;
  }
}
```

```ts wrong | Checks a small round trip and catches nothing else
function keepsPromise(make: () => PhotoStore): boolean {
  try {
    const store = make();
    store.save('a', [1, 2, 3]);
    const ok = JSON.stringify(store.load('a')) === '[1,2,3]';
    store.delete('a');
    return ok && store.load('a') === null;
  } catch {
    return false;
  }
}
```

```ts wrong | Saves a large file and never looks at what comes back
function keepsPromise(make: () => PhotoStore): boolean {
  try {
    const store = make();
    const same = (id: string, want: number[] | null) => JSON.stringify(store.load(id)) === JSON.stringify(want);
    if (!same('a', null)) return false;
    store.save('a', [1]);
    store.save('b', [4]);
    store.save('a', [2, 3]);
    store.save('big', new Array(10_000).fill(1));
    if (!same('a', [2, 3]) || !same('b', [4])) return false;
    store.delete('a');
    store.delete('never-saved');
    return same('a', null) && same('b', [4]);
  } catch {
    return false;
  }
}
```

hint: Go through the four lines of the promise and write at least one call that would expose a liar for each.
hint: Compare byte arrays with `JSON.stringify`, or element by element. `===` compares the two objects, not their contents.
hint: Wrap everything in `try` and return `false` from `catch`.
why: This is what Liskov substitution means in practice: the type is a promise about behavior, and a shared contract test is how you hold every implementation to it. Run the same test against the real disk and object storage adapters and against the fake your unit tests use.

## code | trial-reminder | Free a rule from its database and clock
see: dip

The reminder below cannot run in a test: it creates its own database and mail client and reads the real clock. Rewrite it as a class `TrialReminder` whose constructor takes `users`, `mailer` and `now`.

`run()` sends `"Your trial ends soon"` to each user whose `trialEnds` is later than `now()` and at most 3 days ahead, and who has `reminded: false`. It then sets `reminded` to true and saves the user.

```ts setup
const DAY = 86_400_000;
type User = { email: string; trialEnds: number; reminded: boolean };
interface Users { all(): User[]; save(user: User): void }
interface Mailer { send(to: string, text: string): void }
class SqlUsers implements Users {
  all(): User[] { throw new Error('no database is reachable from here'); }
  save(): void {}
}
class SmtpMailer implements Mailer {
  send(): void { throw new Error('no mail server is reachable from here'); }
}
```

```ts starter
class TrialReminder {
  private users = new SqlUsers();
  private mailer = new SmtpMailer();

  run() {
    for (const user of this.users.all()) {
      if (user.trialEnds - Date.now() <= 3 * DAY) this.mailer.send(user.email, 'Your trial ends soon');
    }
  }
}
```

```ts tests
type Make = new (users: Users, mailer: Mailer, now: () => number) => { run(): void };
const Reminder = TrialReminder as unknown as Make;
const start = 100 * DAY;
function fixture() {
  const rows: User[] = [
    { email: 'soon@x.test', trialEnds: start + 2 * DAY, reminded: false },
    { email: 'later@x.test', trialEnds: start + 10 * DAY, reminded: false },
    { email: 'over@x.test', trialEnds: start - DAY, reminded: false },
    { email: 'told@x.test', trialEnds: start + DAY, reminded: true },
  ];
  const sent: string[] = [];
  const saved: User[] = [];
  const clock = { at: start };
  const mail = { broken: false };
  const users: Users = {
    all: () => rows.map((r) => ({ ...r })), // like a database: only save changes what is stored
    save: (u) => { saved.push({ ...u }); rows[rows.findIndex((r) => r.email === u.email)] = { ...u }; },
  };
  const mailer: Mailer = { send: (to) => { if (mail.broken) throw new Error('mail server down'); sent.push(to); } };
  const job = new Reminder(users, mailer, () => clock.at);
  return { job, sent, saved, clock, mail, rows };
}

test('only the trial that ends soon gets a message', () => {
  const f = fixture();
  f.job.run();
  assert.deepEqual(f.sent, ['soon@x.test']);
});
test('the user is saved as reminded, so a second run sends nothing', () => {
  const f = fixture();
  f.job.run();
  f.job.run();
  assert.deepEqual(f.sent, ['soon@x.test']);
  assert.deepEqual(f.saved.map((u) => [u.email, u.reminded]), [['soon@x.test', true]]);
});
test('the rule follows the clock it is given', () => {
  const f = fixture();
  f.clock.at = start + 8 * DAY;
  f.job.run();
  assert.deepEqual(f.sent, ['later@x.test']);
});
test('a trial that ends exactly 3 days ahead counts, and one that ends this moment does not', () => {
  const f = fixture();
  f.rows.length = 0;
  f.rows.push({ email: 'three@x.test', trialEnds: start + 3 * DAY, reminded: false }, { email: 'now@x.test', trialEnds: start, reminded: false });
  f.job.run();
  assert.deepEqual(f.sent, ['three@x.test']);
});
test('a user whose message could not be sent is not saved as reminded', () => {
  const f = fixture();
  f.mail.broken = true;
  try { f.job.run(); } catch { /* letting the error out is fine */ }
  assert.deepEqual(f.saved, [], 'send first and save after it, or this user is never told');
});
```

```ts solution
class TrialReminder {
  private readonly users: Users;
  private readonly mailer: Mailer;
  private readonly now: () => number;
  constructor(users: Users, mailer: Mailer, now: () => number) {
    this.users = users;
    this.mailer = mailer;
    this.now = now;
  }

  run() {
    for (const user of this.users.all()) {
      const left = user.trialEnds - this.now();
      if (user.reminded || left <= 0 || left > 3 * DAY) continue;
      this.mailer.send(user.email, 'Your trial ends soon');
      user.reminded = true;
      this.users.save(user);
    }
  }
}
```

```ts wrong | Injects the collaborators and keeps reading the real clock
class TrialReminder {
  private readonly users: Users;
  private readonly mailer: Mailer;
  private readonly now: () => number;
  constructor(users: Users, mailer: Mailer, now: () => number) {
    this.users = users;
    this.mailer = mailer;
    this.now = now;
  }
  run() {
    for (const user of this.users.all()) {
      const left = user.trialEnds - Date.now();
      if (user.reminded || left <= 0 || left > 3 * DAY) continue;
      this.mailer.send(user.email, 'Your trial ends soon');
      user.reminded = true;
      this.users.save(user);
    }
  }
}
```

```ts wrong | Forgets the trials that are already over
class TrialReminder {
  private readonly users: Users;
  private readonly mailer: Mailer;
  private readonly now: () => number;
  constructor(users: Users, mailer: Mailer, now: () => number) {
    this.users = users;
    this.mailer = mailer;
    this.now = now;
  }
  run() {
    for (const user of this.users.all()) {
      if (user.reminded || user.trialEnds - this.now() > 3 * DAY) continue;
      this.mailer.send(user.email, 'Your trial ends soon');
      user.reminded = true;
      this.users.save(user);
    }
  }
}
```

```ts wrong | Marks the user as reminded before the message is sent
class TrialReminder {
  private readonly users: Users;
  private readonly mailer: Mailer;
  private readonly now: () => number;
  constructor(users: Users, mailer: Mailer, now: () => number) {
    this.users = users;
    this.mailer = mailer;
    this.now = now;
  }
  run() {
    for (const user of this.users.all()) {
      const left = user.trialEnds - this.now();
      if (user.reminded || left <= 0 || left > 3 * DAY) continue;
      this.users.save({ ...user, reminded: true });
      this.mailer.send(user.email, 'Your trial ends soon');
    }
  }
}
```

```ts wrong | Leaves out the trial that ends exactly 3 days ahead
class TrialReminder {
  private readonly users: Users;
  private readonly mailer: Mailer;
  private readonly now: () => number;
  constructor(users: Users, mailer: Mailer, now: () => number) {
    this.users = users;
    this.mailer = mailer;
    this.now = now;
  }
  run() {
    for (const user of this.users.all()) {
      const left = user.trialEnds - this.now();
      if (user.reminded || left <= 0 || left >= 3 * DAY) continue;
      this.mailer.send(user.email, 'Your trial ends soon');
      this.users.save({ ...user, reminded: true });
    }
  }
}
```

hint: Fields such as `private readonly users: Users`, set from the constructor's parameters, store what it is given. Nothing inside the class should say `new`.
hint: The clock is a boundary too. Call `this.now()` where you would have called `Date.now()`.
why: The rule now runs in microseconds with three short fakes, and "8 days later" is one assignment. The one place that names `SqlUsers` and `SmtpMailer` is the composition root, at startup.

## sort | smells | Name the principle under strain
see: balance

Each of these turned up in a review of the photo app.

item: The billing team and the design team both keep editing `UsageReport` || Single responsibility || Two groups with separate reasons to change one class.
item: Adding the Pro plan meant editing five functions that switch on the plan name || Open/closed || New behavior keeps reopening working code.
item: `ArchiveFolder extends Folder` and its `add` throws "not supported" || Liskov substitution || It claims to be a folder and cannot keep the promise.
item: A test for the thumbnail maker must stub three video methods it never calls || Interface segregation || The function is forced to depend on methods it does not use.
item: The rule for who may delete an album cannot be tested without PostgreSQL || Dependency inversion || Policy depends directly on a detail.

why: Each has a concrete symptom you can look for. If you cannot point at one, the principle is probably not yet worth its extra classes.
