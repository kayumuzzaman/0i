---
title: Size a system before you design it
minutes: 40
goal: Estimate a feature on paper, repair a capacity sheet with four classic mistakes in it, turn the numbers into decisions, and find out which guess deserves more of your time.
---
The photo app has 10 million daily users, and the product team wants to add voice notes. Before anybody draws a box, you need five numbers. You will do the first estimate by hand, and then write the small tools that check, use and question an estimate.

## number | voice | Estimate voice notes on paper
see: method

Assumptions: 10 million daily users, and each records one voice note every two days. A note lasts 30 seconds at 128 kbit/s and is played 4 times. The peak factor is 3. You keep 3 copies of everything for 5 years. Use decimal units and 365 days a year.

field: Notes recorded per second at peak || 174 || 5% || notes/s
field: New audio per day, before copies || 2.4 || 5% || TB
field: Stored after five years, all copies || 13.1 || 5% || PB
field: Audio sent out at peak || 2.67 || 6% || Gbit/s

hint: One note every two days is 0.5 per user per day, so 5 million notes a day. Divide by 86,400, then multiply by the peak factor.
hint: 128 kbit/s is 16 KB per second, because a byte is eight bits. Thirty seconds are 480 KB.
hint: For the last field: notes per second on average, times 4 plays, times 480 KB, times 8 bits, times 3.
why: The write rate is nothing for a database, and the storage is about half of what the photos need. The outbound traffic is a tenth of the photo traffic: one good link could carry it. A few minutes of arithmetic say that voice notes need object storage and hardly anything else that is new.

## code | sheet | Repair the capacity sheet
see: mistakes

A colleague wrote `estimate(a)` for the photo app. The result went into a budget meeting, and it is wrong by large factors. There are four mistakes in it: three from the chapter's list, and one in the calendar. Fix them.

All sizes are in bytes. The results are: `writesPeak` and `readsPeak` per second, `storedBytes` for the whole time the data is kept with every copy, `outPeakBits` in **bits** per second, and `cacheBytes`, the metadata of the hot share of the items viewed in a day. Do not round anything.

```ts setup
interface Assumptions {
  users: number; readsPerUser: number; writesPerUser: number;  // per day
  mediaBytes: number;      // stored per write
  metaBytes: number;       // stored per write
  sentBytes: number;       // sent per read
  peak: number; copies: number; years: number;
  itemsViewedPerDay: number; hotShare: number;                 // 0.2 means the hottest fifth
}
```

```ts starter
function estimate(a: Assumptions) {
  const reads = (a.users * a.readsPerUser) / 86400;
  const writes = (a.users * a.writesPerUser) / 86400;
  return {
    writesPeak: writes,
    readsPeak: reads,
    storedBytes: writes * 86400 * 30 * a.years * (a.mediaBytes + a.metaBytes),
    outPeakBits: reads * a.peak * a.sentBytes,
    cacheBytes: a.itemsViewedPerDay * a.hotShare * a.metaBytes,
  };
}
```

```ts tests
const photoApp: Assumptions = {
  users: 10e6, readsPerUser: 50, writesPerUser: 0.2, mediaBytes: 2.5e6, metaBytes: 1000, sentBytes: 200e3,
  peak: 3, copies: 3, years: 5, itemsViewedPerDay: 100e6, hotShare: 0.2,
};
const near = (actual: number, expected: number, msg: string) => assert.close(actual, expected, expected * 0.02, msg);
test('the peak is what takes you down: about 70 writes and 17,400 reads per second', () => {
  near(estimate(photoApp).writesPeak, 69.4, 'writes per second at peak');
  near(estimate(photoApp).readsPeak, 17361, 'reads per second at peak');
});
test('five years of photos, all copies, are about 27 PB', () => {
  near(estimate(photoApp).storedBytes / 1e15, 27.4, 'petabytes');
});
test('28 Gbit/s leave the building at peak', () => {
  near(estimate(photoApp).outPeakBits / 1e9, 27.8, 'gigabits per second');
});
test('the hot metadata is 20 GB', () => { near(estimate(photoApp).cacheBytes / 1e9, 20, 'gigabytes'); });
test('every assumption is used: a text-only app with other numbers', () => {
  const chat = estimate({ users: 50e6, readsPerUser: 80, writesPerUser: 40, mediaBytes: 0, metaBytes: 200, sentBytes: 200, peak: 2, copies: 2, years: 1, itemsViewedPerDay: 2e9, hotShare: 0.1 });
  near(chat.writesPeak, 46296, 'writes per second at peak');
  near(chat.storedBytes / 1e12, 292, 'terabytes: the metadata has two copies as well');
  near(chat.outPeakBits / 1e6, 148, 'megabits per second');
  near(chat.cacheBytes / 1e9, 40, 'gigabytes');
});
```

