---
title: Draw a boundary, defend it, then move it out
minutes: 45
goal: Find service boundaries in the commit history, fail the build when a module reads another one's tables, and steer traffic to an extracted service so that every step can be undone.
---
The photo app is one monolith with eight capabilities and three teams. Someone has proposed one service for each noun. Before anybody writes a network call, you will look for the lines that the code already has, defend them inside the monolith, and then move one capability out.

## code | split | Find the boundaries in the commit history
see: boundaries

Things that change together belong together, and the history shows what does. Each commit is the list of capabilities it touched. A split is a list of services, and each service is a list of capabilities.

- `crossing(commits, split)` returns the share of commits, from 0 to 1, that touch more than one service. Each of those needs several teams and several deploys.
- `bestSplit(commits, capabilities, services, largest)` returns the split with the smallest share. It has exactly `services` services, none is empty, and none has more than `largest` capabilities. If several are equally good, return any of them.

There are at most eight capabilities and three services, so you can try every assignment.

```ts setup
type Split = string[][];
const CAPABILITIES = ['login', 'profile', 'uploads', 'processing', 'follows', 'feed', 'comments', 'billing'];
// 100 commits from the photo app's repository
const HISTORY: string[][] = ([
  [14, ['login', 'profile']], [22, ['uploads', 'processing']], [18, ['feed', 'comments']], [15, ['follows', 'feed']], [6, ['feed']],
  [8, ['billing']], [5, ['billing', 'profile']], [4, ['uploads', 'feed']], [3, ['profile', 'comments']], [5, ['login']],
] as [number, string[]][]).flatMap(([times, touched]) => Array.from({ length: times }, () => touched));
```

```ts starter
function crossing(commits: string[][], split: Split): number {
  return 0;
}
function bestSplit(commits: string[][], capabilities: string[], services: number, largest: number): Split {
  // One service for each noun, as somebody proposed.
  return capabilities.map((c) => [c]);
}
```

```ts tests
const nouns = CAPABILITIES.map((c) => [c]);
const sorted = (split: Split) => split.map((s) => [...s].sort().join('+')).sort();
test('a monolith has no commit that crosses a service', () => {
  assert.equal(crossing(HISTORY, [CAPABILITIES]), 0);
});
test('with a service for every noun, 81 of 100 commits cross', () => {
  assert.close(crossing(HISTORY, nouns), 0.81, 1e-9);
});
test('a commit that touches three services is still one commit', () => {
  assert.equal(crossing([['a', 'b', 'c'], ['a']], [['a'], ['b'], ['c']]), 0.5);
});
test('it works for two services, and both exist even if one would cross less', () => {
  assert.deepEqual(sorted(bestSplit([['a', 'b'], ['a', 'b'], ['b', 'c']], ['a', 'b', 'c'], 2, 2)), ['a+b', 'c']);
  assert.deepEqual(sorted(bestSplit([['a', 'b']], ['a', 'b'], 2, 2)), ['a', 'b'], 'exactly two services were asked for, and none may be empty');
});
test('the best split for three teams puts together what changes together', () => {
  const split = bestSplit(HISTORY, CAPABILITIES, 3, 3);
  assert.deepEqual(sorted(split), ['billing+login+profile', 'comments+feed+follows', 'processing+uploads']);
});
test('and only 7 of 100 commits cross it', () => {
  assert.close(crossing(HISTORY, bestSplit(HISTORY, CAPABILITIES, 3, 3)), 0.07, 1e-9);
});
test('the limits are kept: the right number of services, none empty, none too large', () => {
  const split = bestSplit([['a', 'b', 'c', 'd']], ['a', 'b', 'c', 'd', 'e'], 3, 2);
  assert.deepEqual(split.map((s) => s.length).sort(), [1, 2, 2]);
  assert.deepEqual(split.flat().sort(), ['a', 'b', 'c', 'd', 'e'], 'every capability is in one service');
});
```

