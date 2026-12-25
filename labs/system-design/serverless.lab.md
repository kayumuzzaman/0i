---
title: Run the photo app's functions without surprises
minutes: 35
goal: Repair a handler that misuses its environment, work out when a burst is throttled and how much warmth prevents it, set up the thumbnail pipeline so that it cannot exhaust the database, and compute the bill.
---
The photo app has moved two jobs to functions: listing a user's photos and making thumbnails. The code is short, and most of what goes wrong is outside it: in what survives between two events, in how fast copies appear, and in what those copies do to the database.

## code | environment | Repair a handler that misuses its environment
see: lifecycle

`createFunction(platform)` runs once for each execution environment. What it returns is the handler, which runs once for each event. The starter passes a test with one request and has three faults that appear on the second:

- it opens a database connection for every event,
- one user can be shown another user's photos,
- audit lines go missing, because the environment is frozen the moment the handler returns.

Repair it. `platform.connect()` opens a connection and `platform.audit(line)` writes a line. Both return promises.

```ts setup
interface Db { photosOf(userId: string): Promise<string[]> }
class Platform {
  connections = 0; lines: string[] = []; private frozen = false;
  async connect(): Promise<Db> {
    this.connections += 1;
    return { photosOf: async (userId) => [`${userId}-1.jpg`, `${userId}-2.jpg`] };
  }
  async audit(line: string): Promise<void> {
    for (let i = 0; i < 20; i += 1) await null;                       // the write takes a moment
    if (!this.frozen) this.lines.push(line);
  }
  async invoke<T>(handler: (event: { userId: string }) => Promise<T>, userId: string): Promise<T> {
    this.frozen = false;
    const response = await handler({ userId });
    this.frozen = true;                                               // no processor time until the next event
    for (let i = 0; i < 40; i += 1) await null;
    return response;
  }
}
```

```ts starter
function createFunction(platform: Platform) {
  let user = '';
  return async (event: { userId: string }) => {
    const db = await platform.connect();
    user = user || event.userId;
    const photos = await db.photosOf(user);
    platform.audit(`${user} listed photos`);
    return { statusCode: 200, body: JSON.stringify(photos) };
  };
}
```

```ts tests
async function environment(users: string[]) {
  const platform = new Platform();
  const handler = createFunction(platform);
  const bodies: string[] = [];
  for (const user of users) bodies.push((await platform.invoke(handler, user)).body);
  return { platform, bodies };
}
test('fifty events in one environment share one connection', async () => {
  const { platform } = await environment(Array.from({ length: 50 }, (_, i) => `user${i}`));
  assert.equal(platform.connections, 1, 'connections opened');
});
test('every user sees their own photos', async () => {
  const { bodies } = await environment(['ana', 'ben', 'ana']);
  assert.deepEqual(bodies.map((b) => JSON.parse(b)[0]), ['ana-1.jpg', 'ben-1.jpg', 'ana-1.jpg']);
});
test('no audit line is lost when the environment is frozen', async () => {
  const { platform } = await environment(['ana', 'ben', 'cai']);
  assert.deepEqual(platform.lines, ['ana listed photos', 'ben listed photos', 'cai listed photos']);
});
test('a second environment opens a connection of its own', async () => {
  const [a, b] = [await environment(['ana']), await environment(['ben'])];
  assert.deepEqual([a.platform.connections, b.platform.connections], [1, 1]);
});
```

```ts solution
function createFunction(platform: Platform) {
  const dbReady = platform.connect();                  // the init stage: once for each environment
  return async (event: { userId: string }) => {
    const db = await dbReady;
    const photos = await db.photosOf(event.userId);
    await platform.audit(`${event.userId} listed photos`);
    return { statusCode: 200, body: JSON.stringify(photos) };
  };
}
```

```ts wrong | Shares the connection, but lets the audit write run on after the response
function createFunction(platform: Platform) {
  const dbReady = platform.connect();
  return async (event: { userId: string }) => {
    const photos = await (await dbReady).photosOf(event.userId);
    void platform.audit(`${event.userId} listed photos`);
    return { statusCode: 200, body: JSON.stringify(photos) };
  };
}
```

