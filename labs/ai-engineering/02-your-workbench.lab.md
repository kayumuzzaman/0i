---
title: Make a workbench that cannot leak, crash or overspend
minutes: 40
goal: Repair a doctor script, keep a database off the network, and write the two guards that stop a loop or a test from spending money.
---
Your doctor script, your database and your first API loop all work on your machine. That is where most setup trouble starts, because each of them has a fault that only shows on a bad day.

Everything here runs against a pretend machine and a pretend provider, the same trick the book's own tests use. Nothing real is called and nothing costs money.

## code | doctor | Fix a doctor with four faults
see: lab

This doctor gives a clean report on the laptop of the person who wrote it. Find and fix its four faults. The rules are the ones in Lab 02:

- Node 26 or later is **required**. Absent is `'missing'`. Too old is `'error'`.
- Docker is **optional**. Not installed, daemon stopped (a non-zero `code`) or a probe that throws are all `'optional-missing'` with a non-empty `nextStep`.
- A key is reported as present or absent. Its value never appears.
- `exitCode` is 1 only when a check is `'missing'` or `'error'`.

```ts setup
type Status = 'ok' | 'missing' | 'optional-missing' | 'error';
interface Check { name: string; status: Status; detail: string; nextStep: string }
interface Env {
  /** null means the command is not installed. A probe may also throw. */
  run(cmd: string, args: string[]): { code: number; stdout: string } | null;
  environ: Record<string, string | undefined>;
}
```

```ts starter
function doctor(env: Env): { checks: Check[]; exitCode: number } {
  const checks: Check[] = [];

  const node = env.run('node', ['--version']);
  if (node === null) checks.push({ name: 'node', status: 'missing', detail: 'node was not found', nextStep: 'Install Node 26.' });
  else if (node.stdout.slice(1) < '26') checks.push({ name: 'node', status: 'error', detail: `${node.stdout.trim()} is too old`, nextStep: 'Install Node 26.' });
  else checks.push({ name: 'node', status: 'ok', detail: node.stdout.trim(), nextStep: '' });

  const docker = env.run('docker', ['info']);
  if (docker !== null && docker.code === 0) checks.push({ name: 'docker', status: 'ok', detail: 'running', nextStep: '' });
  else checks.push({ name: 'docker', status: 'optional-missing', detail: 'docker is not running', nextStep: 'Start Docker Desktop.' });

  const key = env.environ.ANTHROPIC_API_KEY;
  if (key) checks.push({ name: 'anthropic-key', status: 'ok', detail: `ANTHROPIC_API_KEY is ${key}`, nextStep: '' });
  else checks.push({ name: 'anthropic-key', status: 'optional-missing', detail: 'ANTHROPIC_API_KEY is not set', nextStep: 'Optional. One key is enough.' });

  return { checks, exitCode: checks.every((c) => c.status === 'ok') ? 0 : 1 };
}
```

```ts tests
const machine = (node: string | null, docker: 'up' | 'down' | 'absent' | 'throws', key?: string): Env => ({
  run(cmd) {
    if (cmd === 'node') return node === null ? null : { code: 0, stdout: `${node}\n` };
    if (docker === 'throws') throw new Error('EACCES: /var/run/docker.sock');
    return docker === 'absent' ? null : { code: docker === 'up' ? 0 : 1, stdout: '' };
  },
  environ: key === undefined ? {} : { ANTHROPIC_API_KEY: key },
});
const status = (env: Env, name: string) => doctor(env).checks.find((c) => c.name === name)?.status;
test('Node 26 and later are accepted', () => {
  assert.equal(status(machine('v26.13.0', 'up'), 'node'), 'ok');
  assert.equal(status(machine('v100.0.0', 'up'), 'node'), 'ok', 'version 100 is later than 26');
});
test('old Node versions are an error, also those with one digit', () => {
  assert.equal(status(machine('v24.4.0', 'up'), 'node'), 'error');
  assert.equal(status(machine('v9.11.2', 'up'), 'node'), 'error', 'v9.11.2: as text, "9" comes after "26"');
});
test('a Docker probe that throws does not take the doctor down with it', () => {
  const check = doctor(machine('v26.13.0', 'throws')).checks.find((c) => c.name === 'docker');
  assert.equal(check?.status, 'optional-missing');
  assert.ok(check?.nextStep, 'say what to do next');
});
test('the value of a key appears nowhere in the report', () => {
  const report = doctor(machine('v26.13.0', 'up', 'sk-fake-not-a-real-key-0000'));
  assert.equal(report.checks.find((c) => c.name === 'anthropic-key')?.status, 'ok', 'the key is set');
  assert.ok(!JSON.stringify(report).includes('sk-fake'), 'the report contains the key, or the start of it');
});
test('optional tools do not fail the run, required ones do', () => {
  assert.equal(doctor(machine('v26.13.0', 'absent')).exitCode, 0, 'only optional tools are missing');
  assert.equal(doctor(machine('v24.4.0', 'up', 'k')).exitCode, 1, 'Node is too old');
  assert.equal(doctor(machine(null, 'up', 'k')).exitCode, 1, 'Node is missing');
});
```

