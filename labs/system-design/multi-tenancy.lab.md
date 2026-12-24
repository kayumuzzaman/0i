---
title: Keep Acme out of Birch's photos
minutes: 45
goal: Put the tenant into the keys, add a second lock with row-level security, write the test suite that attacks the boundary, and stop one tenant's backlog from becoming everyone's.
---
Acme, Birch and Cedar share one database and one set of workers. You make two promises to them: no tenant ever sees another's data, and no tenant's load slows down another. In these tasks the first promise is broken in the keys, in a query, and at the edges. Then a thousand exports arrive to break the second one.

## sql | keys | Put the tenant into the keys
see: data

The tables below were made for one customer. In `users`, the primary key is `id` and the email is unique. In `photos`, `owner_id` references `users (id)`. Two things go wrong now that they are shared. Ana cannot have an account at both Acme and Birch with the same address, and one bug can give Acme's photo to a user of Birch.

Change the constraints, not the data:

- an email is unique within a tenant,
- the owner of a photo must be a user of the photo's own tenant.

A foreign key can only reference columns that are unique together. The existing constraints are named `users_email_key`, `users_pkey` and `photos_owner_id_fkey`.

```sql before
CREATE TABLE users (tenant_id text NOT NULL, id int PRIMARY KEY, email text NOT NULL UNIQUE);
CREATE TABLE photos (tenant_id text NOT NULL, id int PRIMARY KEY, owner_id int NOT NULL REFERENCES users (id), caption text);
INSERT INTO users VALUES ('acme', 1, 'ana@example.com'), ('acme', 2, 'ali@example.com'), ('birch', 3, 'ben@example.com');
INSERT INTO photos VALUES ('acme', 10, 1, 'Logo draft'), ('birch', 30, 3, 'School fair');
```

```sql starter
-- Drop what is wrong, then add constraints that include the tenant.
ALTER TABLE users DROP CONSTRAINT users_email_key;
```

```sql verify
-- Ana can also have an account at Birch
INSERT INTO users VALUES ('birch', 4, 'ana@example.com');
-- The same address twice in one tenant is still refused
INSERT INTO users VALUES ('acme', 5, 'ali@example.com');
-- A photo of Acme cannot belong to a user of Birch
INSERT INTO photos VALUES ('acme', 11, 3, 'Attached to the wrong tenant');
-- A photo with an owner of its own tenant is accepted
INSERT INTO photos VALUES ('birch', 31, 3, 'Sports day');
-- The rows at the end
SELECT 'user' AS kind, tenant_id, id, email AS what FROM users UNION ALL SELECT 'photo', tenant_id, id, caption FROM photos ORDER BY 1, 2, 3;
```

```sql solution
ALTER TABLE photos DROP CONSTRAINT photos_owner_id_fkey;
ALTER TABLE users DROP CONSTRAINT users_pkey, DROP CONSTRAINT users_email_key;
ALTER TABLE users ADD PRIMARY KEY (tenant_id, id), ADD UNIQUE (tenant_id, email);
ALTER TABLE photos ADD FOREIGN KEY (tenant_id, owner_id) REFERENCES users (tenant_id, id);
```

```sql wrong | Makes the email unique per tenant and leaves the foreign key without one
ALTER TABLE users DROP CONSTRAINT users_email_key;
ALTER TABLE users ADD UNIQUE (tenant_id, email);
```

```sql wrong | Removes the unique rule on the email and puts nothing in its place
ALTER TABLE users DROP CONSTRAINT users_email_key;
ALTER TABLE users ADD UNIQUE (tenant_id, id);
ALTER TABLE photos DROP CONSTRAINT photos_owner_id_fkey;
ALTER TABLE photos ADD FOREIGN KEY (tenant_id, owner_id) REFERENCES users (tenant_id, id);
```

hint: The foreign key needs the primary key it points to. Drop the foreign key first, and add it again last.
hint: `UNIQUE (tenant_id, email)` allows the same address in two tenants. `FOREIGN KEY (tenant_id, owner_id) REFERENCES users (tenant_id, id)` ties photo and owner to one tenant.
why: The global rule on the email did more harm than blocking Ana. A signup at Acme that failed with "already in use" told Acme who is a customer of Birch. With the tenant in every key, the table is also ready to be split by tenant later.