```ts wrong | Keeps the first answer outside the handler as a cache for everybody
function createFunction(platform: Platform) {
  const dbReady = platform.connect();
  let photos: string[] | null = null;
  return async (event: { userId: string }) => {
    photos ??= await (await dbReady).photosOf(event.userId);
    await platform.audit(`${event.userId} listed photos`);
    return { statusCode: 200, body: JSON.stringify(photos) };
  };
}
```

hint: Ask of each line: should it run once for each environment, or once for each event? Only the first kind belongs outside the handler.
hint: Work that has not finished when the handler returns may never finish. Await it.
why: An environment is reused by strangers, one after another. That makes it a good home for a connection and a dangerous one for anything about a user. All three faults pass a test with one request, which is why they reach production.

## code | ramp | Find out how long a burst is throttled, and what prevents it
see: scaling

A function starts with `warm` environments ready. In each second, requests for which there is no environment are throttled. After that second, the function gains up to 100 environments (1,000 in 10 seconds) if it needs them, and it never has more than `limit`. Environments are not given back during the forecast.

- `throttled(needed, warm, limit)` takes the environments needed in each second and returns how many are missing in each second.
- `keepWarm(needed, limit, patience)` returns the smallest `warm` with which at most `patience` seconds have any throttling, or `null` if no number is enough. Clients retry, so a few such seconds may be acceptable, and every warm environment costs money.

```ts starter
function throttled(needed: number[], warm: number, limit: number): number[] {
  // Assumes that scaling is instant.
  return needed.map((n) => Math.max(0, n - limit));
}
function keepWarm(needed: number[], limit: number, patience: number): number | null {
  return 0;
}
```

```ts tests
// The burst in the chapter: 500 in progress until second 5, then 4,000.
const burst = Array.from({ length: 50 }, (_, t) => (t < 5 ? 500 : 4000));
const seconds = (list: number[]) => list.filter((n) => n > 0).length;
test('steady traffic within the warm environments is never throttled', () => {
  assert.equal(seconds(throttled(Array(20).fill(300), 300, 1000)), 0);
});
test('the burst in the chapter is throttled for 35 seconds, from second 5 to second 40', () => {
  const missing = throttled(burst, 500, 5000);
  assert.equal(missing[5], 3500, 'missing in second 5');
  assert.equal(missing[6], 3400, 'missing in second 6');
  assert.equal(seconds(missing), 35, 'seconds with throttling');
});
test('with the default limit of 1,000 the burst is throttled until it ends', () => {
  const missing = throttled(burst, 500, 1000);
  assert.equal(missing[49], 3000, 'missing in the last second');
  assert.equal(seconds(missing), 45);
});
test('to throttle nobody, the whole burst must be warm', () => {
  assert.equal(keepWarm(burst, 5000, 0), 4000);
  assert.equal(keepWarm([20, 733, 733], 1000, 0), 733, 'the smallest number, not the next hundred: every warm environment costs money');
});
test('ten seconds of patience save 1,000 warm environments', () => {
  assert.equal(keepWarm(burst, 5000, 10), 3000);
});
test('with 35 seconds of patience, the usual 500 are enough', () => {
  assert.equal(keepWarm(burst, 5000, 35), 500);
});
test('no amount of warmth helps when the peak stays above the limit', () => {
  assert.equal(keepWarm(burst, 1000, 10), null);
});
```

```ts solution
function throttled(needed: number[], warm: number, limit: number): number[] {
  let available = Math.min(warm, limit);
  return needed.map((n) => {
    const missing = Math.max(0, n - available);
    available = Math.min(limit, available + Math.min(100, missing));
    return missing;
  });
}
function keepWarm(needed: number[], limit: number, patience: number): number | null {
  for (let warm = 0; warm <= limit; warm += 1) {
    if (throttled(needed, warm, limit).filter((n) => n > 0).length <= patience) return warm;
  }
  return null;
}
```

