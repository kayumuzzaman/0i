---
title: Attack the password table, then repair it
minutes: 45
goal: Crack an unsalted table in one pass, migrate it without asking anyone for a password, screen new passwords without revealing them, and name an attack from a login log.
---
Maya's first draft stored `sha256(password)`. In this lab the table has leaked. You start on Eve's side, to see why the leak is so cheap to use, and then move to WorkSphere's side for the three jobs that follow from it.

The browser has no Argon2id, so a salted, slow stand-in called `slowHash` takes its place. All data is made up.

## code | crack | Crack every row in one pass
see: ingredients

`rows` is the stolen table, `words` is a wordlist, and `fast` is the unsalted hash. Write `crack`, which returns a `Map` from email to password for every row whose password is in the list.

Eve's budget is one hash per word, however many rows there are. `fast` stops working when the budget is spent.

```ts setup
interface Row { email: string; hash: string }
type Hash = (password: string) => Promise<string>;
async function sha256hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
```

```ts starter
async function crack(rows: Row[], words: string[], fast: Hash): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const row of rows) {
    for (const word of words) {
      if (await fast(word) === row.hash) found.set(row.email, word);
    }
  }
  return found;
}
```

```ts tests
const words = Array.from({ length: 60 }, (_, i) => `EXAMPLE-word-${i}`);
async function leak(size: number): Promise<Row[]> {
  const hashes = await Promise.all(words.map(sha256hex));
  const strong = await sha256hex('EXAMPLE-7fQ2-vm9K-pX4w');
  return Array.from({ length: size }, (_, i) => ({ email: `user${i}@mail.example`, hash: i % 5 === 0 ? strong : hashes[(i * 7) % 60] }));
}
function budget(limit: number): Hash {
  let used = 0;
  return (pw) => {
    used += 1;
    if (used > limit) throw new Error(`the budget of ${limit} hashes is spent: hash each word once, not once per row`);
    return sha256hex(pw);
  };
}
test('5,000 rows cost no more than 60 hashes', async () => {
  const found = await crack(await leak(5000), words, budget(60));
  assert.equal(found.size, 4000, 'four rows in five use a password from the list');
});
test('each email gets its own password', async () => {
  const rows = await leak(200);
  const found = await crack(rows, words, budget(60));
  for (const r of rows.filter((x) => found.has(x.email))) assert.equal(await sha256hex(found.get(r.email)!), r.hash, r.email);
});
test('a long random password is not in the result', async () => {
  const found = await crack(await leak(50), words, budget(60));
  assert.ok(!found.has('user0@mail.example'), 'Priya\'s password is in no list');
});
```

```ts solution
async function crack(rows: Row[], words: string[], fast: Hash): Promise<Map<string, string>> {
  const passwordOf = new Map<string, string>();
  for (const word of words) passwordOf.set(await fast(word), word);
  const found = new Map<string, string>();
  for (const row of rows) {
    const password = passwordOf.get(row.hash);
    if (password !== undefined) found.set(row.email, password);
  }
  return found;
}
```

```ts wrong | Stops at the first user of each password, and misses that many share one
async function crack(rows: Row[], words: string[], fast: Hash): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const word of words) {
    const hash = await fast(word);
    const row = rows.find((r) => r.hash === hash);
    if (row) found.set(row.email, word);
  }
  return found;
}
```

hint: Hash the wordlist first, into a `Map` from hash to word. Then look every row up in it.
why: 5,000 accounts fell for the price of 60 hashes, because equal passwords have equal hashes. A salt takes that away: the same job becomes 5,000 times 60 hashes, and a slow hash then sets the price of each one.

## code | migrate | Upgrade 5,000 rows without a single password
see: migration

Nobody at WorkSphere knows the passwords, so the old hashes are wrapped at once and replaced one by one at login. Write both halves.

`wrap(row)` is the batch job. It turns a `sha256` row into a `slow(sha256)` row whose hash is `slowHash` of the stored hex value. It returns any other row unchanged, because the job may run twice.

`login(row, password)` returns `{ ok, row }`. For a correct password on a `slow(sha256)` row, the returned row is a direct `slow` hash of the password. In every other case the row is returned as it was.

```ts setup
interface Row { scheme: 'sha256' | 'slow(sha256)' | 'slow'; hash: string }
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function sha256hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
async function stretch(input: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(input), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 2000 }, key, 256));
}
// Stand-in for argon2.hash: makes its own salt and stores it in the result.
async function slowHash(input: string): Promise<string> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return `$slow$${salt}$${await stretch(input, salt)}`;
}
// Stand-in for argon2.verify.
async function slowVerify(stored: string, input: string): Promise<boolean> {
  const [, , salt, want] = stored.split('$');
  return (await stretch(input, salt)) === want;
}
```