```ts solution
function doctor(env: Env): { checks: Check[]; exitCode: number } {
  const checks: Check[] = [];
  const add = (name: string, status: Status, detail: string, nextStep = '') => checks.push({ name, status, detail, nextStep });
  const probe = (cmd: string, args: string[]) => { try { return env.run(cmd, args); } catch { return null; } };

  const node = probe('node', ['--version']);
  const version = node?.stdout.trim() ?? '';
  if (node === null) add('node', 'missing', 'node was not found', 'Install Node 26.');
  else if (!(Number(/^v(\d+)\./.exec(version)?.[1]) >= 26)) add('node', 'error', `${version} is too old`, 'Install Node 26.');
  else add('node', 'ok', version);

  const docker = probe('docker', ['info']);
  if (docker !== null && docker.code === 0) add('docker', 'ok', 'running');
  else add('docker', 'optional-missing', 'docker is not running', 'Install or start Docker Desktop.');

  if (env.environ.ANTHROPIC_API_KEY) add('anthropic-key', 'ok', 'ANTHROPIC_API_KEY is set (value hidden)');
  else add('anthropic-key', 'optional-missing', 'ANTHROPIC_API_KEY is not set', 'Optional. One key is enough.');

  return { checks, exitCode: checks.some((c) => c.status === 'missing' || c.status === 'error') ? 1 : 0 };
}
```

```ts wrong | Compares versions as text and prints the first characters of the key
function doctor(env: Env): { checks: Check[]; exitCode: number } {
  const checks: Check[] = [];
  const probe = (cmd: string, args: string[]) => { try { return env.run(cmd, args); } catch { return null; } };
  const node = probe('node', ['--version']);
  if (node === null) checks.push({ name: 'node', status: 'missing', detail: 'not found', nextStep: 'Install Node 26.' });
  else if (node.stdout.slice(1) < '26') checks.push({ name: 'node', status: 'error', detail: 'too old', nextStep: 'Install Node 26.' });
  else checks.push({ name: 'node', status: 'ok', detail: node.stdout.trim(), nextStep: '' });
  const docker = probe('docker', ['info']);
  checks.push(docker?.code === 0 ? { name: 'docker', status: 'ok', detail: 'running', nextStep: '' } : { name: 'docker', status: 'optional-missing', detail: 'not running', nextStep: 'Start it.' });
  const key = env.environ.ANTHROPIC_API_KEY;
  checks.push(key ? { name: 'anthropic-key', status: 'ok', detail: `set (${key.slice(0, 7)}...)`, nextStep: '' } : { name: 'anthropic-key', status: 'optional-missing', detail: 'not set', nextStep: 'Optional.' });
  return { checks, exitCode: checks.some((c) => c.status === 'missing' || c.status === 'error') ? 1 : 0 };
}
```

