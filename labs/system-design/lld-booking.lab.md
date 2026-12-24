---
title: Claim seats and survive the payment
minutes: 40
goal: Write the conditional update that holds seats, make checkout retry safely when the provider call fails, add a rule to seat choice, and price a longer hold.
---
The booking core is in review. A cinema with several servers wants it on a database, support has a customer whose checkout is stuck after a network error, and the manager wants two changes.

## sql | hold | Hold three seats in one statement
see: double

Write the `UPDATE` that gives hold `H9` the seats C5, C6 and C7 of show `S1` until `17:20`. The time now is `17:10`. Change a seat only if it is free now: available, or held by a hold that has ended (`held_until` at or before now). Booked seats and live holds stay as they are. The caller counts the changed rows and rolls back if there are fewer than three.

```sql before
CREATE TABLE show_seats (show_id text, seat_id text, status text NOT NULL, hold_id text, held_until time, PRIMARY KEY (show_id, seat_id));
INSERT INTO show_seats VALUES
 ('S1','C3','held','H0','17:00'), ('S1','C4','available',NULL,NULL), ('S1','C5','available',NULL,NULL), ('S1','C6','held','H1','17:10'), ('S1','C7','held','H2','17:15'),
 ('S2','C5','available',NULL,NULL), ('S2','C6','available',NULL,NULL), ('S2','C7','available',NULL,NULL);
```

```sql starter
UPDATE show_seats SET status = 'held', hold_id = 'H9', held_until = '17:20'
```

```sql solution
UPDATE show_seats SET status = 'held', hold_id = 'H9', held_until = '17:20'
WHERE show_id = 'S1' AND seat_id IN ('C5', 'C6', 'C7')
  AND (status = 'available' OR (status = 'held' AND held_until <= '17:10'));
```

```sql verify
-- every seat after your statement
SELECT show_id, seat_id, status, hold_id, held_until FROM show_seats ORDER BY show_id, seat_id;
```

```sql variant
UPDATE show_seats SET status = 'booked', hold_id = NULL, held_until = NULL WHERE show_id = 'S1' AND seat_id = 'C5';
```

```sql wrong | Takes only available seats, so a lapsed hold blocks its seats for ever
UPDATE show_seats SET status = 'held', hold_id = 'H9', held_until = '17:20'
WHERE show_id = 'S1' AND seat_id IN ('C5', 'C6', 'C7') AND status = 'available';
```

```sql wrong | Leaves out the brackets, so every lapsed hold is taken too
UPDATE show_seats SET status = 'held', hold_id = 'H9', held_until = '17:20'
WHERE show_id = 'S1' AND seat_id IN ('C5', 'C6', 'C7')
  AND status = 'available' OR status = 'held' AND held_until <= '17:10';
```
```sql wrong | Writes without checking, so it takes seats other customers hold
UPDATE show_seats SET status = 'held', hold_id = 'H9', held_until = '17:20'
WHERE show_id = 'S1' AND seat_id IN ('C5', 'C6', 'C7');
```

hint: The `WHERE` clause is the check. It needs the show, the three seats and the condition for "free now".
hint: Put brackets around the `OR`, or it escapes the other conditions.
why: Check and write happen in one statement where the data lives, so no other server can get between them. Here C7 is still held, so fewer than three rows change and the transaction is rolled back.

## code | retry | A checkout that can be tried again
see: late

`checkout` must charge once however many times it is called with one key, and share the answer. But if the call to the provider **throws**, nothing is known: the next call with the same key has to ask the provider again, with the same key.

`charge(key)` resolves to `'approved'` or `'declined'`, or rejects. Make `makeCheckout(charge)` return such a `checkout(key)`.

```ts setup
type Charge = (key: string) => Promise<'approved' | 'declined'>;
```

```ts starter
function makeCheckout(charge: Charge): Charge {
  const attempts = new Map<string, ReturnType<Charge>>();
  return (key) => {
    const known = attempts.get(key);
    if (known) return known;
    const attempt = charge(key);
    attempts.set(key, attempt);
    return attempt;
  };
}
```

```ts tests
const provider = (answers: ('approved' | 'declined' | 'timeout')[]) => {
  const keys: string[] = [];
  const charge: Charge = async (key) => {
    const a = answers[keys.push(key) - 1] ?? 'approved';
    await Promise.resolve();
    if (a === 'timeout') throw new Error('network timeout');
    return a;
  };
  return { keys, charge };
};
test('three clicks while the payment runs make one call', async () => {
  const p = provider([]);
  const checkout = makeCheckout(p.charge);
  assert.deepEqual(await Promise.all([checkout('k1'), checkout('k1'), checkout('k1')]), ['approved', 'approved', 'approved']);
  assert.equal(await checkout('k1'), 'approved');
  assert.deepEqual(p.keys, ['k1']);
});
test('each key is its own checkout', async () => {
  const p = provider(['approved', 'declined']);
  const checkout = makeCheckout(p.charge);
  assert.equal(await checkout('k1'), 'approved');
  assert.equal(await checkout('k2'), 'declined');
  assert.deepEqual(p.keys, ['k1', 'k2']);
});
test('a declined answer is an answer: it is kept', async () => {
  const p = provider(['declined']);
  const checkout = makeCheckout(p.charge);
  assert.equal(await checkout('k1'), 'declined');
  assert.equal(await checkout('k1'), 'declined');
  assert.equal(p.keys.length, 1);
});
test('after a timeout, the caller sees the error and a retry asks again with the same key', async () => {
  const p = provider(['timeout']);
  const checkout = makeCheckout(p.charge);
  await assert.rejects(checkout('k1'), /timeout/);
  assert.equal(await checkout('k1'), 'approved');
  assert.equal(await checkout('k1'), 'approved');
  assert.deepEqual(p.keys, ['k1', 'k1']);
});
test('two waiting callers both see the failure, from one call', async () => {
  const p = provider(['timeout']);
  const checkout = makeCheckout(p.charge);
  const both = [checkout('k1'), checkout('k1')];
  for (const one of both) await assert.rejects(one, /timeout/);
  assert.equal(p.keys.length, 1);
});
```

