---
title: Store photos so that they survive
minutes: 50
goal: Rebuild a photo after a disk dies, hand out upload permits that nobody can stretch, resume a broken upload, and find out why a cheaper storage class made the bill go up.
---
The photo app keeps its files in object storage. You will build small versions of the parts that make this safe and cheap: erasure coding, presigned URLs and multipart upload. Then you check a bill.

## code | erasure | Lose a machine and keep the photo
see: erasure-coding

You will write a 4 + 1 code: four data pieces and one parity piece, each on its own machine. The parity piece is the XOR (`^`) of the four data pieces, byte by byte. XOR has the property you need: if `p = a ^ b ^ c ^ d`, then `b = a ^ c ^ d ^ p`.

- `encode(object)` returns 5 pieces of equal length: four slices of the object in order, then the parity. If the length does not divide by four, fill the last slice with zeros. Give every piece its `sum`, made with `checksum(bytes)`.
- `decode(pieces, length)` returns the original object. A machine that is gone gives `null`. A piece whose bytes no longer match its `sum` is as bad as a lost one. If more than one piece is lost, throw an error.

```ts setup
interface Piece { bytes: Uint8Array; sum: number }
function checksum(bytes: Uint8Array): number {
  let h = 2166136261;
  for (const b of bytes) h = Math.imul(h ^ b, 16777619);
  return h >>> 0;
}
```

```ts starter
function encode(object: Uint8Array): Piece[] {
  const size = Math.ceil(object.length / 4);
  return [];
}

function decode(pieces: (Piece | null)[], length: number): Uint8Array {
  return new Uint8Array(length);
}
```

```ts tests
const photo = Uint8Array.from({ length: 4003 }, (_, i) => (i * 37 + (i >> 3)) % 256);
const copy = (pieces: Piece[]): (Piece | null)[] => pieces.map((p) => ({ bytes: p.bytes.slice(), sum: p.sum }));

test('five pieces of equal length, 1.25 times the size of the photo', () => {
  const pieces = encode(photo);
  assert.equal(pieces.length, 5, 'pieces');
  assert.deepEqual(pieces.map((p) => p.bytes.length), [1001, 1001, 1001, 1001, 1001]);
  assert.deepEqual(pieces[0].bytes.slice(0, 5), photo.slice(0, 5), 'the first piece is the start of the photo');
});
test('nothing is lost: the photo comes back', () => {
  assert.deepEqual(decode(copy(encode(photo)), photo.length), photo);
});
test('any one of the five machines may die', () => {
  for (let dead = 0; dead < 5; dead += 1) {
    const pieces = copy(encode(photo));
    pieces[dead] = null;
    assert.deepEqual(decode(pieces, photo.length), photo, `machine ${dead + 1} is gone`);
  }
});
test('a piece that rotted on its disk is found and rebuilt', () => {
  const pieces = copy(encode(photo));
  pieces[2]!.bytes[500] ^= 1;
  assert.deepEqual(decode(pieces, photo.length), photo, 'one flipped bit in piece 3: its checksum no longer matches');
});
test('two lost pieces give an error, not a broken photo', () => {
  const pieces = copy(encode(photo));
  pieces[0] = null;
  pieces[3]!.bytes[7] ^= 255;
  assert.throws(() => decode(pieces, photo.length), undefined, 'one machine is gone and another piece is damaged');
});
```

```ts solution
function xor(pieces: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  for (const bytes of pieces) for (let i = 0; i < size; i += 1) out[i] ^= bytes[i];
  return out;
}

function encode(object: Uint8Array): Piece[] {
  const size = Math.ceil(object.length / 4);
  const data = [0, 1, 2, 3].map((n) => {
    const bytes = new Uint8Array(size);
    bytes.set(object.subarray(n * size, (n + 1) * size));
    return bytes;
  });
  return [...data, xor(data, size)].map((bytes) => ({ bytes, sum: checksum(bytes) }));
}

function decode(pieces: (Piece | null)[], length: number): Uint8Array {
  const good = pieces.map((p) => (p && checksum(p.bytes) === p.sum ? p.bytes : null));
  const left = good.filter((b) => b !== null);
  if (left.length < 4) throw new Error(`only ${left.length} of 5 pieces are readable`);
  const lost = good.indexOf(null);
  if (lost >= 0) good[lost] = xor(left, left[0].length);
  const out = new Uint8Array(left[0].length * 4);
  good.slice(0, 4).forEach((bytes, n) => out.set(bytes!, n * left[0].length));
  return out.slice(0, length);
}
```