```ts solution
function estimate(a: Assumptions) {
  const reads = (a.users * a.readsPerUser) / 86400;
  const writesPerDay = a.users * a.writesPerUser;
  return {
    writesPeak: (writesPerDay / 86400) * a.peak,
    readsPeak: reads * a.peak,
    storedBytes: writesPerDay * 365 * a.years * (a.mediaBytes + a.metaBytes) * a.copies,
    outPeakBits: reads * a.peak * a.sentBytes * 8,
    cacheBytes: a.itemsViewedPerDay * a.hotShare * a.metaBytes,
  };
}
```

```ts wrong | Forgets the copies
function estimate(a: Assumptions) {
  const reads = (a.users * a.readsPerUser) / 86400;
  const writes = (a.users * a.writesPerUser) / 86400;
  return {
    writesPeak: writes * a.peak, readsPeak: reads * a.peak,
    storedBytes: writes * 86400 * 365 * a.years * (a.mediaBytes + a.metaBytes),
    outPeakBits: reads * a.peak * a.sentBytes * 8,
    cacheBytes: a.itemsViewedPerDay * a.hotShare * a.metaBytes,
  };
}
```

```ts wrong | Reports bytes where the network is sold in bits
function estimate(a: Assumptions) {
  const reads = (a.users * a.readsPerUser) / 86400;
  const writes = (a.users * a.writesPerUser) / 86400;
  return {
    writesPeak: writes * a.peak, readsPeak: reads * a.peak,
    storedBytes: writes * 86400 * 365 * a.years * (a.mediaBytes + a.metaBytes) * a.copies,
    outPeakBits: reads * a.peak * a.sentBytes,
    cacheBytes: a.itemsViewedPerDay * a.hotShare * a.metaBytes,
  };
}
```

```ts wrong | Stores the data at the peak rate all day, every day
function estimate(a: Assumptions) {
  const reads = (a.users * a.readsPerUser * a.peak) / 86400;
  const writes = (a.users * a.writesPerUser * a.peak) / 86400;
  return {
    writesPeak: writes, readsPeak: reads,
    storedBytes: writes * 86400 * 365 * a.years * (a.mediaBytes + a.metaBytes) * a.copies,
    outPeakBits: reads * a.sentBytes * 8,
    cacheBytes: a.itemsViewedPerDay * a.hotShare * a.metaBytes,
  };
}
```

```ts wrong | Copies the photos and forgets that the metadata is replicated too
function estimate(a: Assumptions) {
  const reads = (a.users * a.readsPerUser) / 86400;
  const writes = (a.users * a.writesPerUser) / 86400;
  return {
    writesPeak: writes * a.peak,
    readsPeak: reads * a.peak,
    storedBytes: a.users * a.writesPerUser * 365 * a.years * (a.mediaBytes * a.copies + a.metaBytes),
    outPeakBits: reads * a.peak * a.sentBytes * 8,
    cacheBytes: a.itemsViewedPerDay * a.hotShare * a.metaBytes,
  };
}
```