```ts solution
function crossing(commits: string[][], split: Split): number {
  const home = new Map(split.flatMap((service, i) => service.map((c) => [c, i] as const)));
  return commits.filter((touched) => new Set(touched.map((c) => home.get(c))).size > 1).length / commits.length;
}
function bestSplit(commits: string[][], capabilities: string[], services: number, largest: number): Split {
  let best: Split = [];
  let lowest = Infinity;
  for (let n = 0; n < services ** capabilities.length; n += 1) {
    const split: Split = Array.from({ length: services }, () => []);
    let rest = n;
    for (const c of capabilities) { split[rest % services].push(c); rest = Math.floor(rest / services); }
    if (split.some((s) => s.length === 0 || s.length > largest)) continue;
    const share = crossing(commits, split);
    if (share < lowest) { lowest = share; best = split; }
  }
  return best;
}
```

```ts wrong | Splits the list in equal parts, by where the names happen to stand
function crossing(commits: string[][], split: Split): number {
  const home = new Map(split.flatMap((service, i) => service.map((c) => [c, i] as const)));
  return commits.filter((touched) => new Set(touched.map((c) => home.get(c))).size > 1).length / commits.length;
}
function bestSplit(commits: string[][], capabilities: string[], services: number, largest: number): Split {
  return Array.from({ length: services }, (_, i) => capabilities.filter((_c, j) => Math.floor(j / largest) === i));
}
```

```ts wrong | Counts each crossing capability and not each commit
function crossing(commits: string[][], split: Split): number {
  const home = new Map(split.flatMap((service, i) => service.map((c) => [c, i] as const)));
  return commits.reduce((n, touched) => n + (new Set(touched.map((c) => home.get(c))).size > 1 ? touched.length : 0), 0) / commits.length;
}
function bestSplit(commits: string[][], capabilities: string[], services: number, largest: number): Split {
  return [['login', 'profile', 'billing'], ['uploads', 'processing'], ['follows', 'feed', 'comments']];
}
```

```ts wrong | Returns fewer services than were asked for, because fewer cross less
function crossing(commits: string[][], split: Split): number {
  const home = new Map(split.flatMap((s, i) => s.map((c) => [c, i] as const)));
  return commits.filter((c) => new Set(c.map((x) => home.get(x))).size > 1).length / commits.length;
}
function bestSplit(commits: string[][], capabilities: string[], services: number, largest: number): Split {
  let best: Split = [], score = Infinity;
  for (let code = 0; code < services ** capabilities.length; code++) {
    const split: Split = Array.from({ length: services }, () => []); let c = code;
    for (const cap of capabilities) { split[c % services].push(cap); c = Math.floor(c / services); }
    if (split.some((s) => s.length > largest)) continue;
    const x = crossing(commits, split); if (x < score) { score = x; best = split.filter((s) => s.length); }
  }
  return best;
}
```

```ts wrong | Counts a commit once for every service it touches too many
function crossing(commits: string[][], split: Split): number {
  const home = new Map(split.flatMap((s, i) => s.map((c) => [c, i] as const)));
  return commits.reduce((n, c) => n + new Set(c.map((x) => home.get(x))).size - 1, 0) / commits.length;
}
function bestSplit(commits: string[][], capabilities: string[], services: number, largest: number): Split {
  let best: Split = [], score = Infinity;
  for (let code = 0; code < services ** capabilities.length; code++) {
    const split: Split = Array.from({ length: services }, () => []); let c = code;
    for (const cap of capabilities) { split[c % services].push(cap); c = Math.floor(c / services); }
    if (split.some((s) => !s.length || s.length > largest)) continue;
    const x = crossing(commits, split); if (x < score) { score = x; best = split; }
  }
  return best;
}
```

```ts wrong | Always makes three services
function crossing(commits: string[][], split: Split): number {
  const home = new Map(split.flatMap((s, i) => s.map((c) => [c, i] as const)));
  return commits.filter((c) => new Set(c.map((x) => home.get(x))).size > 1).length / commits.length;
}
function bestSplit(commits: string[][], capabilities: string[], services: number, largest: number): Split {
  let best: Split = [], score = Infinity;
  for (let code = 0; code < 3 ** capabilities.length; code++) {
    const split: Split = Array.from({ length: 3 }, () => []); let c = code;
    for (const cap of capabilities) { split[c % 3].push(cap); c = Math.floor(c / 3); }
    if (split.some((s) => !s.length || s.length > largest)) continue;
    const x = crossing(commits, split); if (x < score) { score = x; best = split; }
  }
  return best;
}
```

