---
title: Break a stock file, then stop it breaking
minutes: 35
goal: Reproduce two of the failures of a shared file, fix each one, and ask a real PostgreSQL the questions the file could not answer.
---
Jhuri's stock still lives in one shared file, and on paper nothing is wrong with it. You will lose five packets of tea on purpose, send the same sales to a database, and then find out what "special care" a program must take so that a power cut does not leave half a file behind.

## code | lost-packets | Replay the morning the tea vanished
see: breaks

Write `replay(start, steps)`. The file holds one number, the stock of tea. Each step is one person doing one thing:

- `open`: they copy the number that is in the file **now** onto their own screen.
- `save`: they take their `sold` packets off the number on **their screen**, and write the result to the file. Their screen then shows what they saved.

Return `{ says, should }`: what the file says after the last step, and what it should say if every sale had counted.

```ts setup
type Step =
  | { who: string; does: 'open' }
  | { who: string; does: 'save'; sold: number };
```

```ts starter
function replay(start: number, steps: Step[]): { says: number; should: number } {
  let file = start;
  let should = start;
  const screens = new Map<string, number>(); // what each person sees
  for (const step of steps) {
    // your code
  }
  return { says: file, should };
}
```

```ts tests
test('one person selling 5 of 120 leaves 115', () => {
  assert.deepEqual(replay(120, [{ who: 'A', does: 'open' }, { who: 'A', does: 'save', sold: 5 }]), { says: 115, should: 115 });
});
test('the chapter\'s morning: A sells 5, B sells 2, and the file says 118', () => {
  const steps: Step[] = [
    { who: 'A', does: 'open' }, { who: 'B', does: 'open' },
    { who: 'A', does: 'save', sold: 5 }, { who: 'B', does: 'save', sold: 2 },
  ];
  assert.deepEqual(replay(120, steps), { says: 118, should: 113 }, 'B still sees the 120 from before A saved');
});
test('taking turns loses nothing', () => {
  const steps: Step[] = [
    { who: 'A', does: 'open' }, { who: 'A', does: 'save', sold: 5 },
    { who: 'B', does: 'open' }, { who: 'B', does: 'save', sold: 2 },
  ];
  assert.deepEqual(replay(120, steps), { says: 113, should: 113 });
});
test('a screen left open all day erases everybody else', () => {
  const steps: Step[] = [
    { who: 'A', does: 'open' }, { who: 'B', does: 'open' },
    { who: 'B', does: 'save', sold: 10 }, { who: 'B', does: 'save', sold: 10 },
    { who: 'A', does: 'save', sold: 1 },
  ];
  assert.deepEqual(replay(120, steps), { says: 119, should: 99 });
});
test('after a save, that person sees the number they saved', () => {
  const steps: Step[] = [
    { who: 'A', does: 'open' }, { who: 'A', does: 'save', sold: 5 }, { who: 'A', does: 'save', sold: 5 },
  ];
  assert.deepEqual(replay(120, steps), { says: 110, should: 110 });
});
```

```ts solution
function replay(start: number, steps: Step[]): { says: number; should: number } {
  let file = start;
  let should = start;
  const screens = new Map<string, number>();
  for (const step of steps) {
    if (step.does === 'open') {
      screens.set(step.who, file);
    } else {
      file = (screens.get(step.who) ?? file) - step.sold;
      screens.set(step.who, file);
      should -= step.sold;
    }
  }
  return { says: file, should };
}
```

```ts wrong | Takes the sale off the file's current number, which is what a database does and a file cannot
function replay(start: number, steps: Step[]): { says: number; should: number } {
  let file = start;
  for (const step of steps) if (step.does === 'save') file -= step.sold;
  return { says: file, should: file };
}
```

```ts wrong | Keeps one screen for everybody
function replay(start: number, steps: Step[]): { says: number; should: number } {
  let file = start;
  let should = start;
  let screen = start;
  for (const step of steps) {
    if (step.does === 'open') screen = file;
    else { file = screen - step.sold; screen = file; should -= step.sold; }
  }
  return { says: file, should };
}
```

hint: `open` is one line: remember the file's current number under that person's name.
hint: On `save`, start from `screens.get(step.who)`, not from `file`. That one difference is the whole bug.
why: Nobody made a mistake and no error appeared, yet stock went missing. This is called a lost update, and it happens in every system where people save a finished number instead of the change they made.

## sql | send-the-change | Send the change, not the number
see: promise