```ts wrong | Treats a stopped Docker as a failed run
function doctor(env: Env): { checks: Check[]; exitCode: number } {
  const checks: Check[] = [];
  const probe = (cmd: string, args: string[]) => { try { return env.run(cmd, args); } catch { return null; } };
  const node = probe('node', ['--version']);
  const major = Number(/^v(\d+)\./.exec(node?.stdout ?? '')?.[1]);
  checks.push({ name: 'node', status: node === null ? 'missing' : major >= 26 ? 'ok' : 'error', detail: `major ${major}`, nextStep: major >= 26 ? '' : 'Install Node 26.' });
  const up = probe('docker', ['info'])?.code === 0;
  checks.push({ name: 'docker', status: up ? 'ok' : 'optional-missing', detail: 'docker', nextStep: up ? '' : 'Start Docker Desktop.' });
  const key = Boolean(env.environ.ANTHROPIC_API_KEY);
  checks.push({ name: 'anthropic-key', status: key ? 'ok' : 'optional-missing', detail: key ? 'set (value hidden)' : 'not set', nextStep: key ? '' : 'Optional.' });
  return { checks, exitCode: checks.every((c) => c.status === 'ok') ? 0 : 1 };
}
```

hint: Take the digits after the `v`, turn them into a number, then compare with 26.
hint: Wrap `env.run` in a small `probe` helper that catches an error and returns `null`. Use it for every command.
hint: The exit code has to look for bad statuses. Asking whether everything is `'ok'` counts optional tools too.
why: A doctor is run by people whose machine is broken, and its output is pasted into chats and bug reports. So it has to survive exactly the faults it looks for, and it must never print a value that you would not post in public.

## text | compose | Keep the database off the network
see: services

Somebody "simplified" the book's `compose.yaml`. The password in it is public, so the file is safe only if three things hold. Repair it:

1. Port 5432 is published on this machine's loopback address, `127.0.0.1`, and on nothing else.
2. The image is pinned to `0.8.1-pg17-bookworm`, so everybody runs the same build.
3. Compose never downloads an image by surprise: the pull policy is `never`.

```yaml starter
services:
  postgres:
    image: pgvector/pgvector:latest
    environment:
      POSTGRES_DB: ai_engineer
      POSTGRES_USER: ai_engineer
      POSTGRES_PASSWORD: local-kestrel-only
    ports:
      - "5432:5432"
```

```ts tests
const lines = answer.split('\n').map((l) => l.replace(/\s+#.*$/, '').trimEnd()).filter((l) => l.trim() && !l.trim().startsWith('#'));
const value = (key: string) => lines.map((l) => new RegExp(`^\\s*(?:- )?${key}:\\s*(.+)$`).exec(l)?.[1]).find((v) => v !== undefined)?.replace(/^["']|["']$/g, '');
// The entries under ports:, in the short form ("ip:host:container") or the long one (target, published, host_ip).
const start = lines.findIndex((l) => /^\s*ports:/.test(l));
const indent = (l: string) => l.length - l.trimStart().length;
const block: string[] = [];
for (let i = start + 1; start >= 0 && i < lines.length; i += 1) {
  if (indent(lines[i]) < indent(lines[start]) || (indent(lines[i]) === indent(lines[start]) && !lines[i].trim().startsWith('-'))) break;
  block.push(lines[i].trim());
}
const short = block.filter((l) => /^-\s*["']?[\d.:[\]]+["']?$/.test(l)).map((l) => l.replace(/^-\s*/, '').replace(/["']/g, ''));
const entries = block.filter((l) => l.startsWith('-')).length;
test('the database is still published on port 5432', () => {
  assert.ok(entries > 0, 'there is no entry under ports:, so your own code cannot connect either');
  assert.ok(block.some((l) => l.includes('5432')), 'port 5432 is not published');
});
test('only this machine can reach it', () => {
  const open = short.filter((p) => !p.startsWith('127.0.0.1:'));
  assert.deepEqual(open, [], 'entries that listen on every network interface');
  const loopback = short.length + block.filter((l) => /host_ip:\s*["']?127\.0\.0\.1["']?$/.test(l)).length;
  assert.equal(loopback, entries, 'entries bound to 127.0.0.1');
});
test('the image is the pinned build', () => { assert.match(value('image') ?? '(no image)', /^pgvector\/pgvector:0\.8\.1-pg17-bookworm(@sha256:[0-9a-f]{64})?$/); });
test('nothing is downloaded by surprise', () => { assert.equal(value('pull_policy'), 'never', 'pull_policy'); });
test('the service still has its name and its settings', () => {
  assert.ok(lines.some((l) => /^\s+postgres:$/.test(l)), 'the service is called postgres');
  assert.equal(value('POSTGRES_PASSWORD'), 'local-kestrel-only');
});
```