```ts starter
async function wrap(row: Row): Promise<Row> {
  return row;
}

async function login(row: Row, password: string): Promise<{ ok: boolean; row: Row }> {
  return { ok: row.hash === await sha256hex(password), row };
}
```

```ts tests
const legacy = async (pw: string): Promise<Row> => ({ scheme: 'sha256', hash: await sha256hex(pw) });
test('after the job no fast hash is left, and equal passwords no longer match', async () => {
  const [dana, omar] = [await wrap(await legacy('EXAMPLE-summer2019')), await wrap(await legacy('EXAMPLE-summer2019'))];
  assert.equal(dana.scheme, 'slow(sha256)');
  assert.ok(!dana.hash.includes(await sha256hex('EXAMPLE-summer2019')), 'the old value is still readable in the row');
  assert.notEqual(dana.hash, omar.hash, 'two rows with one password');
});
test('running the job a second time changes nothing', async () => {
  const once = await wrap(await legacy('EXAMPLE-a'));
  assert.deepEqual(await wrap(once), once);
});
test('Dana logs in as before, and her row becomes a direct hash', async () => {
  const first = await login(await wrap(await legacy('EXAMPLE-summer2019')), 'EXAMPLE-summer2019');
  assert.equal(first.ok, true, 'the first login after the job');
  assert.equal(first.row.scheme, 'slow');
  const second = await login(first.row, 'EXAMPLE-summer2019');
  assert.equal(second.ok, true, 'the second login, on the new row');
});
test('a wrong password fails and leaves the row alone', async () => {
  const row = await wrap(await legacy('EXAMPLE-summer2019'));
  assert.deepEqual(await login(row, 'EXAMPLE-guess'), { ok: false, row });
});
test('typing the stolen SHA-256 value into the login form does not work', async () => {
  const stolen = await sha256hex('EXAMPLE-summer2019');
  const row = await wrap(await legacy('EXAMPLE-summer2019'));
  assert.equal((await login(row, stolen)).ok, false, 'the old hash has become a password');
});
test('a row that is already direct is not hashed again, and one the job has not reached still works', async () => {
  const direct: Row = { scheme: 'slow', hash: await slowHash('EXAMPLE-b') };
  assert.deepEqual(await login(direct, 'EXAMPLE-b'), { ok: true, row: direct });
  const old = await legacy('EXAMPLE-c');
  assert.deepEqual(await login(old, 'EXAMPLE-c'), { ok: true, row: old });
});
```

```ts solution
async function wrap(row: Row): Promise<Row> {
  if (row.scheme !== 'sha256') return row;
  return { scheme: 'slow(sha256)', hash: await slowHash(row.hash) };
}

async function login(row: Row, password: string): Promise<{ ok: boolean; row: Row }> {
  if (row.scheme === 'sha256') return { ok: row.hash === await sha256hex(password), row };
  const wrapped = row.scheme === 'slow(sha256)';
  const ok = await slowVerify(row.hash, wrapped ? await sha256hex(password) : password);
  if (ok && wrapped) return { ok, row: { scheme: 'slow', hash: await slowHash(password) } };
  return { ok, row };
}
```

```ts wrong | Tries the input both ways, so the stolen hash works as a password
async function wrap(row: Row): Promise<Row> {
  return row.scheme === 'sha256' ? { scheme: 'slow(sha256)', hash: await slowHash(row.hash) } : row;
}
async function login(row: Row, password: string): Promise<{ ok: boolean; row: Row }> {
  const ok = await slowVerify(row.hash, password) || await slowVerify(row.hash, await sha256hex(password));
  return ok ? { ok, row: { scheme: 'slow', hash: await slowHash(password) } } : { ok, row };
}
```

```ts wrong | Replaces the hash but not the scheme, so the next login fails
async function wrap(row: Row): Promise<Row> {
  return row.scheme === 'sha256' ? { scheme: 'slow(sha256)', hash: await slowHash(row.hash) } : row;
}
async function login(row: Row, password: string): Promise<{ ok: boolean; row: Row }> {
  const ok = await slowVerify(row.hash, row.scheme === 'slow(sha256)' ? await sha256hex(password) : password);
  return { ok, row: ok ? { scheme: row.scheme, hash: await slowHash(password) } : row };
}
```