hint: Look for an average that is called a peak, a year that is too short, a copy that nobody counted and a byte that is called a bit.
hint: The peak factor belongs to rates per second. A day has the same number of uploads however they are spread over it.
why: The mistakes multiply. The colleague's storage figure was 0.75 PB and the real one is 27 PB, and each single mistake looked harmless. Write the unit beside every number, and compare one result with something you know, before anyone builds on it.

## code | decide | Let each number decide something
see: decisions

An estimate that changes nothing was not worth making. Write `decide(e)`, which turns the numbers of a system into choices. One server can do what `ONE` says, taken from the chapter's planning figures.

- `idBits`: 32 if every row of the system's whole life fits a **signed** 32-bit key, otherwise 64.
- `databases`: how many are needed for the peak writes or for the metadata, whichever asks for more. At least 1.
- `appServers`: enough for the peak, plus one that may fail, plus one that is being deployed.
- `cdn`: `true` if the peak outbound traffic is more than one network link can carry. Look at the units.

```ts setup
const ONE = {
  dbWritesPerSecond: 2000,
  dbBytes: 10e12,             // 10 TB of metadata
  appRequestsPerSecond: 1000,
  linkBitsPerSecond: 10e9,    // a 10 Gbit/s link
};
interface Numbers { rows: number; writesPeak: number; metaBytes: number; apiPeak: number; outPeakBytes: number }
```

```ts starter
function decide(e: Numbers): { idBits: 32 | 64; databases: number; appServers: number; cdn: boolean } {
  // "It has millions of users", so take the big version of everything.
  return { idBits: 64, databases: 100, appServers: 500, cdn: true };
}
```

```ts tests
const photoApp: Numbers = { rows: 3.65e9, writesPeak: 70, metaBytes: 3.65e12, apiPeak: 1740, outPeakBytes: 3.48e9 };
test('the photo app: one database, four servers, a CDN and 64-bit keys', () => {
  assert.deepEqual(decide(photoApp), { idBits: 64, databases: 1, appServers: 4, cdn: true });
});
test('a chat app with 2 billion messages a day outgrows one database in two ways', () => {
  const chat = { rows: 3.65e12, writesPeak: 69444, metaBytes: 730e12, apiPeak: 70000, outPeakBytes: 28e6 };
  assert.equal(decide(chat).databases, 73, 'the data needs more databases than the writes do');
  assert.equal(decide({ ...chat, metaBytes: 5e12 }).databases, 35, 'with the messages elsewhere, the writes decide');
  assert.equal(decide(chat).cdn, false, '28 MB per second is a quarter of one gigabit');
});
test('an internal tool stays small', () => {
  assert.deepEqual(decide({ rows: 40000, writesPeak: 0.1, metaBytes: 40e6, apiPeak: 2, outPeakBytes: 20000 }), { idBits: 32, databases: 1, appServers: 3, cdn: false });
});
test('a signed 32-bit key ends at 2,147,483,647', () => {
  assert.equal(decide({ ...photoApp, rows: 2147483647 }).idBits, 32);
  assert.equal(decide({ ...photoApp, rows: 3000000000 }).idBits, 64, 'three billion fits only an unsigned key');
});
test('2 GB per second is more than a 10 Gbit/s link can carry', () => {
  assert.equal(decide({ ...photoApp, outPeakBytes: 2e9 }).cdn, true);
  assert.equal(decide({ ...photoApp, outPeakBytes: 1.2e9 }).cdn, false);
});
```

```ts solution
function decide(e: Numbers): { idBits: 32 | 64; databases: number; appServers: number; cdn: boolean } {
  return {
    idBits: e.rows <= 2 ** 31 - 1 ? 32 : 64,
    databases: Math.max(1, Math.ceil(e.writesPeak / ONE.dbWritesPerSecond), Math.ceil(e.metaBytes / ONE.dbBytes)),
    appServers: Math.ceil(e.apiPeak / ONE.appRequestsPerSecond) + 2,
    cdn: e.outPeakBytes * 8 > ONE.linkBitsPerSecond,
  };
}
```