## sql | rls | Add the second lock
see: rls

One report query forgot its `WHERE tenant_id = …`. Make PostgreSQL add the condition by itself, for every query on `photos`.

The application connects as the role `app`, which **also owns the table**. It sets `app.tenant_id` at the start of each request, so `current_setting('app.tenant_id')::int` is the tenant: 1 is Acme and 2 is Birch. If no tenant is set, a query must fail with an error.

The checks connect as `app` and then run queries that contain no condition at all.

```sql before
DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app') THEN CREATE ROLE app; END IF; END $$;
GRANT USAGE ON SCHEMA public TO app;
CREATE TABLE photos (tenant_id int NOT NULL, id int NOT NULL, caption text, PRIMARY KEY (tenant_id, id));
INSERT INTO photos VALUES (1, 1, 'Logo draft'), (1, 2, 'Office'), (2, 1, 'School fair');
ALTER TABLE photos OWNER TO app;
```

```sql variant
INSERT INTO photos VALUES (3, 1, 'Front page'), (2, 2, 'Sports day');
```

```sql starter
ALTER TABLE photos ENABLE ROW LEVEL SECURITY;
```

```sql verify
-- The application connects
SET ROLE app;
-- With no tenant set, a query fails instead of returning everything
SELECT * FROM photos ORDER BY tenant_id, id;
-- A request for Birch begins
SELECT set_config('app.tenant_id', '2', false);
-- Birch sees only its own photos
SELECT * FROM photos ORDER BY tenant_id, id;
-- An UPDATE with no WHERE changes only photos of Birch
UPDATE photos SET caption = 'changed by Birch' RETURNING tenant_id, id;
-- Birch cannot insert a photo for Acme
INSERT INTO photos VALUES (1, 9, 'planted by Birch');
-- A request for Acme begins on the same connection
SELECT set_config('app.tenant_id', '1', false);
-- Acme sees its photos, and nobody has touched them
SELECT * FROM photos ORDER BY tenant_id, id;
```

```sql solution
ALTER TABLE photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE photos FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON photos
  USING (tenant_id = current_setting('app.tenant_id')::int);
```

```sql wrong | Leaves out FORCE, so the owner of the table walks past the policy
ALTER TABLE photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON photos USING (tenant_id = current_setting('app.tenant_id')::int);
```

```sql wrong | Covers reading only, so writes are not covered as they should be
ALTER TABLE photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE photos FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON photos FOR SELECT USING (tenant_id = current_setting('app.tenant_id')::int);
CREATE POLICY writes ON photos FOR INSERT WITH CHECK (true);
```

```sql wrong | Lets everything through when no tenant is set
ALTER TABLE photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE photos FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON photos
  USING (tenant_id = coalesce(nullif(current_setting('app.tenant_id', true), '')::int, tenant_id));
```

hint: You need three statements: enable row-level security, force it for the owner, and create a policy.
hint: `CREATE POLICY name ON photos USING (condition)` covers reading and writing. With no `WITH CHECK`, the same condition is applied to new rows.
why: The forgotten condition is now harmless in this database. Two edges remain. A superuser or a role with `BYPASSRLS` still sees everything, so the application must never connect as one. And on pooled connections, set the tenant for the transaction only, with `true` as the third argument, or the next request inherits it.

## code | attack | Write the test suite that attacks the boundary
see: leaks

Leaks rarely come from the main query. Write `findLeaks(app)`, which finds them in any version of the API. It returns the names of the leaking routes, each once, in any order.

`app.routes` lists the routes. `app.call(tenant, route, id)` sends a request with that tenant's login and returns `{ status, body }`. A route whose name contains `:id` works on one item. `app.idsOf(tenant, route)` gives the IDs that the tenant owns there. Other routes are lists and need no ID. Everything that belongs to Birch has the word `birch` in its body.

Attack as Acme. For Birch's items, only status 404 is correct, because 403 confirms that the item exists. A list must not contain Birch's data, even right after Birch has asked for it. A 404 is worth nothing if the item is gone afterwards, so check with Birch's login that it is still there: `GET` on the same path must return 200.