```ts wrong | Rebuilds a missing piece and trusts a damaged one
function encode(object: Uint8Array): Piece[] {
  const size = Math.ceil(object.length / 4);
  const parity = new Uint8Array(size);
  const data = [0, 1, 2, 3].map((n) => { const b = new Uint8Array(size); b.set(object.subarray(n * size, (n + 1) * size)); b.forEach((v, i) => { parity[i] ^= v; }); return b; });
  return [...data, parity].map((bytes) => ({ bytes, sum: checksum(bytes) }));
}
function decode(pieces: (Piece | null)[], length: number): Uint8Array {
  const lost = pieces.findIndex((p) => p === null);
  const left = pieces.filter((p) => p !== null);
  if (left.length < 4) throw new Error('too many pieces are lost');
  const size = left[0].bytes.length;
  const all = pieces.map((p) => p?.bytes ?? new Uint8Array(size));
  if (lost >= 0) for (const p of left) p.bytes.forEach((v, i) => { all[lost][i] ^= v; });
  const out = new Uint8Array(size * 4);
  all.slice(0, 4).forEach((b, n) => out.set(b, n * size));
  return out.slice(0, length);
}
```

```ts wrong | Returns the zeros that were only filling
function encode(object: Uint8Array): Piece[] {
  const size = Math.ceil(object.length / 4);
  const parity = new Uint8Array(size);
  const data = [0, 1, 2, 3].map((n) => { const b = new Uint8Array(size); b.set(object.subarray(n * size, (n + 1) * size)); b.forEach((v, i) => { parity[i] ^= v; }); return b; });
  return [...data, parity].map((bytes) => ({ bytes, sum: checksum(bytes) }));
}
function decode(pieces: (Piece | null)[], length: number): Uint8Array {
  const good = pieces.map((p) => (p && checksum(p.bytes) === p.sum ? p.bytes : null));
  const left = good.filter((b) => b !== null);
  if (left.length < 4) throw new Error('too many pieces are lost');
  const size = left[0].length;
  const all = good.map((b) => b ?? new Uint8Array(size));
  const lost = good.indexOf(null);
  if (lost >= 0) for (const b of left) b.forEach((v, i) => { all[lost][i] ^= v; });
  const out = new Uint8Array(size * 4);
  all.slice(0, 4).forEach((b, n) => out.set(b, n * size));
  return out;
}
```

hint: Write one helper that XORs a list of pieces. It makes the parity in `encode` and brings back the lost piece in `decode`.
hint: Start `decode` by turning every damaged piece into `null`. After that there is only one kind of loss.
why: 1.25 times the space survives one loss, where a second full copy costs 2 times. Real stores use codes such as 10 + 4 with more parity pieces and harder arithmetic, and the rule is the same: any k pieces are enough. The checksum matters as much as the parity, because parity can only repair a piece that you know is bad.

## code | presigned | Hand out a permit that nobody can stretch
see: presigned

Your API gives the browser a signed URL, and storage accepts the upload if the signature is right. Both know `SECRET`. An attacker holds one valid URL and tries to get more out of it than you gave.

- `sign(method, key, type, expires)` returns a URL of the form `https://storage.example/<key>?expires=<expires>&signature=<hex>`.
- `accepts(method, url, type, now)` is what storage does when a request arrives. It returns `true` only if this method, this key, this content type and this expiry are exactly what was signed, and `now` is not past `expires`. Times are in seconds.