```ts solution
function makeCheckout(charge: Charge): Charge {
  const attempts = new Map<string, ReturnType<Charge>>();
  return (key) => {
    const known = attempts.get(key);
    if (known) return known;
    const attempt = charge(key).catch((error: unknown) => {
      attempts.delete(key);
      throw error;
    });
    attempts.set(key, attempt);
    return attempt;
  };
}
```

```ts wrong | Remembers only finished answers, so clicks during the payment charge again
function makeCheckout(charge: Charge): Charge {
  const done = new Map<string, 'approved' | 'declined'>();
  return async (key) => {
    const known = done.get(key);
    if (known) return known;
    const answer = await charge(key);
    done.set(key, answer);
    return answer;
  };
}
```
```ts wrong | Remembers one attempt for everyone, whatever the key
function makeCheckout(charge: Charge): Charge {
  let attempt: ReturnType<Charge> | undefined;
  return (key) => {
    attempt ??= charge(key).catch((error: unknown) => {
      attempt = undefined;
      throw error;
    });
    return attempt;
  };
}
```

hint: Keep remembering the promise as soon as the call starts. Add what happens when it rejects.
hint: In a `catch`, forget the key and throw the error again.
why: A timeout does not say whether the money was taken. Asking again with the same key lets the provider recognize the charge instead of making a second one.

## code | no-gap | Leave no single empty seat
see: extend

The new rule: an order may not leave a lonely free seat. `row` is one row, `true` where a seat is taken. Write `leavesGap(row, first, count)` for an order of `count` free seats starting at index `first`: return `true` if the order would create a single free seat with a taken seat or the end of the row on both sides. A lonely seat that was there before does not count.

```ts starter
function leavesGap(row: boolean[], first: number, count: number): boolean {
  return false;
}
```

```ts tests
const row = (s: string) => [...s].map((c) => c === 'x');
test('one seat left at the end of the row is a gap', () => {
  assert.equal(leavesGap(row('......'), 1, 2), true);
  assert.equal(leavesGap(row('......'), 3, 2), true);
});
test('one seat left next to a taken seat is a gap', () => {
  assert.equal(leavesGap(row('x.....'), 2, 2), true);
  assert.equal(leavesGap(row('.....x'), 2, 2), true);
});
test('flush with a neighbor, or leaving two or more, is fine', () => {
  assert.equal(leavesGap(row('......'), 0, 2), false);
  assert.equal(leavesGap(row('......'), 2, 2), false);
  assert.equal(leavesGap(row('x.....'), 1, 3), false);
  assert.equal(leavesGap(row('...'), 0, 3), false);
});
test('a lonely seat that was already there does not block the order', () => {
  assert.equal(leavesGap(row('.x....'), 2, 2), false);
  assert.equal(leavesGap(row('....x.'), 0, 2), false);
});
```

```ts solution
function leavesGap(row: boolean[], first: number, count: number): boolean {
  const taken = (i: number) => i < 0 || i >= row.length || row[i];
  const left = !taken(first - 1) && taken(first - 2);
  const right = !taken(first + count) && taken(first + count + 1);
  return left || right;
}
```

```ts wrong | Forgets that the end of the row closes a gap
function leavesGap(row: boolean[], first: number, count: number): boolean {
  const left = row[first - 1] === false && row[first - 2] === true;
  const right = row[first + count] === false && row[first + count + 1] === true;
  return left || right;
}
```

```ts wrong | Rejects the order for any lonely seat in the row
function leavesGap(row: boolean[], first: number, count: number): boolean {
  const after = row.map((t, i) => t || (i >= first && i < first + count));
  return after.some((t, i) => !t && (after[i - 1] ?? true) && (after[i + 1] ?? true));
}
```

hint: Only the seats just left and just right of the order can become lonely because of it.
hint: Treat a position outside the row as taken.
why: The rule belongs to seat selection, before the hold. The show's claim is unchanged: it takes the seats it is given or none.

## number | hold-cost | Price a longer hold
see: hold-time

A larger cinema takes 900 holds an hour. 20% are abandoned, each hold has 2 seats, and the manager wants holds to last 15 minutes instead of 5.

field: Seats held by people who left, with 5-minute holds || 30 || 0 || seats
field: The same with 15-minute holds || 90 || 0 || seats

hint: Holds an hour ÷ 60 × share abandoned × seats a hold × minutes a hold lasts.
why: Little's law makes the cost proportional to the hold time. It prices a long hold but not a short one, which loses customers who are still paying.