hint: The scheme tells you what the slow hash was fed with: the password itself, or the hex text of its SHA-256.
hint: The plain password is in memory only inside `login`, so that is the one place where the direct hash can be made.
why: Every row is protected the moment the job ends, including those of people who never come back. Two things are not: backups made before the job, and wrapped rows whose SHA-256 value also leaked elsewhere. That is why WorkSphere puts an end date on the wrapped rows.

## code | screen | Ask whether a password leaked, without telling it
see: screening

Write `screen(password, fetchRange)`. It returns `'breached'`, `'clean'` or `'unknown'`.

Take the SHA-1 of the password as 40 uppercase hex characters. Send only the first 5 to `fetchRange`, which returns text with one `SUFFIX:COUNT` per line, lines ending in `\r\n`. The remaining 35 characters are the suffix to look for. Lines with a count of 0 are padding and mean nothing. If `fetchRange` fails, return `'unknown'`: the caller stores the password and checks again at the next login.

```ts setup
type FetchRange = (prefix: string) => Promise<string>;
async function sha1HEX(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}
```

```ts starter
async function screen(password: string, fetchRange: FetchRange): Promise<'breached' | 'clean' | 'unknown'> {
  const hash = await sha1HEX(password);
  const text = await fetchRange(hash);
  return text.includes(hash) ? 'breached' : 'clean';
}
```

```ts tests
const sent: string[] = [];
const filler = (n: number) => n.toString(16).toUpperCase().padStart(35, '0');
// Answers like the real service: neighbors, padding, and the breached password if it is in this range.
const service = (breached: string, count = 3): FetchRange => async (prefix) => {
  sent.push(prefix);
  const hash = await sha1HEX(breached);
  const lines = [`${filler(77)}:12`, `${filler(123456)}:0`];
  if (hash.startsWith(prefix)) lines.push(`${hash.slice(5)}:${count}`);
  return lines.join('\r\n');
};
test('a password from a breach is found', async () => {
  assert.equal(await screen('EXAMPLE-leaked-elsewhere', service('EXAMPLE-leaked-elsewhere')), 'breached');
});
test('another password is clean', async () => {
  assert.equal(await screen('EXAMPLE-four random words', service('EXAMPLE-leaked-elsewhere')), 'clean');
});
test('only five characters leave WorkSphere', async () => {
  sent.length = 0;
  await screen('EXAMPLE-four random words', service('x'));
  assert.deepEqual(sent, [(await sha1HEX('EXAMPLE-four random words')).slice(0, 5)]);
});
test('a padding line is not a breach', async () => {
  assert.equal(await screen('EXAMPLE-unlucky', service('EXAMPLE-unlucky', 0)), 'clean', 'its count is 0');
});
test('when the service does not answer, sign-up goes on and the row can be flagged', async () => {
  assert.equal(await screen('EXAMPLE-any', async () => { throw new Error('no answer within 2 s'); }), 'unknown');
});
```

```ts solution
async function screen(password: string, fetchRange: FetchRange): Promise<'breached' | 'clean' | 'unknown'> {
  const hash = await sha1HEX(password);
  let text: string;
  try { text = await fetchRange(hash.slice(0, 5)); } catch { return 'unknown'; }
  for (const line of text.split(/\r?\n/)) {
    const [suffix, count] = line.split(':');
    if (suffix === hash.slice(5) && Number(count) > 0) return 'breached';
  }
  return 'clean';
}
```

```ts wrong | Searches the text for the suffix and forgets that padding has a count of 0
async function screen(password: string, fetchRange: FetchRange): Promise<'breached' | 'clean' | 'unknown'> {
  const hash = await sha1HEX(password);
  try {
    return (await fetchRange(hash.slice(0, 5))).includes(hash.slice(5)) ? 'breached' : 'clean';
  } catch { return 'unknown'; }
}
```

```ts wrong | Reports an outage as a clean password, so nobody checks it again
async function screen(password: string, fetchRange: FetchRange): Promise<'breached' | 'clean' | 'unknown'> {
  const hash = await sha1HEX(password);
  const text = await fetchRange(hash.slice(0, 5)).catch(() => '');
  const hit = text.split('\r\n').some((l) => l.startsWith(`${hash.slice(5)}:`) && !l.endsWith(':0'));
  return hit ? 'breached' : 'clean';
}
```

hint: `hash.slice(0, 5)` goes out and `hash.slice(5)` stays home.
hint: Split the text into lines, split each line at the colon, and turn the count into a number.
why: The service learns one of about a million prefixes, and about two thousand leaked passwords share each one. The third result matters as much as the other two: an outage that looks like "clean" would let a breached password in for good.

