---
title: End sessions at the right moment
minutes: 45
goal: Write the two timeouts, tune them against a thief, enforce a stricter policy for one workspace only, and turn the revocation matrix into code.
---
Leo wants month-long sessions, Acme's contract says 8 hours and 30 minutes idle, and support wants "disable account" to mean something. Every clock in this lab is simulated, so you can watch a month pass in a few milliseconds.

## code | alive | Two timeouts, and which one ends it
see: idle-absolute

Finish the two functions. Times are in minutes.

`touch(s, now, policy)` is called for each request that was accepted. It moves the idle deadline to `now + policy.idle` and nothing else.

`status(s, now)` returns `'absolute'` when the absolute deadline has been reached, otherwise `'idle'` when the idle deadline has been reached, otherwise `'alive'`. A deadline is reached when `now` equals it.

```ts setup
interface Policy { idle: number; absolute: number }
interface Session { idleExpiresAt: number; absoluteExpiresAt: number }
const HOUR = 60;
const open = (now: number, p: Policy): Session => ({ idleExpiresAt: now + p.idle, absoluteExpiresAt: now + p.absolute });
```

```ts starter
function touch(s: Session, now: number, policy: Policy): void {
  s.idleExpiresAt = now + policy.idle;
  s.absoluteExpiresAt = now + policy.absolute; // "she is active, so extend it"
}

function status(s: Session, now: number): 'alive' | 'idle' | 'absolute' {
  return now > s.idleExpiresAt ? 'idle' : 'alive';
}
```

