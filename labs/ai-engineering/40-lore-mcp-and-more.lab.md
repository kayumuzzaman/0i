---
title: Repair a request and guard an MCP server
minutes: 40
goal: Write a valid 2026-07-28 request, answer the right status for each kind of failure and make a weekly job safe to retry.
---
An IDE is trying to read a Kafka runbook from Lore over MCP. Its request is rejected, and nobody has decided what Lore should answer when the caller lacks a scope.

You work on the messages themselves. No server is involved.

## text | request | Fix the rejected request
see: mental-model

This `tools/call` request comes from an old client. Under MCP 2026-07-28 there is no `initialize` exchange, so every request has to describe itself. Edit the JSON so that the server accepts it: it must carry the protocol version and the client's capabilities (this client has none to declare) under `params._meta`.

```json starter
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "read_runbook",
    "arguments": { "service": "kafka" }
  }
}
```

```ts tests
const msg = () => {
  try {
    return JSON.parse(answer);
  } catch {
    throw new Error('the message is not valid JSON');
  }
};
test('it is still the same tool call', () => {
  assert.equal(msg().method, 'tools/call');
  assert.equal(msg().params.name, 'read_runbook');
  assert.deepEqual(msg().params.arguments, { service: 'kafka' });
});
test('the protocol version travels with the request', () => {
  assert.equal(msg().params._meta?.['io.modelcontextprotocol/protocolVersion'], '2026-07-28');
});
test('the client capabilities travel with it too', () => {
  assert.deepEqual(msg().params._meta?.['io.modelcontextprotocol/clientCapabilities'], {});
});
test('it is still a JSON-RPC 2.0 request', () => {
  assert.equal(msg().jsonrpc, '2.0');
  assert.ok(msg().id !== undefined && msg().id !== null, 'without an id it is a notification');
});
```