## code | diagnose | Name the attack from the log
see: online

The failure rate on the login route has jumped. Write `diagnose(log)`, which returns `'brute force'`, `'spraying'`, `'stuffing'` or `'normal'`.

Each entry has the `email` tried, whether that account is `known`, the `network` it came from, and a `tag`: a keyed fingerprint of the password tried, so equal passwords have equal tags. The attacks look as they do in the chapter. Spraying uses up to three passwords in one campaign. Every log also contains some ordinary traffic.

```ts setup
interface Attempt { email: string; known: boolean; network: string; tag: string }
type Verdict = 'brute force' | 'spraying' | 'stuffing' | 'normal';
```

```ts starter
function diagnose(log: Attempt[]): Verdict {
  // One network sending most of the traffic: is that enough to go on?
  const perNetwork = new Map<string, number>();
  for (const a of log) perNetwork.set(a.network, (perNetwork.get(a.network) ?? 0) + 1);
  return Math.max(...perNetwork.values()) > log.length / 2 ? 'brute force' : 'normal';
}
```

```ts tests
const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
// People who mistype: known accounts, their own passwords, their own networks.
const ordinary = (n: number): Attempt[] => many(n, (i) => ({ email: `c${i % 400}@mail.example`, known: true, network: `home-${i % 400}`, tag: `own-${i % 400}` }));
test('people mistyping their passwords are not an attack', () => {
  assert.equal(diagnose(ordinary(600)), 'normal');
});
test('a wordlist against Dana, from one network or from many', () => {
  const guess = (nets: number) => many(3000, (i) => ({ email: 'dana@studio-north.example', known: true, network: `n-${i % nets}`, tag: `w-${i}` }));
  assert.equal(diagnose([...guess(1), ...ordinary(300)]), 'brute force', 'from one network');
  assert.equal(diagnose([...guess(500), ...ordinary(300)]), 'brute force', 'from 500 networks');
});
test('common passwords against everyone', () => {
  const spray = (words: number) => many(4000, (i) => ({ email: `c${i % 4000}@mail.example`, known: true, network: `n-${i % 900}`, tag: `common-${i % words}` }));
  assert.equal(diagnose([...spray(1), ...ordinary(300)]), 'spraying', 'one password for all accounts');
  assert.equal(diagnose([...spray(3), ...ordinary(300)]), 'spraying', 'three passwords in turn');
});
test('leaked pairs from another site', () => {
  const pairs = many(5000, (i) => ({ email: `p${i}@elsewhere.example`, known: i % 12 === 0, network: `n-${i % 2000}`, tag: `leaked-${i}` }));
  assert.equal(diagnose([...pairs, ...ordinary(300)]), 'stuffing');
});
```

```ts solution
function diagnose(log: Attempt[]): Verdict {
  const largestShare = (key: (a: Attempt) => string) => {
    const counts = new Map<string, number>();
    for (const a of log) counts.set(key(a), (counts.get(key(a)) ?? 0) + 1);
    return Math.max(...counts.values()) / log.length;
  };
  if (largestShare((a) => a.email) > 0.3) return 'brute force';
  if (largestShare((a) => a.tag) > 0.1) return 'spraying';
  if (log.filter((a) => !a.known).length / log.length > 0.3) return 'stuffing';
  return 'normal';
}
```

```ts wrong | Watches single accounts only, so spraying and stuffing stay invisible
function diagnose(log: Attempt[]): Verdict {
  const counts = new Map<string, number>();
  for (const a of log) counts.set(a.email, (counts.get(a.email) ?? 0) + 1);
  return Math.max(...counts.values()) >= 5 ? 'brute force' : 'normal';
}
```

```ts wrong | Calls every attack on many accounts stuffing
function diagnose(log: Attempt[]): Verdict {
  const emails = new Map<string, number>();
  for (const a of log) emails.set(a.email, (emails.get(a.email) ?? 0) + 1);
  if (Math.max(...emails.values()) > log.length / 3) return 'brute force';
  return emails.size > 1000 ? 'stuffing' : 'normal';
}
```

hint: Measure three shares of the log: the most attacked email, the most repeated `tag`, and the attempts on unknown accounts.
hint: The number of networks does not separate the three attacks. Any of them can rotate.
why: Two of the three attacks leave each account with a single failure, so a per-account limit never fires. You found them only by looking across all accounts. The answers differ too: throttle the account, block the common password, or force a change for people who reused theirs.