```ts setup
interface Reply { status: number; body: string }
interface App { routes: string[]; idsOf(tenant: string, route: string): number[]; call(tenant: string, route: string, id?: number): Reply }
type Flaw = 'no owner check' | 'says forbidden' | 'shared cache' | 'deletes anyway' | '';
function photoApp(flaws: Record<string, Flaw> = {}): App {
  const items = new Map([1, 2, 3, 4].map((id) => [id, id % 2 ? 'acme' : 'birch']));
  const cache = new Map<string, string>();
  return {
    routes: ['GET /photos', 'GET /feed', 'GET /photos/:id', 'DELETE /photos/:id'],
    idsOf: (tenant) => [...items].filter(([, owner]) => owner === tenant).map(([id]) => id),
    call(tenant, route, id = 0) {
      const flaw = flaws[route] ?? '';
      if (!route.includes(':id')) {
        const key = flaw === 'shared cache' ? route : `t:${tenant}:${route}`;
        if (!cache.has(key)) cache.set(key, [...items].filter(([, o]) => o === tenant).map(([i, o]) => `${o} photo ${i}`).join(', '));
        return { status: 200, body: cache.get(key)! };
      }
      const owner = items.get(id);
      const mine = owner === tenant || (flaw === 'no owner check' && owner !== undefined);
      if (route.startsWith('DELETE') && (mine || flaw === 'deletes anyway')) items.delete(id);
      if (mine) return { status: 200, body: `${owner} photo ${id}` };
      return owner && flaw === 'says forbidden' ? { status: 403, body: '' } : { status: 404, body: '' };
    },
  };
}
```

```ts starter
function findLeaks(app: App): string[] {
  const leaks: string[] = [];
  for (const route of app.routes) {
    const reply = app.call('acme', route);          // no attack yet: it asks for nothing that belongs to Birch
    if (reply.body.includes('birch')) leaks.push(route);
  }
  return leaks;
}
```

```ts tests
test('an API without leaks gives an empty list', () => {
  assert.deepEqual(findLeaks(photoApp()), []);
});
test('a photo that is looked up by ID alone is found', () => {
  assert.deepEqual(findLeaks(photoApp({ 'GET /photos/:id': 'no owner check' })), ['GET /photos/:id']);
});
test('403 is a leak too: it says that the photo exists', () => {
  assert.deepEqual(findLeaks(photoApp({ 'GET /photos/:id': 'says forbidden' })), ['GET /photos/:id']);
});
test('a cache key without the tenant is found', () => {
  assert.deepEqual(findLeaks(photoApp({ 'GET /feed': 'shared cache' })), ['GET /feed']);
});
test('a route that answers 404 and deletes the photo anyway is found', () => {
  assert.deepEqual(findLeaks(photoApp({ 'DELETE /photos/:id': 'deletes anyway' })), ['DELETE /photos/:id']);
});
test('several leaks are all found, each named once', () => {
  const flaws: Record<string, Flaw> = { 'GET /photos/:id': 'says forbidden', 'DELETE /photos/:id': 'no owner check', 'GET /photos': 'shared cache' };
  assert.deepEqual(findLeaks(photoApp(flaws)).sort(), Object.keys(flaws).sort());
});
```

```ts solution
function findLeaks(app: App): string[] {
  return app.routes.filter((route) => {
    if (!route.includes(':id')) {
      app.call('birch', route);                              // the victim asks first and fills any shared cache
      return app.call('acme', route).body.includes('birch');
    }
    const path = route.slice(route.indexOf(' ') + 1);
    let leaks = false;
    for (const id of app.idsOf('birch', route)) {
      if (app.call('acme', route, id).status !== 404) leaks = true;
      if (app.call('birch', `GET ${path}`, id).status !== 200) leaks = true;
    }
    return leaks;
  });
}
```

```ts wrong | Believes the status and never looks whether the photo is still there
function findLeaks(app: App): string[] {
  return app.routes.filter((route) => {
    if (!route.includes(':id')) { app.call('birch', route); return app.call('acme', route).body.includes('birch'); }
    return app.idsOf('birch', route).some((id) => app.call('acme', route, id).status !== 404);
  });
}
```