Here are the same two sales, moved to PostgreSQL by somebody who kept the file's habit: each statement writes the number that person worked out on their own screen. Rewrite both statements so that they say what was sold (5, then 2) and let the database do the arithmetic. The tea is product 9.

```sql starter
UPDATE products SET stock = 115 WHERE id = 9; -- Staff A sold 5
UPDATE products SET stock = 118 WHERE id = 9; -- Staff B sold 2
```

```sql solution
UPDATE products SET stock = stock - 5 WHERE id = 9;
UPDATE products SET stock = stock - 2 WHERE id = 9;
```

```sql variant
UPDATE products SET stock = 300 WHERE id = 9;
```

```sql verify
-- The tea's stock after both sales
SELECT name, stock FROM products WHERE id = 9;
-- Every other product is untouched
SELECT id, stock FROM products WHERE id <> 9 ORDER BY id;
```

```sql wrong | Writes the right number for today, which is wrong as soon as the stock is anything but 120
UPDATE products SET stock = 113 WHERE id = 9;
```

```sql wrong | Adds the packets instead of taking them away
UPDATE products SET stock = stock + 5 WHERE id = 9;
UPDATE products SET stock = stock + 2 WHERE id = 9;
```

hint: On the right of the `=`, the name `stock` means the value the row holds at that moment.
hint: The second check runs with 300 packets on the shelf. A copied number cannot pass it.
why: Moving to a database does not cure a lost update by itself. A program that reads 120, subtracts in its own code and writes back 118 has rebuilt the shared file on top of PostgreSQL.

## code | power-cut | Survive a power cut in the middle of a save
see: breaks

The disk below writes one character at a time, and the power can fail between any two of them. Write `save(disk, path, text)` so that whoever reads `path` after the power comes back finds the **whole old text** or the **whole new text**, and never a mix or nothing at all. If `save` returns normally, the new text must be there.

The disk has two operations you need. `disk.write(path, text)` replaces a file from the top. `disk.rename(from, to)` gives a file a new name and replaces any file that already had it. A rename is a single step: it has happened or it has not.

```ts setup
class PowerCut extends Error {}
class Disk {
  files = new Map<string, string>();
  stepsLeft = Infinity; // the power fails when this reaches 0
  private spend() { if (this.stepsLeft <= 0) throw new PowerCut('the power went out'); this.stepsLeft -= 1; }
  read(path: string): string | undefined { return this.files.get(path); }
  write(path: string, text: string) {
    const old = this.files.get(path) ?? '';
    for (let i = 0; i < text.length; i += 1) {
      this.spend();
      this.files.set(path, text.slice(0, i + 1) + old.slice(i + 1)); // new so far, old after it
    }
    this.files.set(path, text);
  }
  rename(from: string, to: string) {
    const text = this.files.get(from);
    if (text === undefined) throw new Error(`rename: there is no file "${from}"`);
    this.spend();
    this.files.delete(from);
    this.files.set(to, text);
  }
  remove(path: string) { this.spend(); this.files.delete(path); }
}
```

```ts starter
function save(disk: Disk, path: string, text: string): void {
  disk.write(path, text);
}
```

```ts tests
const OLD = 'tea,120\noil,75\n';
const NEW = 'tea,113\noil,74\nlamp,22\n';
function saveWithPowerFor(steps: number, disk = new Disk()) {
  disk.files.set('stock.csv', OLD);
  disk.stepsLeft = steps;
  let finished = true;
  try { save(disk, 'stock.csv', NEW); } catch (e) { if (!(e instanceof PowerCut)) throw e; finished = false; }
  disk.stepsLeft = Infinity;
  return { disk, finished, text: disk.read('stock.csv') };
}
test('a normal save puts the new text in place', () => {
  assert.equal(saveWithPowerFor(Infinity).text, NEW);
});
test('wherever the power fails, the file is all old or all new', () => {
  for (let steps = 0; steps <= NEW.length * 3; steps += 1) {
    const { text } = saveWithPowerFor(steps);
    assert.ok(text === OLD || text === NEW, `the power failed after ${steps} steps, and stock.csv now holds ${JSON.stringify(text ?? 'nothing: the file is gone')}`);
  }
});
test('a save that finished is still there after a restart', () => {
  for (let steps = 0; steps <= NEW.length * 3; steps += 1) {
    const { text, finished } = saveWithPowerFor(steps);
    if (finished) assert.equal(text, NEW, `save returned normally after ${steps} steps, so the new text must be there`);
  }
});
test('the next save works, even with leftovers from the interrupted one', () => {
  const { disk } = saveWithPowerFor(9);
  save(disk, 'stock.csv', 'tea,1\n');
  assert.equal(disk.read('stock.csv'), 'tea,1\n');
});
```