```ts wrong | Scales in the same second, so the first second of every burst is counted as served
function throttled(needed: number[], warm: number, limit: number): number[] {
  let available = Math.min(warm, limit);
  return needed.map((n) => {
    available = Math.min(limit, available + Math.min(100, Math.max(0, n - available)));
    return Math.max(0, n - available);
  });
}
function keepWarm(needed: number[], limit: number, patience: number): number | null {
  for (let warm = 0; warm <= limit; warm += 1) if (throttled(needed, warm, limit).filter((n) => n > 0).length <= patience) return warm;
  return null;
}
```

```ts wrong | Forgets the total limit of the account
function throttled(needed: number[], warm: number, limit: number): number[] {
  let available = warm;
  return needed.map((n) => { const missing = Math.max(0, n - available); available += Math.min(100, missing); return missing; });
}
function keepWarm(needed: number[], limit: number, patience: number): number | null {
  for (let warm = 0; warm <= 10_000; warm += 1) if (throttled(needed, warm, limit).filter((n) => n > 0).length <= patience) return warm;
  return null;
}
```

```ts wrong | Tries only full hundreds
function throttled(needed: number[], warm: number, limit: number): number[] {
  let env = Math.min(warm, limit);
  return needed.map((n) => { const miss = Math.max(0, n - env); env = Math.min(limit, env + Math.min(100, miss)); return miss; });
}
function keepWarm(needed: number[], limit: number, patience: number): number | null {
  for (let w = 0; w <= limit; w += 100) if (throttled(needed, w, limit).filter((x) => x > 0).length <= patience) return w;
  return null;
}
```

hint: Keep one variable, `available`. In each second, first compute what is missing, then add environments for the next second.
hint: For `keepWarm`, try 0, 1, 2 and so on up to the limit, and count the seconds in which `throttled` finds something missing. Return the first number that keeps this count within `patience`.
why: Two different limits hide behind "it scales by itself". You can wait out the scaling rate, or pay for warm environments. The total is a wall until somebody raises it, which has to happen before the launch.

## text | pipeline | Set up the thumbnail pipeline
see: connections

A public holiday brings 6,000 uploads in a few minutes. With the settings below, the function starts 1,000 copies, uses up the database's connections, and logins fail. Correct the settings.

- The database accepts 200 connections, and the web service needs 80 of them. Each running copy holds one.
- One photo takes 6 seconds, and the slowest photo so far took 20. A copy that hangs holds its connection, so cut it off within 2 minutes.
- The 6,000 photos must be done within 10 minutes.
- The account has 1,000 executions in total. Leave at least 500 for all other functions, and reserve enough for the queue's maximum.
- A message being worked on must stay hidden for at least six times the function's timeout.
- A photo that fails five times goes to `thumbnails-dead`.
- The function must never trigger itself.

```json starter
{
  "function": { "timeoutSeconds": 15, "reservedConcurrency": 1000 },
  "queue": { "maximumConcurrency": 1000, "visibilityTimeoutSeconds": 30, "maxReceiveCount": 1000, "deadLetterQueue": null },
  "trigger": { "prefix": "" },
  "output": { "prefix": "originals/thumbs/" }
}
```

