---
title: Lock down the photo app's sign-in
minutes: 40
goal: Set a session cookie that resists theft, fix a token verifier that trusts the attacker, and build refresh token rotation that catches a thief.
---
Ana signs in once, and then the app has to recognize her for weeks, in a browser and on her phone. Each way of carrying that fact has its own way of going wrong. You will close three of them.

## text | cookie | Issue the session cookie
see: cookies

This sign-in response hands out a session cookie that page scripts can read, that travels over plain HTTP, and that a subdomain can overwrite. Fix the `Set-Cookie` header. The session was also the one the browser had **before** signing in: the new identifier `9f2c4e81b7d05a36c1e84f7a2b9d6035` must be used in its place.

```http starter
HTTP/1.1 303 See Other
Location: /feed
Set-Cookie: sid=before-login-123; Domain=photos.example
```

```ts tests
const line = answer.split('\n').find((l) => /^set-cookie:/i.test(l.trim())) ?? '';
const [pair, ...rest] = line.slice(line.indexOf(':') + 1).split(';').map((s) => s.trim());
const [name, value] = pair.split('=');
const attrs = new Map(rest.map((a) => { const [k, v = ''] = a.split('='); return [k.toLowerCase(), v] as const; }));

test('signing in issues a new identifier', () => {
  assert.equal(value, '9f2c4e81b7d05a36c1e84f7a2b9d6035', 'keeping the old identifier is session fixation');
});
test('page scripts cannot read it and it never crosses plain HTTP', () => {
  assert.ok(attrs.has('httponly'), 'missing the attribute that hides it from scripts');
  assert.ok(attrs.has('secure'), 'missing the attribute that keeps it on HTTPS');
});
test('other sites cannot use it in background requests or forms', () => {
  assert.ok(['lax', 'strict'].includes((attrs.get('samesite') ?? '').toLowerCase()));
});
test('a subdomain cannot plant or overwrite it', () => {
  assert.ok(name.startsWith('__Host-'), 'there is a cookie name prefix that browsers enforce');
  assert.equal(attrs.get('path'), '/', 'the prefix requires Path=/');
  assert.ok(!attrs.has('domain'), 'the prefix forbids Domain');
});
```

```http solution
HTTP/1.1 303 See Other
Location: /feed
Set-Cookie: __Host-sid=9f2c4e81b7d05a36c1e84f7a2b9d6035; Path=/; Secure; HttpOnly; SameSite=Lax
```

```http wrong | Adds the prefix but keeps the Domain, so browsers reject the cookie
HTTP/1.1 303 See Other
Location: /feed
Set-Cookie: __Host-sid=9f2c4e81b7d05a36c1e84f7a2b9d6035; Domain=photos.example; Path=/; Secure; HttpOnly; SameSite=Lax
```

```http wrong | Hardens the cookie but keeps the identifier from before sign-in
HTTP/1.1 303 See Other
Location: /feed
Set-Cookie: __Host-sid=before-login-123; Path=/; Secure; HttpOnly; SameSite=Lax
```

hint: Four attributes and one name prefix. The table in the chapter lists what each defends against.
why: The identifier is a credential: whoever holds it is Ana, without her password or second factor. These attributes are most of what protects it.

## code | verify | Fix a verifier that believes the token
see: tokens

This verifier lets the token pick its own algorithm, and it never checks who the token is for or whether it has expired. Fix `verify`. It returns the claims, or `null` for any token the photo API must refuse. The API accepts only `HS256`, issuer `https://id.photos.example` and audience `photos-api`. `exp` is in seconds, and a token is dead from that second on.

`mac` stands in for HMAC, and `decode` reads one part of a token.

```ts setup
type Claims = { iss: string; aud: string; sub: string; exp: number };
function mac(input: string): string {
  let h = 2166136261;
  for (const ch of 'server-secret|' + input) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}
const encode = (value: object): string => btoa(JSON.stringify(value));
const decode = <T>(part: string): T => JSON.parse(atob(part)) as T;
```