```yaml solution
services:
  postgres:
    image: pgvector/pgvector:0.8.1-pg17-bookworm
    pull_policy: never
    environment:
      POSTGRES_DB: ai_engineer
      POSTGRES_USER: ai_engineer
      POSTGRES_PASSWORD: local-kestrel-only
    ports:
      - "127.0.0.1:5432:5432"
```

```yaml wrong | Changes the port number and leaves it open to the whole network
services:
  postgres:
    image: pgvector/pgvector:0.8.1-pg17-bookworm
    pull_policy: never
    environment:
      POSTGRES_DB: ai_engineer
      POSTGRES_USER: ai_engineer
      POSTGRES_PASSWORD: local-kestrel-only
    ports:
      - "15432:5432"
```

```yaml wrong | Adds the loopback address and keeps the open entry next to it
services:
  postgres:
    image: pgvector/pgvector:0.8.1-pg17-bookworm
    pull_policy: never
    environment:
      POSTGRES_DB: ai_engineer
      POSTGRES_USER: ai_engineer
      POSTGRES_PASSWORD: local-kestrel-only
    ports:
      - "127.0.0.1:5432:5432"
      - "5432:5432"
```

hint: A port entry can have three parts: `address:host port:container port`. Without the address, Docker listens on every interface.
hint: `pull_policy` sits next to `image`, inside the service.
why: `"5432:5432"` looks like "my port to its port", and it opens the database to everyone on the same Wi-Fi. A public password is harmless behind 127.0.0.1 and an open door without it.

## sort | secrets | Which run can see the key
see: codespaces

You store a key once. Decide for each run whether it can read it.

item: Codespaces secret, shared with this repository. You open a new codespace and start a lab in its terminal || Sees the key || It becomes an environment variable when the codespace starts.
item: Codespaces secret. A GitHub Actions workflow runs in the same repository || Does not see it || Actions reads its own, separate store.
item: Codespaces secret, added while the codespace was already running. You start a lab without restarting || Does not see it || The terminal got its variables at the start. Stop and restart the codespace.
item: Actions secret on your fork. You push a branch to your fork and its workflow runs || Sees the key || The secret and the workflow belong to the same repository.
item: Actions secret on the original repository. The workflow runs for a pull request from your fork || Does not see it || Otherwise anyone could open a pull request that prints the key.
item: Actions secret on your fork. You start a lab in your laptop's terminal || Does not see it || Only workflows can read Actions secrets. Your shell needs its own variable.

why: "It works in one place and not in the other" is nearly always one of these six rows. Name the place the code runs in and the store the key sits in, and the answer follows.

## code | retry | Stop a loop that cannot succeed
see: accounts

You set a limit of $5 a month. At one provider, reaching it returns HTTP 400. At another it returns HTTP 429, the same number a short rate limit uses. In this lab, as in Anthropic's documentation, a 429 that will clear by itself carries a `retryAfter` in seconds, and a spend-cap 429 has none.

Write `callWithCare(call, wait)`. It calls `call()` until it gets a result, with these rules:

- At most 3 calls in total.
- After a 429 with a `retryAfter`, `await wait(retryAfter)`, then call again.
- After a status of 500 or more, wait 1 second, then 2 seconds, then give up.
- Any other error: throw it at once. Waiting does not help.
- When you give up, throw the last error, and do not wait first.

```ts setup
class ApiError extends Error {
  constructor(public status: number, message: string, public retryAfter?: number) { super(message); }
}
type Wait = (seconds: number) => Promise<void>;
```

```ts starter
async function callWithCare<T>(call: () => Promise<T>, wait: Wait): Promise<T> {
  // Every error looks alike to this loop.
  for (let i = 0; i < 1000; i += 1) {
    try { return await call(); } catch { await wait(1); }
  }
  throw new Error('gave up');
}
```