```ts tests
const acme: Policy = { idle: 30, absolute: 8 * HOUR };
// Sends a request at every given minute and returns when and why the first one was refused.
function run(times: number[], p: Policy): string {
  const s = open(times[0], p);
  for (const t of times) {
    const st = status(s, t);
    if (st !== 'alive') return `${st} at ${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    touch(s, t, p);
  }
  return 'never refused';
}
const every = (step: number, from: number, to: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
test('Dana stops at 11:15, and her laptop is safe at 13:00', () => {
  assert.equal(run([...every(15, 9 * HOUR, 11 * HOUR + 15), 13 * HOUR], acme), 'idle at 13:00');
});
test('working all day does not move the absolute cap', () => {
  assert.equal(run(every(20, 9 * HOUR, 19 * HOUR), acme), 'absolute at 17:00');
});
test('a request at the deadline itself is too late, one minute earlier is not', () => {
  const s = open(0, acme);
  assert.equal(status(s, 29), 'alive');
  assert.equal(status(s, 30), 'idle');
});
test('when both have passed, the absolute timeout is the reason', () => {
  assert.equal(status(open(0, acme), 20 * HOUR), 'absolute');
});
```

```ts solution
function touch(s: Session, now: number, policy: Policy): void {
  s.idleExpiresAt = now + policy.idle;
}

function status(s: Session, now: number): 'alive' | 'idle' | 'absolute' {
  if (now >= s.absoluteExpiresAt) return 'absolute';
  if (now >= s.idleExpiresAt) return 'idle';
  return 'alive';
}
```

```ts wrong | Slides the absolute deadline too, so an active session lives forever
function touch(s: Session, now: number, policy: Policy): void {
  s.idleExpiresAt = now + policy.idle;
  s.absoluteExpiresAt = now + policy.absolute;
}
function status(s: Session, now: number): 'alive' | 'idle' | 'absolute' {
  if (now >= s.absoluteExpiresAt) return 'absolute';
  if (now >= s.idleExpiresAt) return 'idle';
  return 'alive';
}
```

hint: The absolute deadline is written once, at login. Which line of `touch` breaks that?
hint: Use `>=` for both comparisons.
why: The two deadlines look alike in the table and behave differently: one follows the user, the other ignores them. The sliding one can never end a session that somebody keeps using, and "somebody" need not be Dana.

## code | tune | Tune the settings against a thief
see: lab

`simulate(policy)` plays four weeks: Dana works Monday to Friday from 09:00 until just before 17:00 with a request every 10 minutes, malware copies her cookie on Tuesday at 11:00, and Eve then sends a request every 10 minutes. It returns the number of `logins` Dana had to make and `stolenHours`, the time the copy worked.

Return a policy, in minutes, for each customer:

- `small team`: at most 4 logins in the four weeks, and the copy is dead within 8 days.
- `acme`: at most one login per working day, and the contract: 30 minutes idle and 8 hours in total, or less.

```ts setup
interface Policy { idle: number; absolute: number }
const HOUR = 60;
const DAY = 24 * HOUR;
function simulate(p: Policy): { logins: number; stolenHours: number } {
  const theft = DAY + 2 * HOUR; // minute 0 is Monday 09:00
  const dana = new Set<number>();
  for (let d = 0; d < 28; d += 1) if (d % 7 < 5) for (let m = 0; m < 8 * HOUR; m += 10) dana.add(d * DAY + m);
  let logins = 0; let start = -Infinity; let last = -Infinity;
  let stolen = false; let end = 0;
  for (let t = 0; t < 40 * DAY; t += 10) {
    const alive = t < start + p.absolute && t < last + p.idle;
    if (stolen && !alive) { stolen = false; end = t; }
    if (!alive && dana.has(t)) { logins += t < 28 * DAY ? 1 : 0; start = t; last = t; }
    if (t === theft) stolen = true;
    if (t < start + p.absolute && (dana.has(t) || stolen)) last = t;
  }
  return { logins, stolenHours: (end - theft) / HOUR };
}
```

```ts starter
function policyFor(customer: 'small team' | 'acme'): Policy {
  return { idle: 30 * DAY, absolute: 30 * DAY }; // the placeholder
}
```

```ts tests
test('the small team logs in about once a week, and a stolen cookie dies within 8 days', () => {
  const p = policyFor('small team');
  const r = simulate(p);
  assert.ok(r.logins <= 4, `Dana logs in ${r.logins} times in four weeks, and the limit is 4`);
  assert.ok(r.stolenHours <= 8 * 24, `the stolen copy works for ${(r.stolenHours / 24).toFixed(1)} days, and the limit is 8`);
});
test('Acme: a stolen cookie is dead the same day, with one login per working day', () => {
  const r = simulate(policyFor('acme'));
  assert.ok(r.stolenHours <= 8, `the stolen copy works for ${r.stolenHours.toFixed(1)} hours, and the limit is 8`);
  assert.ok(r.logins <= 20, `Dana logs in ${r.logins} times on 20 working days`);
});
test('Acme: both limits of the contract are kept', () => {
  const p = policyFor('acme');
  assert.ok(p.idle <= 30, `idle is ${p.idle} minutes, and the contract says 30`);
  assert.ok(p.absolute <= 8 * HOUR, `the cap is ${p.absolute} minutes, and the contract says 480`);
});
```

```ts solution
function policyFor(customer: 'small team' | 'acme'): Policy {
  if (customer === 'acme') return { idle: 30, absolute: 8 * HOUR };
  return { idle: 7 * DAY, absolute: 7 * DAY };
}
```

```ts wrong | Shortens only the idle timeout, which Eve keeps alive
function policyFor(customer: 'small team' | 'acme'): Policy {
  return customer === 'acme' ? { idle: 30, absolute: 30 * DAY } : { idle: 3 * DAY, absolute: 30 * DAY };
}
```

```ts wrong | Gives everyone the strictest policy
function policyFor(customer: 'small team' | 'acme'): Policy {
  return { idle: 30, absolute: 8 * HOUR };
}
```

hint: Print `simulate(...)` with `console.log` and change one number at a time. Which of the two moves `stolenHours`?
hint: Dana's week starts at the same minute as her last login did. A cap just above or just below seven days changes how often she has to log in.
why: While Eve is active, only the absolute timeout ends the theft. That is also the setting users feel. WorkSphere's own default is 30 days, and it accepts the longer exposure openly: detection and revocation are there to end a theft, and the timeout is the backstop.

## code | freshness | One session, two policies
see: policy

Dana has one session for Studio North and Acme. Write `check(session, workspace, now)`, which runs on every workspace route after the global limits have passed.

- If the workspace has `maxAuthAge` and more time than that has passed since `session.authTime`, return `'reauth'`.
- If the workspace has `maxIdle` and more time than that has passed since the last request of this session **in this workspace**, return `'reauth'`. No earlier request there means there is nothing to compare.
- Otherwise record `now` as the last request in this workspace, in `session.lastSeen`, and return `'ok'`.

A refused request must not be recorded.

```ts setup
interface Session { authTime: number; lastSeen: Map<string, number> }
interface Workspace { id: string; maxAuthAge?: number; maxIdle?: number }
const HOUR = 60;
```

```ts starter
function check(session: Session, workspace: Workspace, now: number): 'ok' | 'reauth' {
  const last = Math.max(...session.lastSeen.values());
  session.lastSeen.set(workspace.id, now);
  return now - last > (workspace.maxIdle ?? Infinity) ? 'reauth' : 'ok';
}
```

```ts tests
const studio: Workspace = { id: 'w_studio' };
const acme: Workspace = { id: 'w_acme', maxAuthAge: 8 * HOUR, maxIdle: 30 };
const login = (at: number): Session => ({ authTime: at, lastSeen: new Map() });
test('at 18:05 Studio North opens and Acme asks for the password', () => {
  const s = login(9 * HOUR);
  assert.equal(check(s, studio, 18 * HOUR + 5), 'ok', 'Studio North sets no limits');
  assert.equal(check(s, acme, 18 * HOUR + 6), 'reauth', 'nine hours is more than Acme\'s eight');
});
test('work in Studio North does not keep Acme warm', () => {
  const s = login(9 * HOUR);
  assert.equal(check(s, acme, 9 * HOUR), 'ok');
  for (let t = 9 * HOUR; t <= 9 * HOUR + 40; t += 5) check(s, studio, t);
  assert.equal(check(s, acme, 9 * HOUR + 40), 'reauth', '40 minutes without a request to Acme');
});
test('steady work in Acme is never interrupted before the eight hours', () => {
  const s = login(9 * HOUR);
  for (let t = 9 * HOUR; t <= 17 * HOUR; t += 25) assert.equal(check(s, acme, t), 'ok', `minute ${t - 9 * HOUR} after login`);
});
test('a first visit to Acme is judged by the login time alone', () => {
  assert.equal(check(login(9 * HOUR), acme, 12 * HOUR), 'ok');
});
test('asking twice does not help: a refused request is not activity', () => {
  const s = login(9 * HOUR);
  check(s, acme, 9 * HOUR);
  assert.equal(check(s, acme, 10 * HOUR), 'reauth');
  assert.equal(check(s, acme, 10 * HOUR + 1), 'reauth', 'pressing reload must not get around the login');
});
```

```ts solution
function check(session: Session, workspace: Workspace, now: number): 'ok' | 'reauth' {
  const { id, maxAuthAge, maxIdle } = workspace;
  if (maxAuthAge !== undefined && now - session.authTime > maxAuthAge) return 'reauth';
  const last = session.lastSeen.get(id);
  if (maxIdle !== undefined && last !== undefined && now - last > maxIdle) return 'reauth';
  session.lastSeen.set(id, now);
  return 'ok';
}
```

```ts wrong | Records the request before it decides, so a reload gets in
function check(session: Session, workspace: Workspace, now: number): 'ok' | 'reauth' {
  const last = session.lastSeen.get(workspace.id);
  session.lastSeen.set(workspace.id, now);
  if (workspace.maxAuthAge !== undefined && now - session.authTime > workspace.maxAuthAge) return 'reauth';
  return workspace.maxIdle !== undefined && last !== undefined && now - last > workspace.maxIdle ? 'reauth' : 'ok';
}
```

```ts wrong | Uses the session's latest activity anywhere
function check(session: Session, workspace: Workspace, now: number): 'ok' | 'reauth' {
  if (workspace.maxAuthAge !== undefined && now - session.authTime > workspace.maxAuthAge) return 'reauth';
  const last = session.lastSeen.size ? Math.max(...session.lastSeen.values()) : now;
  if (workspace.maxIdle !== undefined && now - last > workspace.maxIdle) return 'reauth';
  session.lastSeen.set(workspace.id, now);
  return 'ok';
}
```

hint: `session.lastSeen.get(workspace.id)` is the clock that matters to Acme.
hint: Write the new time on the last line before `return 'ok'`, and nowhere else.
why: The strict rule is applied at the door of the workspace that asked for it, so Acme gets its contract and Studio North never notices. The same comparison with `authTime` returns in Stage 9 as step-up, when an export asks for a login of the last few minutes.

## code | matrix | Turn the revocation matrix into code
see: revocation

Write `apply(event, current, sessions)`. `sessions` holds the live session identifiers of one user, and `current` is the one that sent the request. Return the identifiers that are live afterward. Use `newId()` when the current session must continue under a new identifier.

The events are `logout`, `logout-everywhere`, `password-change` (made while logged in), `password-reset` (by email link), `account-disabled` and `removed-from-workspace`.

```ts setup
type Event = 'logout' | 'logout-everywhere' | 'password-change' | 'password-reset' | 'account-disabled' | 'removed-from-workspace';
let issued = 0;
function newId(): string { issued += 1; return `new-${issued}`; }
```

```ts starter
function apply(event: Event, current: string, sessions: string[]): string[] {
  // Better safe than sorry?
  return [];
}
```

```ts tests
const live = ['laptop', 'phone', 'tablet'];
test('logout ends this session and no other', () => {
  assert.deepEqual(apply('logout', 'laptop', live), ['phone', 'tablet']);
});
test('three events end every session', () => {
  for (const e of ['logout-everywhere', 'password-reset', 'account-disabled'] as Event[]) assert.deepEqual(apply(e, 'laptop', live), [], e);
});
test('a password change keeps Dana logged in, here only, under a new identifier', () => {
  const after = apply('password-change', 'laptop', live);
  assert.equal(after.length, 1, 'live sessions after the change');
  assert.ok(!live.includes(after[0]), 'the old identifier still works, and so does every copy of it');
});
test('leaving a workspace is not an authentication event', () => {
  assert.deepEqual(apply('removed-from-workspace', 'laptop', live), live, 'authorization reads current membership, so no session has to end');
});
```

```ts solution
function apply(event: Event, current: string, sessions: string[]): string[] {
  switch (event) {
    case 'logout': return sessions.filter((id) => id !== current);
    case 'password-change': return [newId()];
    case 'removed-from-workspace': return sessions;
    default: return [];
  }
}
```

```ts wrong | Keeps the current identifier after a password change, and with it the thief's copy
function apply(event: Event, current: string, sessions: string[]): string[] {
  if (event === 'logout') return sessions.filter((id) => id !== current);
  if (event === 'password-change') return [current];
  return event === 'removed-from-workspace' ? sessions : [];
}
```

```ts wrong | Logs a freelancer out of every customer when one of them removes her
function apply(event: Event, current: string, sessions: string[]): string[] {
  if (event === 'logout') return sessions.filter((id) => id !== current);
  return event === 'password-change' ? [newId()] : [];
}
```

hint: Go through the table in the chapter row by row. Only two events leave anything unchanged.
why: These answers are cheap to agree on today and expensive to argue about during an incident. Unknown events end everything here, which is the safe direction, and the status check on each request still catches a disabled account if this code never runs.
