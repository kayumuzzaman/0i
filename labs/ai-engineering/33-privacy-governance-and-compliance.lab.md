---
title: Forget one user in every store
minutes: 35
goal: Redact personal data, screen two approval rates and delete a user from every copy with a receipt that shows it.
---
User `u1` of the Kestrel team asks to be forgotten. Their data is in the database, the vector index, the cache and the traces. A single `DELETE FROM users` would leave three of those alone.

The stores are small arrays in memory. They stand in for PostgreSQL, pgvector and Redis.

## code | redact | Redact before anything is logged
see: mental-model

Write `redact(text)`. Replace every email address with `<REDACTED_EMAIL>`, every US Social Security number written as `123-45-6789` with `<REDACTED_SSN>` and every secret key (`sk-` followed by 15 or more letters, digits or `-`) with `<REDACTED_API_KEY>`. Leave everything else as it is.

```ts starter
function redact(text: string): string {
  return text.replace(/\S+@\S+/, '<REDACTED_EMAIL>');
}
```

```ts tests
test('all three kinds are replaced', () => {
  assert.equal(
    redact('ana@kestrel.internal, SSN 123-45-6789, key sk-live-99384719283746192837.'),
    '<REDACTED_EMAIL>, SSN <REDACTED_SSN>, key <REDACTED_API_KEY>.',
  );
});
test('every occurrence, not only the first', () => {
  assert.equal(redact('a@x.io and b@y.co'), '<REDACTED_EMAIL> and <REDACTED_EMAIL>');
});
test('ticket numbers and dates are not personal data', () => {
  assert.equal(redact('INC-901 opened 2026-12-23, task-list'), 'INC-901 opened 2026-12-23, task-list');
});
test('a whole address goes, and a short sk- word stays', () => {
  assert.equal(redact('to ana.rahman+news@mail.kestrel.co.uk today'), 'to <REDACTED_EMAIL> today', 'part of an address is still personal data');
  assert.equal(redact('upgrade sk-learn first'), 'upgrade sk-learn first', 'a key has 15 or more characters after sk-');
});
```

```ts solution
function redact(text: string): string {
  return text
    .replace(/\bsk-[A-Za-z0-9-]{15,}/g, '<REDACTED_API_KEY>')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '<REDACTED_SSN>')
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<REDACTED_EMAIL>');
}
```

```ts wrong | Forgets the g flag, so only the first match of each kind goes
function redact(text: string): string {
  return text
    .replace(/\bsk-[A-Za-z0-9-]{15,}/, '<REDACTED_API_KEY>')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/, '<REDACTED_SSN>')
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+/, '<REDACTED_EMAIL>');
}
```

hint: Three patterns, each with the `g` flag. End the email pattern with a dot and letters so that a full stop stays outside.
why: A pattern like this never finds "I am Dr Thorne and I live at 44 Orchard Way". High-risk systems add a named-entity model on top.

## code | forget | Delete from every store, then check
see: mental-model

Write `forget(stores, userId)`. Delete every record owned by `userId` from **every** store. Then look again, and return one receipt per store: `{ store, purged, verified }`, where `purged` is how many of the user's records are gone and `verified` is true only if none is left. A store can refuse deletes, as a replica that is down would. Do not let that stop the others.

```ts setup
interface Row { id: string; owner: string; tenant: string }
interface Store { name: string; rows(): Row[]; remove(id: string): void }
function store(name: string, rows: Row[], broken = false): Store {
  let data = [...rows];
  return {
    name,
    rows: () => [...data],
    remove: (id) => {
      if (broken) throw new Error(name + ' is read-only');
      data = data.filter((r) => r.id !== id);
    },
  };
}
const row = (id: string, owner: string): Row => ({ id, owner, tenant: 'kestrel' });
const world = (brokenCache = false) => [
  store('postgres', [row('p1', 'u1'), row('p2', 'u2')]),
  store('vectors', [row('v1', 'u1'), row('v2', 'u1'), row('v3', 'u2')]),
  store('cache', [row('c1', 'u1'), row('c2', 'u2')], brokenCache),
  store('traces', [row('t1', 'u1')]),
];
```

```ts starter
function forget(stores: Store[], userId: string) {
  const db = stores[0]!;
  const mine = db.rows().filter((r) => r.owner === userId);
  mine.forEach((r) => db.remove(r.id));
  return [{ store: db.name, purged: mine.length, verified: true }];
}
```