```ts tests
const s = JSON.parse(answer);
const copies = Math.min(s.queue.maximumConcurrency, s.function.reservedConcurrency);
test('the copies and the web service fit into 200 connections', () => {
  assert.ok(copies + 80 <= 200, `${copies} copies and 80 connections of the web service make ${copies + 80}`);
});
test('6,000 photos of 6 seconds each are done in 10 minutes', () => {
  const minutes = (6000 * 6) / copies / 60;
  assert.ok(minutes <= 10, `with ${copies} copies it takes ${Math.round(minutes * 10) / 10} minutes`);
});
test('the timeout is above the slowest photo and stops a copy that hangs', () => {
  assert.ok(s.function.timeoutSeconds > 20, 'the slowest photo would be cut off, retried and cut off again');
  assert.ok(s.function.timeoutSeconds <= 120, 'a hanging copy would keep its connection for too long');
});
test('500 executions are left for other functions, and the queue gets its maximum', () => {
  assert.ok(s.function.reservedConcurrency <= 500, 'logins share what is left of 1,000');
  assert.ok(s.function.reservedConcurrency >= s.queue.maximumConcurrency, 'the queue would start more copies than are reserved, and they would be throttled');
});
test('a message stays hidden for six times the timeout', () => {
  assert.ok(s.queue.visibilityTimeoutSeconds >= 6 * s.function.timeoutSeconds, `${s.queue.visibilityTimeoutSeconds} s is less than 6 x ${s.function.timeoutSeconds} s`);
});
test('a corrupt photo is set aside after five attempts', () => {
  assert.equal(s.queue.maxReceiveCount, 5);
  assert.equal(s.queue.deadLetterQueue, 'thumbnails-dead');
});
test('new uploads in originals/ start the function, and its own output does not', () => {
  assert.ok('originals/871.jpg'.startsWith(s.trigger.prefix), 'an upload to originals/ must start it');
  assert.ok(s.output.prefix.length > 0 && !s.output.prefix.startsWith(s.trigger.prefix), 'a thumbnail starts the function again, without end');
});
```

```json solution
{
  "function": { "timeoutSeconds": 30, "reservedConcurrency": 100 },
  "queue": { "maximumConcurrency": 100, "visibilityTimeoutSeconds": 180, "maxReceiveCount": 5, "deadLetterQueue": "thumbnails-dead" },
  "trigger": { "prefix": "originals/" },
  "output": { "prefix": "thumbs/" }
}
```

```json wrong | Protects the database so well that the photos are not ready in time
{
  "function": { "timeoutSeconds": 30, "reservedConcurrency": 50 },
  "queue": { "maximumConcurrency": 50, "visibilityTimeoutSeconds": 180, "maxReceiveCount": 5, "deadLetterQueue": "thumbnails-dead" },
  "trigger": { "prefix": "originals/" }, "output": { "prefix": "thumbs/" }
}
```

```json wrong | Writes the thumbnails below the prefix that triggers the function
{
  "function": { "timeoutSeconds": 30, "reservedConcurrency": 100 },
  "queue": { "maximumConcurrency": 100, "visibilityTimeoutSeconds": 180, "maxReceiveCount": 5, "deadLetterQueue": "thumbnails-dead" },
  "trigger": { "prefix": "originals/" }, "output": { "prefix": "originals/thumbs/" }
}
```

hint: Two facts bound the number of copies. The connections allow at most 200 - 80. The deadline needs at least 6,000 × 6 seconds of work divided by 600 seconds.
hint: Choose the timeout first. The visibility timeout follows from it.
why: The queue is what makes the cap harmless. Without it, uploads beyond the limit would be rejected. With it they wait a few minutes, and nobody notices. Something that scales without limit should not call something that does not, unless there is a limit in between.

## number | bill | Work out the bill and the break-even point
see: cost

The listing function runs 20 million times a month, for 300 ms each, with 1,024 MB (1 GB) of memory. A GB-second costs $0.0000166667 and a million requests cost $0.20. Ignore the free allowance. A server that could do the same work costs $90 a month.

At the evening peak, 900 requests arrive each second. One evening the database is slow, and each request takes 1.5 seconds.

field: The function's cost in a month || 104 || 1% || dollars
field: Requests a month at which the server becomes cheaper || 17.31 || 1% || million
field: Environments in use on a normal evening || 270 || 1% || environments
field: Environments in use on the slow evening || 1350 || 1% || environments

hint: Compute is requests × seconds × GB × price. The fee for requests comes on top.
hint: Work out what one million requests cost, both parts together. The server's price divided by that is the break-even point, in millions.
hint: Environments in use are requests per second × seconds per request.
why: At this volume the server is already the cheaper one on paper, before anyone has been paid to look after it. The last number is the one that causes incidents: the traffic did not change, a dependency became slow, and the function went past the default limit of 1,000.