`await hmac(SECRET, text)` gives the signature of a text as hex.

```ts setup
const SECRET = 'shared by the API and the storage service';
async function hmac(secret: string, text: string): Promise<string> {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, bytes.encode(text));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
```

```ts starter
async function sign(method: string, key: string, type: string, expires: number): Promise<string> {
  const signature = await hmac(SECRET, key);
  return `https://storage.example/${key}?expires=${expires}&signature=${signature}`;
}

async function accepts(method: string, url: string, type: string, now: number): Promise<boolean> {
  const { pathname, searchParams } = new URL(url);
  return searchParams.get('signature') === await hmac(SECRET, pathname.slice(1));
}
```

```ts tests
const KEY = 'uploads/42/5f0c';
const good = () => sign('PUT', KEY, 'image/jpeg', 1300);
const change = async (from: string, to: string) => { const url = await good(); const changed = url.replace(from, to); assert.notEqual(changed, url, `the URL should contain "${from}"`); return changed; };

test('the upload you allowed is accepted, until the last second', async () => {
  assert.equal(await accepts('PUT', await good(), 'image/jpeg', 1000), true);
  assert.equal(await accepts('PUT', await good(), 'image/jpeg', 1300), true, 'in the last second');
});
test('five minutes later the URL is worthless', async () => {
  assert.equal(await accepts('PUT', await good(), 'image/jpeg', 1301), false);
});
test('attack: write over the photo of user 57', async () => {
  assert.equal(await accepts('PUT', await change('uploads/42/', 'uploads/57/'), 'image/jpeg', 1000), false);
});
test('attack: change the expiry in the URL', async () => {
  assert.equal(await accepts('PUT', await change('expires=1300', 'expires=9999999999'), 'image/jpeg', 5000), false);
});
test('attack: use the upload permit to delete', async () => {
  assert.equal(await accepts('DELETE', await good(), 'image/jpeg', 1000), false);
});
test('attack: store a web page where a photo was allowed', async () => {
  assert.equal(await accepts('PUT', await good(), 'text/html', 1000), false);
});
test('attack: move a character from one signed value into the next', async () => {
  const url = await sign('PUT', 'uploads/4', '2/x', 1300);
  assert.equal(await accepts('PUT', url.replace('uploads/4?', 'uploads/42?'), '/x', 1000), false, 'the key uploads/4 with type 2/x must not look like the key uploads/42 with type /x');
});
test('a request without a signature is refused', async () => {
  assert.equal(await accepts('PUT', `https://storage.example/${KEY}`, 'image/jpeg', 1000), false);
});
```

```ts solution
const text = (method: string, key: string, type: string, expires: number) => JSON.stringify([method, key, type, expires]);

async function sign(method: string, key: string, type: string, expires: number): Promise<string> {
  const signature = await hmac(SECRET, text(method, key, type, expires));
  return `https://storage.example/${key}?expires=${expires}&signature=${signature}`;
}