```ts starter
function verify(token: string, now: number): Claims | null {
  const [head, body, signature] = token.split('.');
  const header = decode<{ alg: string }>(head);
  if (header.alg !== 'none' && signature !== mac(`${head}.${body}`)) return null;
  return decode<Claims>(body);
}
```

```ts tests
const good: Claims = { iss: 'https://id.photos.example', aud: 'photos-api', sub: 'user-871', exp: 2000 };
function token(claims: Claims, alg = 'HS256', signature?: string): string {
  const input = `${encode({ alg })}.${encode(claims)}`;
  return `${input}.${signature ?? mac(input)}`;
}
test('a genuine token is accepted', () => {
  assert.deepEqual(verify(token(good), 1000), good);
});
test('an unsigned token with alg none is refused', () => {
  assert.equal(verify(token({ ...good, sub: 'admin' }, 'none', ''), 1000), null);
});
test('an algorithm you did not choose is refused', () => {
  assert.equal(verify(token(good, 'HS512'), 1000), null);
});
test('a changed claim breaks the signature', () => {
  const [head, , signature] = token(good).split('.');
  assert.equal(verify(`${head}.${encode({ ...good, sub: 'ben' })}.${signature}`, 1000), null);
});
test('a token for another service or from another issuer is refused', () => {
  assert.equal(verify(token({ ...good, aud: 'billing-api' }), 1000), null);
  assert.equal(verify(token({ ...good, iss: 'https://evil.example' }), 1000), null);
});
test('an expired token is refused', () => {
  assert.equal(verify(token(good), 2000), null);
});
test('the audience must match exactly, not only contain the name', () => {
  assert.equal(verify(token({ ...good, aud: 'photos-api-admin' }), 1000), null);
});
```

```ts solution
function verify(token: string, now: number): Claims | null {
  const [head, body, signature] = token.split('.');
  if (decode<{ alg: string }>(head).alg !== 'HS256') return null;
  if (signature !== mac(`${head}.${body}`)) return null;
  const claims = decode<Claims>(body);
  if (claims.iss !== 'https://id.photos.example' || claims.aud !== 'photos-api') return null;
  return claims.exp > now ? claims : null;
}
```

```ts wrong | Fixes the algorithm but skips the audience check
function verify(token: string, now: number): Claims | null {
  const [head, body, signature] = token.split('.');
  if (decode<{ alg: string }>(head).alg !== 'HS256' || signature !== mac(`${head}.${body}`)) return null;
  const claims = decode<Claims>(body);
  return claims.iss === 'https://id.photos.example' && claims.exp > now ? claims : null;
}
```

```ts wrong | Rejects only alg none and lets any other name through
function verify(token: string, now: number): Claims | null {
  const [head, body, signature] = token.split('.');
  if (decode<{ alg: string }>(head).alg === 'none' || signature !== mac(`${head}.${body}`)) return null;
  const claims = decode<Claims>(body);
  if (claims.iss !== 'https://id.photos.example' || claims.aud !== 'photos-api') return null;
  return claims.exp > now ? claims : null;
}
```
```ts wrong | accepts any audience that contains its own name
function verify(token: string, now: number): Claims | null {
  try {
    const [head, body, signature] = token.split('.');
    const header = decode<{ alg: string }>(head);
    if (header.alg !== 'HS256' || signature !== mac(`${head}.${body}`)) return null;
    const c = decode<Claims>(body);
    if (c.iss !== 'https://id.photos.example' || !c.aud.includes('photos-api')) return null;
    if (!(now < c.exp)) return null;
    return c;
  } catch { return null; }
}
```
hint: The verifier holds an allow-list of one algorithm. The token's header gets no say.
hint: Signature first, then issuer, audience and expiry.
why: Every byte of a token is the caller's until it has been verified with a key and an algorithm that you chose. Most well-known token vulnerabilities break that sentence.

## code | rotation | Catch a copied refresh token
see: revocation