hint: Turn the split into a map from capability to service number. A commit crosses if its capabilities have more than one number.
hint: Read a number from 0 to `services ** capabilities.length` in base `services`. Each digit is the service of one capability.
why: The noun split forces coordination on 81 commits in 100, and the split you found on 7. Treat the result as evidence and not as an order: billing landed beside login only because of five commits. It changes slowly and must be exact, which is a good reason to give it a boundary of its own.

## code | tables | Fail the build when a module reads another's tables
see: modular-monolith

The chapter's build check catches imports that reach inside a module. This one guards the other door: SQL. Write `findTableViolations(files, owners)`. Each file in `src/modules/<module>/…` may use only the tables that its own module owns. Return one `{ path, table }` for each table that a file uses and should not, once per file, in any order.

SQL appears only inside `` sql`…` `` templates. A table name follows `FROM`, `JOIN`, `INTO` or `UPDATE`, in upper or lower case. Ignore names that are not in `owners`, and files outside `src/modules/`.

```ts setup
interface Violation { path: string; table: string }
const OWNERS: Record<string, string> = { users: 'identity', photos: 'media', follows: 'feed', feed_items: 'feed', invoices: 'billing' };
const FILES: Record<string, string> = {
  'src/modules/identity/login.ts': 'const u = await sql`SELECT id FROM users WHERE email = ${email}`;',
  'src/modules/feed/page.ts': 'import { namesOf } from "../identity";\nconst rows = await sql`SELECT * FROM feed_items f\n  JOIN photos p ON p.id = f.photo_id\n  join users u ON u.id = p.owner_id`;',
  'src/modules/feed/names.ts': '// Names come from users, through the public interface of identity.\nexport { namesOf } from "../identity";',
  'src/modules/billing/close.ts': 'await sql`UPDATE invoices SET paid = true`;\nawait sql`update users SET plan = ${plan}`;\nawait sql`UPDATE users SET seen = now()`;',
  'src/modules/media/store.ts': 'await sql`INSERT INTO photos (id) VALUES (${id})`;\nawait sql`WITH recent AS (SELECT 1) SELECT * FROM recent`;',
  'src/reports/nightly.ts': 'await sql`SELECT count(*) FROM users`;',
};
```

```ts starter
function findTableViolations(files: Record<string, string>, owners: Record<string, string>): Violation[] {
  return [];
}
```

```ts tests
const key = (v: Violation) => `${v.path} ${v.table}`;
const found = (files: Record<string, string>) => findTableViolations(files, OWNERS).map(key).sort();
const only = (path: string) => found({ [path]: FILES[path] });
test('a module may use its own tables', () => {
  assert.deepEqual(only('src/modules/identity/login.ts'), []);
  assert.deepEqual(only('src/modules/media/store.ts'), [], 'media owns photos, and "recent" is not a table');
});
test('a join against another module is caught, in either case', () => {
  assert.deepEqual(only('src/modules/feed/page.ts'), ['src/modules/feed/page.ts photos', 'src/modules/feed/page.ts users']);
});
test('a write to another module is caught, and reported once for the file', () => {
  assert.deepEqual(only('src/modules/billing/close.ts'), ['src/modules/billing/close.ts users']);
});
test('a comment and an import are not SQL', () => {
  assert.deepEqual(only('src/modules/feed/names.ts'), []);
});
test('a column with the name of a table is not a table, and users_seen is not users', () => {
  const path = 'src/modules/feed/counts.ts';
  assert.deepEqual(found({ [path]: 'await sql`SELECT photos FROM feed_items JOIN users_seen ON true`;' }), []);
});
test('files outside the modules are left alone', () => {
  assert.deepEqual(only('src/reports/nightly.ts'), []);
});
test('the whole repository has three violations', () => {
  assert.equal(found(FILES).length, 3);
});
```