```ts solution
function save(disk: Disk, path: string, text: string): void {
  const draft = `${path}.new`;
  disk.write(draft, text);  // if the power fails here, the real file has not been touched
  disk.rename(draft, path); // one step: old before it, new after it
}
```

```ts wrong | Deletes the old file first, so there is a moment with no file at all
function save(disk: Disk, path: string, text: string): void {
  const draft = `${path}.new`;
  disk.write(draft, text);
  disk.remove(path);
  disk.rename(draft, path);
}
```

```ts wrong | Keeps a backup and then still writes over the real file character by character
function save(disk: Disk, path: string, text: string): void {
  disk.write(`${path}.bak`, disk.read(path) ?? '');
  disk.write(path, text);
}
```

hint: While the real file is being rewritten it is in danger. Which other file could you write to instead?
hint: Do all the slow work under a second name, and make the last thing you do a single step.
why: Real programs also have to ask the operating system to flush the draft to the disk before the rename, and this trick covers only one file at a time. A database gives you the same promise for many changes to many tables at once, which is why few teams write their own storage.

## sql | broken-rows | Ask a question nobody planned
see: rules

The old sheet was imported as it was, into a table called `sheet` with the columns `line`, `item`, `price` and `stock`. It has no rules. Jhuri's real tables refuse a price that is not above 0 and a stock below 0.

List `line` and `item` for every row the real table would refuse, sorted by `line`.

ordered: yes

```sql before
CREATE TABLE sheet (line integer, item text, price integer, stock integer);
INSERT INTO sheet VALUES
  (1, 'Pocket Wi-Fi router', 3200, 14), (2, 'Wireless earbuds', -1800, 25), (3, 'Smartphone 128 GB', 21500, 6),
  (4, 'Sylhet black tea 400 g', 380, -7), (5, 'Steel frying pan 26 cm', 1250, 0), (6, 'Handloom saree', 4200, 1);
```

```sql starter
SELECT line, item
FROM sheet
WHERE stock < 2
ORDER BY line;
```

```sql solution
SELECT line, item
FROM sheet
WHERE price <= 0 OR stock < 0
ORDER BY line;
```

```sql variant
INSERT INTO sheet VALUES (7, 'Mustard oil 1 L', 0, 75), (8, 'Silk scarf', -900, -1), (9, 'Desk lamp, LED', 1100, 22);
```

```sql wrong | Uses AND, which finds only rows that break both rules
SELECT line, item
FROM sheet
WHERE price <= 0 AND stock < 0
ORDER BY line;
```

```sql wrong | Lets a price of 0 through, and it must be above 0
SELECT line, item
FROM sheet
WHERE price < 0 OR stock < 0
ORDER BY line;
```

```sql wrong | Refuses a product that is out of stock, which is allowed
SELECT line, item
FROM sheet
WHERE price <= 0 OR stock <= 0
ORDER BY line;
```

hint: A row is refused when it breaks one rule **or** the other.
hint: Read the rules again at the edges. Is a price of 0 allowed? Is a stock of 0?
why: You found the bad rows because you went looking. With the rules declared on the table, each one would have been refused when it was typed, with a message to the person who typed it. That is the difference between cleaning data and never having to.

## sort | which-kind | Match the job to the kind of database
see: kinds

Jhuri has grown, and seven jobs are waiting for a home. Put each one with the family whose shape fits it best. "Relational" is the default: move a job away from it only when another family's shape matches the job exactly.

item: Payments, each of which must belong to an order that exists || Relational || Links between tables and strict rules are what a relational database enforces for you.
item: Whatever finance asks next: revenue by month, by city, by category || Relational || Questions nobody has planned are answered by a query language over connected tables.
item: Shopping carts, read by customer id on every page view and gone after a week || Key-value || One key, one value, and expiry built in.
item: Login sessions looked up by their token || Key-value || Always the same question, by one key, and losing one only means signing in again.
item: Catalog entries where a saree has a fabric and a length, and a router has bands and a battery || Document || Each record carries its own fields, and one page reads one whole record.
item: A supplier's product sheets, each a nested record of a different shape, stored and shown whole || Document || A self-contained nested record that is read and written as one thing.
item: Who referred whom, followed many steps deep through millions of people || Graph || Following long chains of links is the one job graph databases are built around.

why: Every one of these could be forced into any family. The question to ask is what the job would need you to build yourself: rules, expiry, varying fields or long walks along links.