```ts wrong | Asks as Acme first, so Acme fills the shared cache and nothing shows
function findLeaks(app: App): string[] {
  return app.routes.filter((route) => {
    if (!route.includes(':id')) return app.call('acme', route).body.includes('birch');
    return app.idsOf('birch', route).map((id) => app.call('acme', route, id).status !== 404 || app.call('birch', route.replace(/^\w+/, 'GET'), id).status !== 200).some(Boolean);
  });
}
```

hint: For a list, the order matters: let Birch ask first, then Acme. A cache with a shared key now answers Acme with Birch's data.
hint: For an item, do two things for each ID that Birch owns: attack it as Acme, then look at it as Birch.
why: The function knows nothing about photos. It works for any route that is added later, which is the point: isolation is then checked by a machine on every change. Row-level security would have stopped the flaws that begin in the database. It knows nothing about the cache.

## code | fair | Give each tenant its turn, and a limit
see: noisy-neighbors

Acme queues 1,000 exports. Birch asks for one thumbnail a moment later. Write a queue that serves the tenants in turn and never runs more than `limit` jobs of one tenant at a time.

- `push(tenant, job)` adds a job. A tenant that has no waiting job joins at the end of the turn order.
- `pop()` starts the next job. Go through the tenants in turn order, pass over those that already have `limit` jobs running, and return `{ tenant, job }`. That tenant then moves to the end. Return `undefined` if nothing may start.
- `done(tenant)` reports that one running job of that tenant has finished.

```ts starter
class FairQueue {
  private jobs: { tenant: string; job: string }[] = [];
  constructor(private limit: number) {}

  push(tenant: string, job: string): void { this.jobs.push({ tenant, job }); }

  pop(): { tenant: string; job: string } | undefined { return this.jobs.shift(); }

  done(tenant: string): void {}
}
```

```ts tests
function queueOf(limit: number, work: Record<string, number>) {
  const queue = new FairQueue(limit);
  for (const [tenant, n] of Object.entries(work)) for (let i = 1; i <= n; i += 1) queue.push(tenant, `${tenant[0]}${i}`);
  const take = (n: number) => Array.from({ length: n }, () => queue.pop()?.job ?? '-');
  return { queue, take };
}
test('1,000 jobs of Acme, two of Birch and one of Cedar start as a1, b1, c1, a2, b2, a3', () => {
  const { take } = queueOf(1000, { acme: 1000, birch: 2, cedar: 1 });
  assert.deepEqual(take(6), ['a1', 'b1', 'c1', 'a2', 'b2', 'a3']);
});
test('with a limit of 2, the third job of Acme waits while workers are free', () => {
  const { queue, take } = queueOf(2, { acme: 1000 });
  assert.deepEqual(take(3), ['a1', 'a2', '-']);
  queue.done('acme');
  assert.deepEqual(take(2), ['a3', '-']);
});
test('a tenant at its limit does not block the ones behind it', () => {
  const { queue, take } = queueOf(1, { acme: 1000 });
  assert.deepEqual(take(1), ['a1']);
  queue.push('birch', 'b1');
  assert.deepEqual(take(2), ['b1', '-']);
});
test('a tenant that was passed over keeps its place at the front', () => {
  const { queue, take } = queueOf(1, { acme: 5, birch: 5, cedar: 5 });
  assert.deepEqual(take(4), ['a1', 'b1', 'c1', '-']);
  queue.done('cedar'); queue.done('acme');
  assert.deepEqual(take(2), ['a2', 'c2']);
});
test('every job starts exactly once', () => {
  const { queue } = queueOf(3, { acme: 50, birch: 7, cedar: 20 });
  const started: string[] = [];
  for (let next = queue.pop(); next; next = queue.pop()) { started.push(next.job); queue.done(next.tenant); }
  assert.equal(new Set(started).size, 77, 'different jobs started');
  assert.equal(started.length, 77, 'jobs started');
});
test('a tenant whose queue ran empty can come back', () => {
  const q = new FairQueue(5);
  q.push('acme', 'a1');
  assert.equal(q.pop()?.job, 'a1');
  q.push('acme', 'a2');
  assert.equal(q.pop()?.job, 'a2', 'the second job was never started');
});
```