async function accepts(method: string, url: string, type: string, now: number): Promise<boolean> {
  const { pathname, searchParams } = new URL(url);
  const expires = Number(searchParams.get('expires') ?? 0);
  const expected = await hmac(SECRET, text(method, pathname.slice(1), type, expires));
  return searchParams.get('signature') === expected && now <= expires;
}
```

```ts wrong | Checks the expiry and does not sign it, so the client can set its own
async function sign(method: string, key: string, type: string, expires: number): Promise<string> {
  const signature = await hmac(SECRET, JSON.stringify([method, key, type]));
  return `https://storage.example/${key}?expires=${expires}&signature=${signature}`;
}
async function accepts(method: string, url: string, type: string, now: number): Promise<boolean> {
  const { pathname, searchParams } = new URL(url);
  const expected = await hmac(SECRET, JSON.stringify([method, pathname.slice(1), type]));
  return searchParams.get('signature') === expected && now <= Number(searchParams.get('expires'));
}
```

```ts wrong | Glues the values together without a separator
async function sign(method: string, key: string, type: string, expires: number): Promise<string> {
  return `https://storage.example/${key}?expires=${expires}&signature=${await hmac(SECRET, method + key + type + expires)}`;
}
async function accepts(method: string, url: string, type: string, now: number): Promise<boolean> {
  const { pathname, searchParams } = new URL(url);
  const expires = Number(searchParams.get('expires') ?? 0);
  return searchParams.get('signature') === await hmac(SECRET, method + pathname.slice(1) + type + expires) && now <= expires;
}
```

hint: Everything the permit limits has to be in the signed text. What is left out can be changed by whoever holds the URL.
hint: `JSON.stringify([method, key, type, expires])` keeps the four values apart.
why: The type in the permit is still only what the client declares. An attacker can send a script and call it a JPEG, so the job that runs after the upload has to look at the bytes. (Storage services compare signatures in constant time. In this lab `===` is enough.)

## code | multipart | Finish an upload that broke at 90%
see: multipart

A 2 GB video goes up in parts over a bad connection. Write two functions:

- `partSize(bytes)` returns the size of each part: at least 5 MiB, and large enough that the file needs at most 10,000 parts.
- `resume(storage, parts)` uploads what is missing and then completes the upload. `parts[0]` is part number 1. `storage.stored()` tells you which part numbers are already there. `storage.put(number, data)` throws when the connection drops: try that part again, up to 5 times. After five failures let the error out, so that the user can resume later. Only call `storage.complete(numbers)`, with all numbers in order, when every part is stored.

```ts setup
const MiB = 1024 * 1024;
class Storage {
  puts = 0;
  video: string | null = null;
  constructor(private parts = new Map<number, string>(), private drops: (number: number, attempt: number) => boolean = () => false) {}
  private attempts = new Map<number, number>();
  async stored(): Promise<number[]> { return [...this.parts.keys()]; }
  async put(number: number, data: string): Promise<void> {
    this.puts += 1;
    const attempt = (this.attempts.get(number) ?? 0) + 1;
    this.attempts.set(number, attempt);
    if (this.drops(number, attempt)) throw new Error(`the connection dropped during part ${number}`);
    this.parts.set(number, data);
  }
  async complete(numbers: number[]): Promise<void> {
    if (numbers.some((n, i) => n !== i + 1)) throw new Error('InvalidPartOrder: list the parts in ascending order');
    if (numbers.some((n) => !this.parts.has(n))) throw new Error('InvalidPart: one of the parts is not stored');
    this.video = numbers.map((n) => this.parts.get(n)).join('');
  }
}
```

```ts starter
function partSize(bytes: number): number {
  return 5 * MiB;
}

async function resume(storage: Storage, parts: string[]): Promise<void> {
  for (let i = 0; i < parts.length; i += 1) await storage.put(i + 1, parts[i]);
  await storage.complete(parts.map((_, i) => i + 1));
}
```

```ts tests
const parts = Array.from({ length: 400 }, (_, i) => `[${i + 1}]`);
const sent = (numbers: number[]) => new Map(numbers.map((n) => [n, `[${n}]`]));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test('a 2 GiB video uses parts of 5 MiB, a 100 GiB one needs larger parts', () => {
  assert.ok(partSize(1000) >= 5 * MiB, 'storage refuses parts under 5 MiB');
  assert.equal(partSize(2048 * MiB), 5 * MiB);
  const size = partSize(100 * 1024 * MiB);
  assert.ok(Math.ceil((100 * 1024 * MiB) / size) <= 10000, `${Math.ceil((100 * 1024 * MiB) / size)} parts for 100 GiB; the limit is 10,000`);
  assert.ok(size <= 16 * MiB, 'larger parts than needed make every dropped connection more expensive');
});
test('after a break at 90%, only the last 40 parts are sent', async () => {
  const storage = new Storage(sent(upTo(360)));
  await resume(storage, parts);
  assert.equal(storage.video, parts.join(''));
  assert.equal(storage.puts, 40, 'parts sent after the break');
});
test('parts that are missing in the middle are found too', async () => {
  const storage = new Storage(sent(upTo(400).filter((n) => n % 50 !== 0)));
  await resume(storage, parts);
  assert.equal(storage.video, parts.join(''));
  assert.equal(storage.puts, 8, 'parts 50, 100, 150 and so on');
});
test('a dropped part is sent again, and the others are not', async () => {
  const storage = new Storage(new Map(), (n, attempt) => n % 100 === 0 && attempt < 5);
  await resume(storage, parts);
  assert.equal(storage.video, parts.join(''));
  assert.equal(storage.puts, 400 + 4 * 4, '400 parts, and four of them needed five attempts');
});
test('when a part fails five times, the upload stops and can go on later', async () => {
  const storage = new Storage(new Map(), (n, attempt) => n === 7 && attempt <= 5);
  await assert.rejects(() => resume(storage, parts), /part 7/);
  assert.equal(storage.video, null, 'an upload with a hole must not be completed');
  await resume(storage, parts);
  assert.equal(storage.video, parts.join(''), 'after the second attempt');
});
```

```ts solution
function partSize(bytes: number): number {
  return Math.max(5 * MiB, Math.ceil(bytes / 10000));
}