```ts tests
function provider(...script: (ApiError | string)[]) {
  const log = { calls: 0, waits: [] as number[] };
  const call = async () => {
    const next = script[Math.min(log.calls, script.length - 1)];
    log.calls += 1;
    if (typeof next !== 'string') throw next;
    return next;
  };
  return { log, call, wait: async (s: number) => { log.waits.push(s); } };
}
test('a short rate limit: wait as long as you are told, then go on', async () => {
  const p = provider(new ApiError(429, 'rate limited', 7), 'done');
  assert.equal(await callWithCare(p.call, p.wait), 'done');
  assert.deepEqual(p.log, { calls: 2, waits: [7] });
});
test('the limit you set, HTTP 400: one call, no waiting', async () => {
  const p = provider(new ApiError(400, 'spend limit reached'));
  await assert.rejects(callWithCare(p.call, p.wait), /spend limit/, 'pass the provider\'s own error on');
  assert.deepEqual(p.log, { calls: 1, waits: [] });
});
test('the cap that says 429 without a retryAfter: one call as well', async () => {
  const p = provider(new ApiError(429, 'monthly cap reached'));
  await assert.rejects(callWithCare(p.call, p.wait), /monthly cap/);
  assert.deepEqual(p.log, { calls: 1, waits: [] }, 'this 429 lasts until next month');
});
test('a server error gets three calls with growing waits', async () => {
  const p = provider(new ApiError(529, 'overloaded'));
  await assert.rejects(callWithCare(p.call, p.wait), /overloaded/);
  assert.deepEqual(p.log, { calls: 3, waits: [1, 2] }, 'after the last call there is nothing to wait for');
});
test('a rate limit that never ends stops after three calls too', async () => {
  const p = provider(new ApiError(429, 'rate limited', 5));
  await assert.rejects(callWithCare(p.call, p.wait), /rate limited/);
  assert.deepEqual(p.log, { calls: 3, waits: [5, 5] });
});
test('a plain 500 is a server error too', async () => {
  const p = provider(new ApiError(500, 'internal error'), 'done');
  assert.equal(await callWithCare(p.call, p.wait), 'done');
  assert.deepEqual(p.log, { calls: 2, waits: [1] });
});
```

```ts solution
async function callWithCare<T>(call: () => Promise<T>, wait: Wait): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof ApiError) || attempt === 3) throw error;
      if (error.status === 429 && error.retryAfter !== undefined) await wait(error.retryAfter);
      else if (error.status >= 500) await wait(attempt);
      else throw error;
    }
  }
}
```

```ts wrong | Retries every 429, also the one that means the month's money is gone
async function callWithCare<T>(call: () => Promise<T>, wait: Wait): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof ApiError) || attempt === 3) throw error;
      if (error.status === 429) await wait(error.retryAfter ?? attempt);
      else if (error.status >= 500) await wait(attempt);
      else throw error;
    }
  }
}
```

```ts wrong | Has no upper bound for a rate limit
async function callWithCare<T>(call: () => Promise<T>, wait: Wait): Promise<T> {
  for (let attempt = 1; attempt < 50; ) {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 429 && error.retryAfter !== undefined) { await wait(error.retryAfter); if (++attempt > 20) throw error; continue; }
      if (error.status < 500 || attempt === 3) throw error;
      await wait(attempt); attempt += 1;
    }
  }
  throw new Error('gave up');
}
```

```ts wrong | Treats 500 itself as hopeless
async function callWithCare<T>(call: () => Promise<T>, wait: Wait): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof ApiError) || attempt === 3) throw error;
      if (error.status === 429 && error.retryAfter !== undefined) await wait(error.retryAfter);
      else if (error.status > 500) await wait(attempt);
      else throw error;
    }
  }
}
```

hint: Decide in this order: is it an `ApiError` at all, was this the third call, will waiting help?
hint: With `attempt` counting from 1, the waits for a server error are 1 and 2, the same as the attempt number.
why: A spend limit turns a runaway loop into a failed request. That works only if the loop accepts the failure. The starter would have called the provider a thousand times to hear the same answer.

## code | replay | Make a test that can never spend money
see: tests

Finish `makeComplete(recordings, environ, live)`. It returns the function `complete(prompt)` that the tests call instead of a model.

- With `LIVE` set to `'1'` **and** a non-empty `ANTHROPIC_API_KEY`, it calls `live(prompt)`.
- Otherwise it returns the recording for exactly that prompt. Nothing else may reach `live`, even when a key happens to be set.
- If there is no recording, it throws an error that names the prompt and tells the reader about a free way out: the word `Ollama` or `LIVE` must be in the message.