Write the class `Tokens`. `signIn()` starts a new family and returns its first refresh token. `refresh(token)` returns a **new** token and retires the old one. If a retired token is presented again, somebody copied it: revoke the whole family and return `null`. Unknown and revoked tokens return `null`. Make tokens with `newId()`.

```ts setup
let counter = 0;
const newId = (): string => `rt-${++counter}`;
```

```ts starter
class Tokens {
  signIn(): string {
    return newId();
  }

  refresh(token: string): string | null {
    return newId();
  }
}
```

```ts tests
test('each refresh gives a new token that works once', () => {
  const t = new Tokens();
  const r1 = t.signIn();
  const r2 = t.refresh(r1);
  assert.ok(r2 !== null && r2 !== r1);
  assert.ok(t.refresh(r2 as string) !== null);
});
test('reusing a retired token kills the newest one too', () => {
  const t = new Tokens();
  const r1 = t.signIn();
  const r2 = t.refresh(r1) as string;
  assert.equal(t.refresh(r1), null);
  assert.equal(t.refresh(r2), null, 'whoever holds the newest token may be the thief');
});
test('an old copy is caught however many refreshes later', () => {
  const t = new Tokens();
  const r1 = t.signIn();
  const r2 = t.refresh(r1) as string;
  const r3 = t.refresh(r2) as string;
  assert.equal(t.refresh(r1), null, 'the first token of the family, two refreshes ago');
  assert.equal(t.refresh(r3), null, 'reusing it must end the family too');
});
test('another sign-in is not affected', () => {
  const t = new Tokens();
  const phone = t.signIn();
  const laptop = t.signIn();
  t.refresh(phone);
  t.refresh(phone);
  assert.ok(t.refresh(laptop) !== null);
});
test('a token nobody issued gets nothing', () => {
  assert.equal(new Tokens().refresh('made-up'), null);
});
```

```ts solution
class Tokens {
  private issued = new Map<string, { family: number; used: boolean }>();
  private revoked = new Set<number>();
  private families = 0;

  private issue(family: number): string {
    const id = newId();
    this.issued.set(id, { family, used: false });
    return id;
  }

  signIn(): string {
    return this.issue(++this.families);
  }

  refresh(token: string): string | null {
    const entry = this.issued.get(token);
    if (!entry || this.revoked.has(entry.family)) return null;
    if (entry.used) { this.revoked.add(entry.family); return null; }
    entry.used = true;
    return this.issue(entry.family);
  }
}
```

```ts wrong | Refuses the reused token and leaves the newer one alive
class Tokens {
  private live = new Set<string>();
  signIn(): string { const id = newId(); this.live.add(id); return id; }
  refresh(token: string): string | null {
    if (!this.live.delete(token)) return null;
    return this.signIn();
  }
}
```

```ts wrong | Remembers only the token it retired last
class Tokens {
  private families = new Map<string, { live: string; last: string }>();
  signIn(): string { const id = newId(); this.families.set(id, { live: id, last: '' }); return id; }
  refresh(token: string): string | null {
    for (const [key, f] of this.families) {
      if (f.last === token) { this.families.delete(key); return null; }
      if (f.live === token) { f.last = token; f.live = newId(); return f.live; }
    }
    return null;
  }
}
```

hint: Remember used tokens. Deleting them makes a reuse look like a made-up token.
hint: Give every token a family number that its successors inherit.
why: The server cannot tell which of the two callers is the thief, so both must sign in again, and only the real user can. A silent compromise becomes one that announces itself.

## number | lifetime | How long does the hash hold
see: guessing

A password has 40 bits of randomness. An attacker who stole the table makes 4,000 guesses a second against your slow hash, and 10 billion a second against a fast one.

field: Average years to find it behind the slow hash || 4.36 || 2% || years
field: Average seconds behind the fast hash || 55 || 2% || seconds

hint: On average the attacker tries half of the 2 to the power 40 possibilities. A year is about 31.6 million seconds.
why: The slow hash buys a random password years. It buys a password that is on a common list about a second, which is why the blocklist matters as much as the hash.