async function resume(storage: Storage, parts: string[]): Promise<void> {
  const done = new Set(await storage.stored());
  for (const [i, data] of parts.entries()) {
    if (done.has(i + 1)) continue;
    for (let attempt = 1; ; attempt += 1) {
      try {
        await storage.put(i + 1, data);
        break;
      } catch (error) {
        if (attempt === 5) throw error;
      }
    }
  }
  await storage.complete(parts.map((_, i) => i + 1));
}
```

```ts wrong | Continues after the number of stored parts and misses the holes
function partSize(bytes: number): number { return Math.max(5 * MiB, Math.ceil(bytes / 10000)); }
async function resume(storage: Storage, parts: string[]): Promise<void> {
  const done = (await storage.stored()).length;
  for (let i = done; i < parts.length; i += 1) {
    for (let attempt = 1; ; attempt += 1) {
      try { await storage.put(i + 1, parts[i]); break; } catch (error) { if (attempt === 5) throw error; }
    }
  }
  await storage.complete(parts.map((_, i) => i + 1));
}
```

```ts wrong | Starts the whole upload again when one part fails
function partSize(bytes: number): number { return Math.max(5 * MiB, Math.ceil(bytes / 10000)); }
async function resume(storage: Storage, parts: string[]): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      for (let i = 0; i < parts.length; i += 1) await storage.put(i + 1, parts[i]);
      break;
    } catch (error) { if (attempt === 5) throw error; }
  }
  await storage.complete(parts.map((_, i) => i + 1));
}
```

hint: Ask storage once which parts it has, and skip those.
hint: The retry loop belongs around one `put`, inside the loop over the parts.
why: Storage remembers the parts, so your program can crash, move to another phone network and carry on. The dark side is that parts of an upload that nobody finishes stay stored, invisible in listings and billed every month. Add a lifecycle rule that removes them after a few days.

## number | cold | Why did the archive cost more?
see: tiers

You move 400 million thumbnails of 20 KB each to an archive class. Take these round example rates:

| | Standard | Archive |
|---|---|---|
| Storage, per GB per month | $0.023 | $0.004 |
| Smallest size billed per object | none | 128 KB |
| Moving an object in | | $0.02 per 1,000 objects |

Count 1 GB as 1,000,000 KB.

field: Storage per month in Standard || 184 || 1% || dollars
field: Storage per month in the archive || 204.8 || 1% || dollars
field: One-time cost of moving them || 8000 || 1% || dollars

hint: In Standard you pay for 400,000,000 times 20 KB. In the archive every thumbnail counts as 128 KB.
hint: The move is paid per object: 400,000 times $0.02.
why: The rate per gigabyte fell to a sixth and the bill went up, because each object is billed as if it were six times larger, and the move alone costs more than three years of Standard storage. Pack small files into large ones first, or leave them where they are.