```ts setup
type Complete = (prompt: string) => Promise<string>;
```

```ts starter
function makeComplete(recordings: Map<string, string>, environ: Record<string, string | undefined>, live: Complete): Complete {
  return async (prompt) => recordings.get(prompt) ?? live(prompt);
}
```

```ts tests
const recordings = new Map([['Classify: card declined', 'billing'], ['Classify: (blank)', '']]);
function paid() { const seen: string[] = []; return { seen, live: async (p: string) => { seen.push(p); return `live answer to ${p}`; } }; }
const KEY = 'sk-fake-not-a-real-key-0000';
test('offline, a recorded prompt gives the recorded answer', async () => {
  const p = paid();
  assert.equal(await makeComplete(recordings, {}, p.live)('Classify: card declined'), 'billing');
  assert.equal(await makeComplete(recordings, {}, p.live)('Classify: (blank)'), '', 'an empty recording is still a recording');
  assert.deepEqual(p.seen, [], 'prompts sent to the paid model');
});
test('a missing recording is an error, not a bill', async () => {
  const p = paid();
  await assert.rejects(makeComplete(recordings, { ANTHROPIC_API_KEY: KEY }, p.live)('Classify: app crashes'), /app crashes[\s\S]*(LIVE|Ollama)|(LIVE|Ollama)[\s\S]*app crashes/i);
  assert.deepEqual(p.seen, [], 'prompts sent to the paid model although LIVE is not set');
});
test('LIVE=1 without a key stays offline', async () => {
  const p = paid();
  assert.equal(await makeComplete(recordings, { LIVE: '1', ANTHROPIC_API_KEY: '' }, p.live)('Classify: card declined'), 'billing');
  assert.deepEqual(p.seen, []);
});
test('LIVE=0 means off', async () => {
  const p = paid();
  assert.equal(await makeComplete(recordings, { LIVE: '0', ANTHROPIC_API_KEY: KEY }, p.live)('Classify: card declined'), 'billing', 'the text "0" is truthy in JavaScript');
  assert.deepEqual(p.seen, []);
});
test('with LIVE=1 and a key, the real model answers, also for recorded prompts', async () => {
  const p = paid();
  assert.equal(await makeComplete(recordings, { LIVE: '1', ANTHROPIC_API_KEY: KEY }, p.live)('Classify: card declined'), 'live answer to Classify: card declined');
});
```

```ts solution
function makeComplete(recordings: Map<string, string>, environ: Record<string, string | undefined>, live: Complete): Complete {
  const goLive = environ.LIVE === '1' && Boolean(environ.ANTHROPIC_API_KEY);
  return async (prompt) => {
    if (goLive) return live(prompt);
    const recorded = recordings.get(prompt);
    if (recorded === undefined) throw new Error(`No recording for "${prompt}". Use the local Ollama route, or a recorded prompt with LIVE unset.`);
    return recorded;
  };
}
```

```ts wrong | Goes live as soon as a key is in the environment
function makeComplete(recordings: Map<string, string>, environ: Record<string, string | undefined>, live: Complete): Complete {
  return async (prompt) => {
    const recorded = recordings.get(prompt);
    if (recorded !== undefined && environ.LIVE !== '1') return recorded;
    if (environ.ANTHROPIC_API_KEY) return live(prompt);
    throw new Error(`No recording for "${prompt}". Try Ollama.`);
  };
}
```

```ts wrong | Returns an empty reply when the recording is missing, so the test checks nothing
function makeComplete(recordings: Map<string, string>, environ: Record<string, string | undefined>, live: Complete): Complete {
  const goLive = environ.LIVE === '1' && Boolean(environ.ANTHROPIC_API_KEY);
  return async (prompt) => (goLive ? live(prompt) : recordings.get(prompt) ?? '');
}
```

hint: Decide once whether you may go live. Both conditions have to hold.
hint: Compare with `=== '1'`. Environment variables are text, so `LIVE=0` is truthy.
hint: `Map.get` returns `undefined` for a missing key. Check for that, not for an empty string.
why: CI runs these tests on every push, with nobody watching. A test that quietly falls back to a paid model is slow, gives a different result each time, and sends you the bill.