```ts tests
test('nothing of u1 is left anywhere', () => {
  const stores = world();
  forget(stores, 'u1');
  assert.deepEqual(stores.flatMap((s) => s.rows()).filter((r) => r.owner === 'u1'), []);
});
test('teammates in the same tenant keep their data', () => {
  const stores = world();
  forget(stores, 'u1');
  assert.deepEqual(stores.flatMap((s) => s.rows()).map((r) => r.id).sort(), ['c2', 'p2', 'v3']);
});
test('each store gets a verified receipt with a count', () => {
  const r = forget(world(), 'u1');
  assert.deepEqual(r.map((x) => [x.store, x.purged, x.verified]), [['postgres', 1, true], ['vectors', 2, true], ['cache', 1, true], ['traces', 1, true]]);
});
test('a store that fails is reported, and the rest are still purged', () => {
  const stores = world(true);
  const r = forget(stores, 'u1');
  const cache = r.find((x) => x.store === 'cache');
  assert.equal(cache?.verified, false);
  assert.equal(cache?.purged, 0);
  assert.equal(stores[3]!.rows().length, 0, 'traces were skipped');
});
test('a store that says nothing and deletes nothing is not verified', () => {
  const silent: Store = { name: 'replica', rows: () => [row('r1', 'u1')], remove: () => {} };
  assert.equal(forget([silent], 'u1')[0]?.verified, false, 'no error is not proof: read the store again');
});
```

```ts solution
function forget(stores: Store[], userId: string) {
  const owned = (s: Store) => s.rows().filter((r) => r.owner === userId);
  return stores.map((s) => {
    const before = owned(s).length;
    try {
      owned(s).forEach((r) => s.remove(r.id));
    } catch {
      // the check below reports what is left
    }
    const left = owned(s).length;
    return { store: s.name, purged: before - left, verified: left === 0 };
  });
}
```

```ts wrong | Reports success without reading the store again
function forget(stores: Store[], userId: string) {
  return stores.map((s) => {
    const mine = s.rows().filter((r) => r.owner === userId);
    try {
      mine.forEach((r) => s.remove(r.id));
    } catch {
      // ignored
    }
    return { store: s.name, purged: mine.length, verified: true };
  });
}
```

```ts wrong | Trusts a delete that raised no error
function forget(stores: Store[], userId: string) {
  return stores.map((s) => {
    let purged = 0;
    let verified = true;
    for (const r of s.rows().filter((x) => x.owner === userId)) {
      try {
        s.remove(r.id);
        purged++;
      } catch {
        verified = false;
      }
    }
    return { store: s.name, purged, verified };
  });
}
```

hint: Count before, delete inside `try`, count again. The receipt comes from the second count.
why: A receipt that is written without reading the store back is a claim, not evidence.

## code | ratio | Screen two approval rates
see: check-yourself

Write `screen(a, b)` for two lists of yes or no decisions on paired inputs that differ only in a demographic marker. Return `{ ratio, flagged }`: the lower approval rate divided by the higher, flagged when it is below 0.8. If neither group has any approval, the ratio is 1.

```ts starter
function screen(a: boolean[], b: boolean[]) {
  const rate = (x: boolean[]) => x.filter(Boolean).length / x.length;
  const ratio = rate(b) / rate(a);
  return { ratio, flagged: ratio < 0.8 };
}
```

```ts tests
const yes = (n: number) => Array.from({ length: 100 }, (_, i) => i < n);
test('92% against 88% passes the screen', () => {
  const r = screen(yes(92), yes(88));
  assert.close(r.ratio, 0.9565, 0.001);
  assert.equal(r.flagged, false);
});
test('the answer does not depend on which group you pass first', () => {
  assert.close(screen(yes(40), yes(60)).ratio, 2 / 3, 1e-9);
  assert.equal(screen(yes(40), yes(60)).flagged, true);
});
test('no approvals at all is not a difference between groups', () => {
  assert.deepEqual(screen(yes(0), yes(0)), { ratio: 1, flagged: false });
});
test('one group with no approvals at all is the worst case', () => {
  assert.deepEqual(screen(yes(0), yes(50)), { ratio: 0, flagged: true });
});
test('exactly 0.8 is not below 0.8', () => {
  assert.equal(screen(yes(100), yes(80)).flagged, false);
});
```

```ts solution
function screen(a: boolean[], b: boolean[]) {
  const rate = (x: boolean[]) => x.filter(Boolean).length / x.length;
  const high = Math.max(rate(a), rate(b));
  const ratio = high === 0 ? 1 : Math.min(rate(a), rate(b)) / high;
  return { ratio, flagged: ratio < 0.8 };
}
```

```ts wrong | Divides the second rate by the first
function screen(a: boolean[], b: boolean[]) {
  const rate = (x: boolean[]) => x.filter(Boolean).length / x.length;
  const ratio = rate(a) === 0 ? 1 : rate(b) / rate(a);
  return { ratio, flagged: ratio < 0.8 };
}
```

```ts wrong | Guards against zero in the wrong place, so total exclusion looks equal
function screen(a: boolean[], b: boolean[]) {
  const rate = (x: boolean[]) => x.filter(Boolean).length / x.length;
  const low = Math.min(rate(a), rate(b));
  const ratio = low === 0 ? 1 : low / Math.max(rate(a), rate(b));
  return { ratio, flagged: ratio < 0.8 };
}
```

hint: Take the minimum over the maximum, and handle a maximum of zero.
why: The 0.8 line is a screening rule of thumb. Falling below it starts an investigation, and passing it does not show that the system is fair. Two groups can have the same rate while single pairs got opposite answers, so the audit in the chapter also counts the pairs whose decision changed.