```json solution
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "read_runbook",
    "arguments": { "service": "kafka" },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

```json wrong | Puts the version in _meta and forgets the capabilities
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "read_runbook",
    "arguments": { "service": "kafka" },
    "_meta": { "io.modelcontextprotocol/protocolVersion": "2026-07-28" }
  }
}
```

hint: `_meta` sits inside `params`, and its keys start with `io.modelcontextprotocol/`.
why: Without a handshake the server has no memory of you. Over HTTP the version is also repeated in the MCP-Protocol-Version header, and the two must match.

## code | answer | The right answer for each failure
see: check-yourself

Write `answer(token, tool, now)` for the HTTP server. Return:

- `{ http: 401 }` when there is no token or it has expired
- `{ http: 403, challenge }` when the tool needs a scope the token lacks. The challenge is `Bearer error="insufficient_scope", scope="…"` with the needed scope
- `{ http: 200, code: -32602 }` when no such tool exists (a protocol error)
- `{ http: 200, isError: true }` when the tool runs and fails
- `{ http: 200, isError: false }` otherwise

```ts setup
interface Token { scopes: string[]; expires: number }
interface Reply { http: number; challenge?: string; code?: number; isError?: boolean }
const tools: Record<string, { scope: string; fails?: boolean }> = {
  read_runbook: { scope: 'tools:read' },
  cordon_node: { scope: 'tools:admin' },
  flaky_query: { scope: 'tools:read', fails: true },
};
const reader: Token = { scopes: ['tools:read'], expires: 100 };
```

```ts starter
function answer(token: Token | null, tool: string, now: number): Reply {
  if (!token || !token.scopes.includes(tools[tool]!.scope)) return { http: 200, code: -32003 };
  return { http: 200, isError: false };
}
```

```ts tests
test('a good call succeeds', () => {
  assert.deepEqual(answer(reader, 'read_runbook', 1), { http: 200, isError: false });
});
test('no token or an old token is 401', () => {
  assert.equal(answer(null, 'read_runbook', 1).http, 401);
  assert.equal(answer(reader, 'read_runbook', 101).http, 401);
});
test('a missing scope is 403 with a challenge that names it', () => {
  const r = answer(reader, 'cordon_node', 1);
  assert.equal(r.http, 403);
  assert.equal(r.challenge, 'Bearer error="insufficient_scope", scope="tools:admin"');
});
test('an unknown tool is a protocol error', () => {
  assert.deepEqual(answer(reader, 'drop_tables', 1), { http: 200, code: -32602 });
});
test('a tool that fails is still a result', () => {
  assert.deepEqual(answer(reader, 'flaky_query', 1), { http: 200, isError: true });
});
test('the scope comes from the tool, whatever it is', () => {
  const r = answer({ scopes: ['tools:admin'], expires: 100 }, 'read_runbook', 1);
  assert.equal(r.http, 403, 'admin does not include read here');
  assert.equal(r.challenge, 'Bearer error="insufficient_scope", scope="tools:read"');
});
```

```ts solution
function answer(token: Token | null, tool: string, now: number): Reply {
  if (!token || now > token.expires) return { http: 401 };
  const entry = Object.hasOwn(tools, tool) ? tools[tool] : undefined;
  if (!entry) return { http: 200, code: -32602 };
  if (!token.scopes.includes(entry.scope)) {
    return { http: 403, challenge: `Bearer error="insufficient_scope", scope="${entry.scope}"` };
  }
  return { http: 200, isError: entry.fails === true };
}
```

```ts wrong | Reports a failing tool as a protocol error, so the model never sees what went wrong
function answer(token: Token | null, tool: string, now: number): Reply {
  if (!token || now > token.expires) return { http: 401 };
  const entry = Object.hasOwn(tools, tool) ? tools[tool] : undefined;
  if (!entry) return { http: 200, code: -32602 };
  if (!token.scopes.includes(entry.scope)) {
    return { http: 403, challenge: `Bearer error="insufficient_scope", scope="${entry.scope}"` };
  }
  return entry.fails ? { http: 200, code: -32602 } : { http: 200, isError: false };
}
```

hint: Check the token, then the tool's existence, then the scope, then run it.
why: A client reacts to 401 by getting a new token and to 403 by asking for more scope. A code buried in a 200 body gives it neither cue.

## code | weekly | A key that repeats on retry, not next week
see: mental-model

The scheduler calls `/ambient/digest` each Monday and retries if the response is lost. Write `digestKey(job, scheduledAt, now)`, where the two times are ISO strings such as `2026-12-21T08:00:00Z`. Retries of one run must give the same key, and different weeks or jobs different keys.

```ts starter
function digestKey(job: string, scheduledAt: string, now: string): string {
  return job + ':' + now;
}
```

```ts tests
const mon = '2026-12-21T08:00:00Z';
test('a retry five minutes later has the same key', () => {
  assert.equal(digestKey('digest', mon, mon), digestKey('digest', mon, '2026-12-21T08:05:00Z'));
});
test('next Monday is a new run', () => {
  assert.notEqual(digestKey('digest', mon, mon), digestKey('digest', '2026-12-28T08:00:00Z', '2026-12-28T08:00:00Z'));
});
test('two jobs in the same minute do not collide', () => {
  assert.notEqual(digestKey('digest', mon, mon), digestKey('cleanup', mon, mon));
});
test('a retry after midnight is still the same run', () => {
  assert.equal(digestKey('digest', mon, mon), digestKey('digest', mon, '2026-12-22T00:10:00Z'));
});
test('the same week a year later is a new run', () => {
  for (const later of ['2027-12-20T08:00:00Z', '2027-12-27T08:00:00Z']) {
    assert.notEqual(digestKey('digest', mon, mon), digestKey('digest', later, later), 'a week number needs its year');
  }
});
```

```ts solution
function digestKey(job: string, scheduledAt: string, now: string): string {
  return job + ':' + scheduledAt;
}
```

```ts wrong | Uses a fixed key, which suppresses every run after the first
function digestKey(job: string, scheduledAt: string, now: string): string {
  return job;
}
```

```ts wrong | Uses the date on which the attempt runs
function digestKey(job: string, scheduledAt: string, now: string): string {
  return job + ':' + now.slice(0, 10);
}
```

hint: Which of the two times stays the same when the request is sent again?
why: The key names the piece of work, not the attempt to do it.