```ts solution
function findTableViolations(files: Record<string, string>, owners: Record<string, string>): Violation[] {
  const violations: Violation[] = [];
  for (const [path, source] of Object.entries(files)) {
    const module = /^src\/modules\/([^/]+)\//.exec(path)?.[1];
    if (!module) continue;
    const used = new Set<string>();
    for (const [, query] of source.matchAll(/sql`([^`]*)`/g)) {
      for (const [, table] of query.matchAll(/\b(?:from|join|into|update)\s+([a-z_]+)/gi)) used.add(table.toLowerCase());
    }
    for (const table of used) {
      if (Object.hasOwn(owners, table) && owners[table] !== module) violations.push({ path, table });
    }
  }
  return violations;
}
```

```ts wrong | Looks only at FROM, so joins and writes get through
function findTableViolations(files: Record<string, string>, owners: Record<string, string>): Violation[] {
  const out: Violation[] = [];
  for (const [path, source] of Object.entries(files)) {
    const module = /^src\/modules\/([^/]+)\//.exec(path)?.[1];
    if (!module) continue;
    const used = new Set([...source.matchAll(/sql`([^`]*)`/g)].flatMap((q) => [...q[1].matchAll(/\bfrom\s+([a-z_]+)/gi)].map((m) => m[1])));
    for (const table of used) if (owners[table] && owners[table] !== module) out.push({ path, table });
  }
  return out;
}
```

```ts wrong | Searches the whole file, so a comment fails the build
function findTableViolations(files: Record<string, string>, owners: Record<string, string>): Violation[] {
  const out: Violation[] = [];
  for (const [path, source] of Object.entries(files)) {
    const module = /^src\/modules\/([^/]+)\//.exec(path)?.[1];
    if (!module) continue;
    const used = new Set([...source.matchAll(/\b(?:from|join|into|update)\s+([a-z_]+)/gi)].map((m) => m[1]));
    for (const table of used) if (owners[table] && owners[table] !== module) out.push({ path, table });
  }
  return out;
}
```

```ts wrong | Takes every word of the query that is the name of a table
function findTableViolations(files: Record<string, string>, owners: Record<string, string>): Violation[] {
  const out: Violation[] = [];
  for (const [path, code] of Object.entries(files)) {
    const mod = /^src\/modules\/([^/]+)\//.exec(path)?.[1]; if (!mod) continue;
    const sql = [...code.matchAll(/sql`([^`]*)`/g)].map((m) => m[1]).join(' ');
    for (const table of Object.keys(owners)) if (owners[table] !== mod && new RegExp(`\\b${table}\\b`, 'i').test(sql)) out.push({ path, table });
  }
  return out;
}
```

```ts wrong | Stops reading the name too early, so users_seen counts as users
function findTableViolations(files: Record<string, string>, owners: Record<string, string>): Violation[] {
  const out: Violation[] = [];
  for (const [path, code] of Object.entries(files)) {
    const mod = /^src\/modules\/([^/]+)\//.exec(path)?.[1]; if (!mod) continue;
    const sql = [...code.matchAll(/sql`([^`]*)`/g)].map((m) => m[1]).join(' ');
    for (const table of Object.keys(owners)) if (owners[table] !== mod && new RegExp(`(FROM|JOIN|INTO|UPDATE)\\s+${table}`, 'i').test(sql)) out.push({ path, table });
  }
  return out;
}
```

hint: Work in three steps: the module from the path, the queries from the `` sql`…` `` templates, the table names from each query.
hint: `matchAll` with the flags `gi` finds every match in either case. A `Set` for each file removes repeats.
why: A join is the cheapest way across a boundary and the hardest to undo. As long as the feed joins `users`, identity cannot change a column or leave the monolith. With this check in the build, the boundary holds under deadline pressure, when rules that live in people's heads do not.

## order | extract | Put the extraction in order
see: migrating

Notifications will be the first capability to leave the monolith. These are the steps for one capability. Each step should be useful and reversible by itself, and none should ask you to separate over a network what is still tangled in one codebase.

step: Give notifications a clean interface inside the monolith, and make all other code use it
step: Remove the joins and foreign keys that link its tables to the others
step: Move its tables to a database of their own, still used by the monolith's code
step: Deploy its code as a service of its own, behind the same interface
step: Send a small share of the traffic to the new service and compare the results
step: Send all traffic to the new service, and later delete the old code

why: The code cannot leave before its data has, and the data cannot leave while other modules join against it. Teams that skip the two steps about data end with two deployables on one database, which is a distributed monolith.

## code | strangler | Steer traffic so that every step can be undone
see: migrating

Write `handle(request)` for the router in front of the monolith. `settings` can change at any time, so read it on every request.

- `paths` lists what has moved. `/notifications` covers `/notifications` and `/notifications/42`, and not `/notifications-help`. Everything else goes to the monolith.
- `'off'`: the monolith answers.
- `'shadow'`: the monolith answers. For a `GET`, also ask the new service and add the path to `differences` if its answer is not the same or if it fails. The user must not notice.
- `'on'`: users for whom `bucket(userId)` is below `percent` get the new service, and the others get the monolith.

```ts setup
interface Request { method: 'GET' | 'POST'; path: string; userId: number }
type Service = (request: Request) => string;                                  // may throw
interface Settings { paths: string[]; mode: 'off' | 'shadow' | 'on'; percent: number }
function bucket(userId: number): number {                                     // 0 to 99, and always the same for one user
  let h = Math.imul(userId ^ 0x9e3779b9, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) % 100;
}
```

```ts starter
class Router {
  differences: string[] = [];
  constructor(private monolith: Service, private extracted: Service, public settings: Settings) {}

  handle(request: Request): string {
    const moved = this.settings.paths.some((p) => request.path.startsWith(p));
    return moved ? this.extracted(request) : this.monolith(request);
  }
}
```

```ts tests
const get = (path: string, userId = 42): Request => ({ method: 'GET', path, userId });
function setup(mode: Settings['mode'], percent = 100, extracted: Service = () => 'new') {
  const calls: string[] = [];
  const router = new Router(() => 'old', (r) => { calls.push(`${r.method} ${r.path}`); return extracted(r); }, { paths: ['/notifications'], mode, percent });
  return { router, calls };
}
const users = Array.from({ length: 2000 }, (_, i) => i + 1);
const onNew = (router: Router) => users.filter((u) => router.handle(get('/notifications/42', u)) === 'new');
test('only what has moved goes to the new service, and a similar path does not', () => {
  const { router } = setup('on');
  assert.deepEqual(['/notifications', '/notifications/42', '/notifications-help', '/feed'].map((p) => router.handle(get(p))), ['new', 'new', 'old', 'old']);
});
test('off means that the monolith answers', () => {
  assert.equal(setup('off').router.handle(get('/notifications')), 'old');
});
test('shadow answers from the monolith and records the difference', () => {
  const { router } = setup('shadow');
  assert.equal(router.handle(get('/notifications/42')), 'old');
  assert.deepEqual(router.differences, ['/notifications/42']);
  const same = setup('shadow', 0, () => 'old').router;
  same.handle(get('/notifications/42'));
  assert.deepEqual(same.differences, [], 'both services gave the same answer');
});
test('in shadow mode a crash of the new service never reaches the user', () => {
  const { router } = setup('shadow', 0, () => { throw new Error('boom'); });
  assert.equal(router.handle(get('/notifications')), 'old');
  assert.deepEqual(router.differences, ['/notifications'], 'a failure is a difference too');
});
test('a POST is not sent twice in shadow mode', () => {
  const { router, calls } = setup('shadow');
  router.handle({ method: 'POST', path: '/notifications', userId: 1 });
  assert.deepEqual(calls, [], 'calls to the new service: a copied write would notify the user twice');
});
test('10 percent is about 10 percent of the users, and always the same ones', () => {
  const { router } = setup('on', 10);
  const first = onNew(router);
  assert.close(first.length / users.length, 0.1, 0.03, 'share of users on the new service');
  assert.deepEqual(onNew(router), first, 'a user must not jump between old and new');
});
test('0 percent is nobody and 100 percent is everybody', () => {
  assert.equal(onNew(setup('on', 0).router).length, 0, 'users on the new service at 0 percent');
  assert.equal(onNew(setup('on', 100).router).length, users.length, 'users on the new service at 100 percent');
});
test('raising the share only adds users, and rolling back is one setting', () => {
  const { router } = setup('on', 10);
  const early = onNew(router);
  router.settings = { ...router.settings, percent: 50 };
  const later = new Set(onNew(router));
  assert.ok(early.every((u) => later.has(u)), 'a user went back to the monolith when the share grew');
  router.settings = { ...router.settings, mode: 'off' };
  assert.equal(onNew(router).length, 0, 'users on the new service after the rollback');
});
test('off leaves the new service alone', () => {
  const { router, calls } = setup('off');
  router.handle(get('/notifications'));
  assert.deepEqual(calls, []);
});
```

```ts solution
class Router {
  differences: string[] = [];
  constructor(private monolith: Service, private extracted: Service, public settings: Settings) {}

  handle(request: Request): string {
    const { paths, mode, percent } = this.settings;
    const moved = paths.some((p) => request.path === p || request.path.startsWith(`${p}/`));
    if (!moved || mode === 'off') return this.monolith(request);
    if (mode === 'on') return bucket(request.userId) < percent ? this.extracted(request) : this.monolith(request);
    const answer = this.monolith(request);
    if (request.method === 'GET') {
      let other: string | null = null;
      try { other = this.extracted(request); } catch { /* recorded below */ }
      if (other !== answer) this.differences.push(request.path);
    }
    return answer;
  }
}
```

```ts wrong | Copies writes to the new service as well, so users are notified twice
class Router {
  differences: string[] = [];
  constructor(private monolith: Service, private extracted: Service, public settings: Settings) {}
  handle(request: Request): string {
    const { paths, mode, percent } = this.settings;
    if (mode === 'off' || !paths.some((p) => request.path === p || request.path.startsWith(`${p}/`))) return this.monolith(request);
    if (mode === 'on') return bucket(request.userId) < percent ? this.extracted(request) : this.monolith(request);
    const answer = this.monolith(request);
    let other: string | null = null;
    try { other = this.extracted(request); } catch { /* recorded below */ }
    if (other !== answer) this.differences.push(request.path);
    return answer;
  }
}
```

```ts wrong | Matches the prefix as plain text, and lets a crash in shadow mode through
class Router {
  differences: string[] = [];
  constructor(private monolith: Service, private extracted: Service, public settings: Settings) {}
  handle(request: Request): string {
    const { paths, mode, percent } = this.settings;
    if (mode === 'off' || !paths.some((p) => request.path.startsWith(p))) return this.monolith(request);
    if (mode === 'on') return bucket(request.userId) < percent ? this.extracted(request) : this.monolith(request);
    const answer = this.monolith(request);
    if (request.method === 'GET' && this.extracted(request) !== answer) this.differences.push(request.path);
    return answer;
  }
}
```

```ts wrong | Sends one user in a hundred to the new service at 0 percent
class Router {
  differences: string[] = [];
  constructor(private monolith: Service, private extracted: Service, public settings: Settings) {}
  handle(request: Request): string {
    const { paths, mode, percent } = this.settings;
    const moved = paths.some((p) => request.path === p || request.path.startsWith(p + '/'));
    if (!moved || mode === 'off') return this.monolith(request);
    if (mode === 'on') return bucket(request.userId) <= percent ? this.extracted(request) : this.monolith(request);
    const answer = this.monolith(request);
    if (request.method === 'GET') { let same = false; try { same = this.extracted(request) === answer; } catch { same = false; } if (!same) this.differences.push(request.path); }
    return answer;
  }
}
```

hint: Settle the simple cases first: a path that has not moved, and `'off'`. Both go to the monolith.
hint: In shadow mode, take the monolith's answer first and return that one. Everything about the new service happens inside a `try`.
hint: `bucket(userId) < percent` gives you both properties: the same user always lands on the same side, and a larger share keeps everybody who was already there.
why: Moving a capability is now a series of small settings, and the way back is a setting too. That is the difference between the strangler fig and a rewrite. At every moment the system works, and stopping halfway is allowed.