```ts wrong | Compares bytes per second with bits per second
function decide(e: Numbers): { idBits: 32 | 64; databases: number; appServers: number; cdn: boolean } {
  return {
    idBits: e.rows <= 2 ** 31 - 1 ? 32 : 64,
    databases: Math.max(1, Math.ceil(e.writesPeak / ONE.dbWritesPerSecond), Math.ceil(e.metaBytes / ONE.dbBytes)),
    appServers: Math.ceil(e.apiPeak / ONE.appRequestsPerSecond) + 2,
    cdn: e.outPeakBytes > ONE.linkBitsPerSecond,
  };
}
```

```ts wrong | Counts on the unsigned range that a signed key does not have
function decide(e: Numbers): { idBits: 32 | 64; databases: number; appServers: number; cdn: boolean } {
  return {
    idBits: e.rows < 2 ** 32 ? 32 : 64,
    databases: Math.max(1, Math.ceil(e.writesPeak / ONE.dbWritesPerSecond), Math.ceil(e.metaBytes / ONE.dbBytes)),
    appServers: Math.ceil(e.apiPeak / ONE.appRequestsPerSecond) + 2,
    cdn: e.outPeakBytes * 8 > ONE.linkBitsPerSecond,
  };
}
```

```ts wrong | Runs exactly enough servers, with none to lose
function decide(e: Numbers): { idBits: 32 | 64; databases: number; appServers: number; cdn: boolean } {
  return {
    idBits: e.rows <= 2 ** 31 - 1 ? 32 : 64,
    databases: Math.max(1, Math.ceil(e.writesPeak / ONE.dbWritesPerSecond), Math.ceil(e.metaBytes / ONE.dbBytes)),
    appServers: Math.max(1, Math.ceil(e.apiPeak / ONE.appRequestsPerSecond)),
    cdn: e.outPeakBytes * 8 > ONE.linkBitsPerSecond,
  };
}
```

hint: A signed key spends one bit on the sign, so the largest value is `2 ** 31 - 1`.
hint: Work out the databases needed for the writes and for the bytes, round both up, and take the larger one.
why: Ten million users got one database and four servers. Fifty million chatty ones got 73 databases. The user count never appears in `decide`, because it was never the question. What the users do decides.

## code | sensitivity | Find the guess that matters
see: mistakes

You have an hour to improve the estimate. Which assumption do you check first? Write two functions that work for any model, where a model is a function from named inputs to one number.

- `effects(model, inputs)` returns, for each input, the factor by which the result changes when that input alone is **doubled**. A factor of 2 means the result doubles, 1 means nothing happens, and 0.5 means it halves.
- `worthChecking(model, inputs)` returns the names of the inputs whose doubling moves the result by more than 10%, up or down, in the order of `inputs`.

```ts starter
type Inputs = Record<string, number>;

function effects(model: (a: Inputs) => number, inputs: Inputs): Record<string, number> {
  return {};
}

function worthChecking(model: (a: Inputs) => number, inputs: Inputs): string[] {
  return Object.keys(inputs);
}
```