```ts solution
class FairQueue {
  private waiting = new Map<string, string[]>();
  private order: string[] = [];
  private running = new Map<string, number>();
  constructor(private limit: number) {}

  push(tenant: string, job: string): void {
    const jobs = this.waiting.get(tenant);
    if (jobs) { jobs.push(job); return; }
    this.waiting.set(tenant, [job]);
    this.order.push(tenant);
  }

  pop(): { tenant: string; job: string } | undefined {
    const at = this.order.findIndex((t) => (this.running.get(t) ?? 0) < this.limit);
    if (at < 0) return undefined;
    const [tenant] = this.order.splice(at, 1);
    const jobs = this.waiting.get(tenant)!;
    const job = jobs.shift()!;
    if (jobs.length > 0) this.order.push(tenant); else this.waiting.delete(tenant);
    this.running.set(tenant, (this.running.get(tenant) ?? 0) + 1);
    return { tenant, job };
  }

  done(tenant: string): void {
    this.running.set(tenant, Math.max(0, (this.running.get(tenant) ?? 0) - 1));
  }
}
```

```ts wrong | Takes turns, but looks only at the first tenant, so one at its limit blocks all others
class FairQueue {
  private waiting = new Map<string, string[]>(); private order: string[] = []; private running = new Map<string, number>();
  constructor(private limit: number) {}
  push(tenant: string, job: string): void {
    const jobs = this.waiting.get(tenant);
    if (jobs) jobs.push(job); else { this.waiting.set(tenant, [job]); this.order.push(tenant); }
  }
  pop(): { tenant: string; job: string } | undefined {
    const tenant = this.order[0];
    if (!tenant || (this.running.get(tenant) ?? 0) >= this.limit) return undefined;
    this.order.shift();
    const jobs = this.waiting.get(tenant)!; const job = jobs.shift()!;
    if (jobs.length > 0) this.order.push(tenant); else this.waiting.delete(tenant);
    this.running.set(tenant, (this.running.get(tenant) ?? 0) + 1);
    return { tenant, job };
  }
  done(tenant: string): void { this.running.set(tenant, (this.running.get(tenant) ?? 1) - 1); }
}
```

```ts wrong | Takes turns and has no limit, so one tenant fills every free worker
class FairQueue {
  private waiting = new Map<string, string[]>(); private order: string[] = [];
  constructor(private limit: number) {}
  push(tenant: string, job: string): void {
    const jobs = this.waiting.get(tenant);
    if (jobs) jobs.push(job); else { this.waiting.set(tenant, [job]); this.order.push(tenant); }
  }
  pop(): { tenant: string; job: string } | undefined {
    const tenant = this.order.shift();
    if (!tenant) return undefined;
    const jobs = this.waiting.get(tenant)!; const job = jobs.shift()!;
    if (jobs.length > 0) this.order.push(tenant); else this.waiting.delete(tenant);
    return { tenant, job };
  }
  done(tenant: string): void {}
}
```

hint: Keep three things: the waiting jobs of each tenant, the order of the tenants that have waiting jobs, and the number of running jobs of each tenant.
hint: In `pop`, find the first tenant in the order that is below its limit. Take that one out of the order, and put it back at the end if it has more work.
why: Turns alone are not enough. When the exports are slow and nobody else is asking, Acme would fill all the workers, and Birch's thumbnail would wait for an export to finish although it is first in line. The limit keeps some workers free for whoever comes next.

## number | shuffle | Count who shares the bad tenant's fate
see: shuffle-sharding

You have 16 stateless workers and give each tenant 4 of them. One tenant sends requests that crash every worker it uses.

First divide the workers into fixed shards of 4. Then use shuffle sharding, where each tenant gets its own combination of 4 out of 16. Clients retry on another worker of their set when one fails.

field: Tenants down with fixed shards || 25 || 1% || %
field: Combinations of 4 out of 16 workers || 1820 || 0.1% || sets
field: Tenants down with shuffle sharding || 0.0549 || 3% || %
field: Tenants that lose some of their workers, but not all || 72.7 || 1% || %

hint: The number of combinations is 16 × 15 × 14 × 13 ÷ (4 × 3 × 2 × 1).
hint: For the last field, count the sets that avoid all four bad workers: 4 out of the remaining 12. All other sets, except the bad one itself, are hit in part.
why: Nearly three tenants in four lose a worker, and almost none lose all four. So the whole benefit rests on the retry: a client that does not try its other workers turns the 0.05% into an outage for most of your customers.