```ts tests
const storage = (a: Record<string, number>) => a.users * a.uploads * 365 * a.years * a.copies * (a.imageBytes + a.metaBytes);
const photoApp = { users: 10e6, uploads: 0.2, years: 5, copies: 3, imageBytes: 2.5e6, metaBytes: 1000 };
test('doubling any factor in the image chain doubles the 27 PB', () => {
  const e = effects(storage, photoApp);
  for (const name of ['users', 'uploads', 'years', 'copies']) assert.close(e[name], 2, 1e-9, name);
  assert.close(e.imageBytes, 2, 0.01, 'imageBytes');
});
test('the metadata could be wrong by a factor of two and nobody would notice', () => {
  assert.close(effects(storage, photoApp).metaBytes, 1.0004, 0.0001);
  assert.deepEqual(worthChecking(storage, photoApp), ['users', 'uploads', 'years', 'copies', 'imageBytes']);
});
test('each input is doubled alone, and your inputs come back unchanged', () => {
  const inputs = { ...photoApp };
  effects(storage, inputs); worthChecking(storage, inputs);
  assert.deepEqual(inputs, photoApp);
});
test('an input that lowers the result can matter just as much', () => {
  const originGbits = (a: Record<string, number>) => a.viewsPerSecond * a.bytes * 8 * (1 - a.hitRate) / 1e9;
  const cdn = { hitRate: 0.45, viewsPerSecond: 5800, bytes: 200e3 };
  assert.close(effects(originGbits, cdn).hitRate, 0.1 / 0.55, 1e-9, 'a CDN that answers 90% instead of 45%');
  assert.deepEqual(worthChecking(originGbits, cdn), ['hitRate', 'viewsPerSecond', 'bytes'], 'in the order of the inputs');
});
```

```ts solution
type Inputs = Record<string, number>;

function effects(model: (a: Inputs) => number, inputs: Inputs): Record<string, number> {
  const base = model(inputs);
  const out: Record<string, number> = {};
  for (const name of Object.keys(inputs)) out[name] = model({ ...inputs, [name]: inputs[name] * 2 }) / base;
  return out;
}

function worthChecking(model: (a: Inputs) => number, inputs: Inputs): string[] {
  const factor = effects(model, inputs);
  return Object.keys(inputs).filter((name) => Math.abs(factor[name] - 1) > 0.1);
}
```

```ts wrong | Never puts the old value back, so the changes pile up
type Inputs = Record<string, number>;
function effects(model: (a: Inputs) => number, inputs: Inputs): Record<string, number> {
  const base = model(inputs);
  const out: Record<string, number> = {};
  const copy = { ...inputs };
  for (const name of Object.keys(copy)) { copy[name] *= 2; out[name] = model(copy) / base; }
  return out;
}
function worthChecking(model: (a: Inputs) => number, inputs: Inputs): string[] {
  const factor = effects(model, inputs);
  return Object.keys(inputs).filter((name) => Math.abs(factor[name] - 1) > 0.1);
}
```

```ts wrong | Looks only for inputs that raise the result
type Inputs = Record<string, number>;
function effects(model: (a: Inputs) => number, inputs: Inputs): Record<string, number> {
  const base = model(inputs);
  return Object.fromEntries(Object.keys(inputs).map((name) => [name, model({ ...inputs, [name]: inputs[name] * 2 }) / base]));
}
function worthChecking(model: (a: Inputs) => number, inputs: Inputs): string[] {
  const factor = effects(model, inputs);
  return Object.keys(inputs).filter((name) => factor[name] > 1.1);
}
```

```ts wrong | Returns the names in order of effect, not in the order of the inputs
type Inputs = Record<string, number>;
function effects(model: (a: Inputs) => number, inputs: Inputs): Record<string, number> {
  const base = model(inputs); const out: Record<string, number> = {};
  for (const k of Object.keys(inputs)) out[k] = model({ ...inputs, [k]: inputs[k] * 2 }) / base;
  return out;
}
function worthChecking(model: (a: Inputs) => number, inputs: Inputs): string[] {
  const e = effects(model, inputs); return Object.keys(inputs).filter((k) => Math.abs(e[k] - 1) > 0.1).sort((a, b) => e[b] - e[a]);
}
```

hint: Run the model once with the inputs as they are. Then run it once per input, with a copy in which that one is doubled.
hint: `{ ...inputs, [name]: inputs[name] * 2 }` makes such a copy.
hint: "Moves by more than 10%, up or down" is `Math.abs(factor - 1) > 0.1`.
why: Spend the hour on the size of a photo or on the uploads per user, and none of it on the metadata. The same tool helps in a review: when somebody challenges an input that hardly moves the result, you can agree with them and go on.
