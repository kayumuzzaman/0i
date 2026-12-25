---
title: Build the inside of a keyboard
minutes: 40
goal: Take one press of Enter from a bouncing switch to the eight bytes that a computer reads over USB, and guess the address before the typing is finished.
---
Before the computer hears about Enter, a small chip has scanned a grid of switches, waited for the noise to settle and packed a number. You will write that chip's work, one step at a time. First comes the letter g, because the browser starts to work long before Enter.

## code | suggest | Guess the address from one letter
see: s01

Write `suggest(typed, sources, isPrivate)`. It returns the lines of the dropdown under the address bar, at most four of them, best first.

- A line fits when it starts with what was typed. Upper and lower case do not matter.
- Search history comes first, the address with the most visits at the top. Then bookmarks, then open tabs, then popular searches, each in the order given.
- The same text never appears twice.
- In a private window, popular searches are left out. Asking for them would send every keystroke to the search engine.

If nothing was typed, there are no suggestions.

```ts setup
interface Sources {
  history: { text: string; visits: number }[];
  bookmarks: string[];
  tabs: string[];
  popular: string[];
}
```

```ts starter
function suggest(typed: string, sources: Sources, isPrivate = false): string[] {
  return sources.history.map((h) => h.text);
}
```

```ts tests
const sources: Sources = {
  history: [{ text: 'gitlab.com', visits: 3 }, { text: 'google.com', visits: 210 }, { text: 'nginx.org', visits: 40 }],
  bookmarks: ['github.com', 'google.com', 'web.dev'],
  tabs: ['gmail.com'],
  popular: ['gold price today', 'games'],
};
test('g gives the most visited address first, and stops at four lines', () => {
  assert.deepEqual(suggest('g', sources), ['google.com', 'gitlab.com', 'github.com', 'gmail.com']);
});
test('two more letters narrow the list', () => {
  assert.deepEqual(suggest('go', sources), ['google.com', 'gold price today']);
  assert.deepEqual(suggest('gol', sources), ['gold price today']);
});
test('capital letters find the same lines', () => {
  assert.deepEqual(suggest('GM', sources), ['gmail.com']);
});
test('capital letters in the stored line do not hide it either', () => {
  assert.deepEqual(suggest('goo', { ...sources, tabs: ['Google Maps'] }), ['google.com', 'Google Maps']);
});
test('a private window does not ask the search engine', () => {
  assert.deepEqual(suggest('go', sources, true), ['google.com']);
});
test('a private window still uses the lists on your own machine', () => {
  assert.deepEqual(suggest('gitl', sources, true), ['gitlab.com'], 'only your history knows this address, and asking it tells nobody');
});
test('a line must start with the typed text, and an empty bar suggests nothing', () => {
  assert.deepEqual(suggest('oogle', sources), []);
  assert.deepEqual(suggest('', sources), []);
});
test('the browser\'s own history is not reordered', () => {
  suggest('g', sources);
  assert.equal(sources.history[0].text, 'gitlab.com', 'sort() changes the array it is called on; sort a copy');
});
```

```ts solution
function suggest(typed: string, sources: Sources, isPrivate = false): string[] {
  if (!typed) return [];
  const history = [...sources.history].sort((a, b) => b.visits - a.visits).map((h) => h.text);
  const all = [...history, ...sources.bookmarks, ...sources.tabs, ...(isPrivate ? [] : sources.popular)];
  const start = typed.toLowerCase();
  const fits = all.filter((text) => text.toLowerCase().startsWith(start));
  return [...new Set(fits)].slice(0, 4);
}
```

```ts wrong | Cuts to four lines before it removes the repeats
function suggest(typed: string, sources: Sources, isPrivate = false): string[] {
  if (!typed) return [];
  const history = [...sources.history].sort((a, b) => b.visits - a.visits).map((h) => h.text);
  const all = [...history, ...sources.bookmarks, ...sources.tabs, ...(isPrivate ? [] : sources.popular)];
  return [...new Set(all.filter((text) => text.toLowerCase().startsWith(typed.toLowerCase())).slice(0, 4))];
}
```

```ts wrong | Sends the keystrokes of a private window to the search engine
function suggest(typed: string, sources: Sources, isPrivate = false): string[] {
  if (!typed) return [];
  const history = [...sources.history].sort((a, b) => b.visits - a.visits).map((h) => h.text);
  const all = [...history, ...sources.bookmarks, ...sources.tabs, ...sources.popular];
  return [...new Set(all.filter((text) => text.toLowerCase().startsWith(typed.toLowerCase())))].slice(0, 4);
}
```

```ts wrong | Hides the history in a private window as well, which protects nobody
function suggest(typed: string, sources: Sources, isPrivate = false): string[] {
  if (!typed) return [];
  const history = [...sources.history].sort((a, b) => b.visits - a.visits).map((h) => h.text);
  const lines = isPrivate ? [...sources.bookmarks, ...sources.tabs] : [...history, ...sources.bookmarks, ...sources.tabs, ...sources.popular];
  return [...new Set(lines.filter((l) => l.toLowerCase().startsWith(typed.toLowerCase())))].slice(0, 4);
}
```

hint: Put the four lists into one array in the right order, then filter it. The order takes care of itself.
hint: A `Set` keeps the first of two equal texts. Remove repeats first, cut to four last.
why: All of this runs again on every key press, which is why a slow address bar is felt at once. It is also why the bar is a privacy question: the lists on your own machine cost nothing to ask, and the popular ones tell somebody else what you are typing.

## code | debounce | Turn a noisy switch into one press
see: s02

Two pieces of metal bounce when they meet. For a few milliseconds the contact opens and closes many times. The chip reads the switch once per millisecond and gets `1` for closed and `0` for open.

Write `presses(samples, settle)`. It returns the list of changes the chip believes, each as `{ at, down }`. The key starts up. A change counts only when the new value has been read `settle` times in a row, and `at` is the index of the sample that completed the run.

```ts setup
interface Change { at: number; down: boolean }
const read = (picture: string): number[] => [...picture].filter((c) => c !== ' ').map(Number);
```

```ts starter
function presses(samples: number[], settle: number): Change[] {
  const changes: Change[] = [];
  let down = false;
  samples.forEach((value, at) => {
    if ((value === 1) !== down) {
      down = value === 1;
      changes.push({ at, down });
    }
  });
  return changes;
}
```

```ts tests
test('one bouncing press of Enter is one press and one release', () => {
  const samples = read('000 101101 11111111 010100 0000000');
  const changes = presses(samples, 5);
  assert.deepEqual(changes.map((c) => c.down), [true, false], 'the computer sees one Enter for each true in this list');
});
test('the press counts from the fifth equal reading in a row', () => {
  assert.deepEqual(presses(read('00 11111 111'), 5), [{ at: 6, down: true }]);
});
test('a spark shorter than the settle time is not a press', () => {
  assert.deepEqual(presses(read('000 1111 00000000 11 00000'), 5), []);
});
test('a reading that jumps back starts the count again', () => {
  assert.deepEqual(presses(read('1111 0 1111 0 11111'), 5), [{ at: 14, down: true }], 'eleven readings of 1, but five in a row only at the end');
});
test('a release needs to settle too, and a held key stays one press', () => {
  assert.deepEqual(presses(read('111 1111 00 11111 000 1'), 3), [{ at: 2, down: true }, { at: 16, down: false }]);
});
```

```ts solution
function presses(samples: number[], settle: number): Change[] {
  const changes: Change[] = [];
  let down = false;
  let run = 0;
  samples.forEach((value, at) => {
    run = (value === 1) !== down ? run + 1 : 0;
    if (run >= settle) {
      down = !down;
      run = 0;
      changes.push({ at, down });
    }
  });
  return changes;
}
```

```ts wrong | Counts readings of the new value without starting again when it jumps back
function presses(samples: number[], settle: number): Change[] {
  const changes: Change[] = [];
  let down = false;
  let run = 0;
  samples.forEach((value, at) => {
    if ((value === 1) !== down) run += 1;
    if (run >= settle) { down = !down; run = 0; changes.push({ at, down }); }
  });
  return changes;
}
```

```ts wrong | Believes the first contact and then ignores the switch for a while, so a spark becomes an Enter
function presses(samples: number[], settle: number): Change[] {
  const changes: Change[] = [];
  let down = false;
  let ignore = 0;
  samples.forEach((value, at) => {
    if (ignore > 0) { ignore -= 1; return; }
    if ((value === 1) !== down) { down = value === 1; ignore = settle; changes.push({ at, down }); }
  });
  return changes;
}
```

hint: Keep one counter: how many readings in a row disagree with what you currently believe.
hint: A reading that agrees with the current state sets the counter back to 0.
why: Without this step one press of Enter would arrive as three or four. The price is delay: with five readings, every key is reported a few milliseconds after it really closed. Some gaming keyboards do the opposite: they report the first contact at once and then ignore the switch for a while. That is faster, and it turns a spark into a key press.

## code | matrix | Scan a grid that can lie
see: s02

A keyboard does not have one wire per key. Keys sit where rows and columns of a grid cross, so 16 keys need 8 wires. The chip puts power on one row at a time and reads which columns carry it.

This cheap grid has no diodes, so current also flows backwards through pressed keys. Press three corners of a rectangle and the fourth corner looks pressed as well. That false key is called a ghost.

Write `scan(grid)`. It returns the names of the pressed keys, row by row and left to right. If the reading contains a full rectangle (two rows that share two or more columns), nobody can tell which corner is false, so return `null` and let the computer keep what it had.

`grid.power(row)` returns an array with `true` for every column that carries power.

```ts setup
const KEYS = [
  ['Q', 'W', 'E', 'R'],
  ['A', 'S', 'D', 'F'],
  ['Z', 'X', 'C', 'V'],
  ['Shift', 'Space', 'G', 'Enter'],
];
class Grid {
  private down: Set<string>;
  constructor(...keys: string[]) { this.down = new Set(keys); }
  power(row: number): boolean[] {
    // Current spreads through every closed switch, in both directions.
    const rows = new Set([row]);
    const columns = new Set<number>();
    for (let grew = true; grew;) {
      grew = false;
      KEYS.forEach((names, r) => names.forEach((name, c) => {
        if (!this.down.has(name) || rows.has(r) === columns.has(c)) return;
        rows.add(r); columns.add(c); grew = true;
      }));
    }
    return KEYS[0].map((_, c) => columns.has(c));
  }
}
```

```ts starter
function scan(grid: Grid): string[] | null {
  const pressed: string[] = [];
  // Power each row, collect the names, then look for a rectangle.
  return pressed;
}
```

```ts tests
test('nothing pressed, nothing reported', () => { assert.deepEqual(scan(new Grid()), []); });
test('Enter alone is found where row 3 meets column 3', () => { assert.deepEqual(scan(new Grid('Enter')), ['Enter']); });
test('ordinary combinations come out complete', () => {
  assert.deepEqual(scan(new Grid('Shift', 'G')), ['Shift', 'G']);
  assert.deepEqual(scan(new Grid('Q', 'S', 'C')), ['Q', 'S', 'C']);
});
test('two keys in one row and one below them are not a rectangle', () => {
  assert.deepEqual(scan(new Grid('Q', 'W', 'C')), ['Q', 'W', 'C']);
});
test('two keys in one column are not a rectangle', () => {
  assert.deepEqual(scan(new Grid('Q', 'A')), ['Q', 'A'], 'one shared column is normal, only two shared columns make a rectangle');
});
test('four keys without a rectangle are reported as well', () => {
  assert.deepEqual(scan(new Grid('Q', 'S', 'C', 'Enter')), ['Q', 'S', 'C', 'Enter']);
  assert.deepEqual(scan(new Grid('A', 'S', 'D', 'F')), ['A', 'S', 'D', 'F']);
});
test('Q, W and A make S look pressed, so the scan is refused', () => {
  assert.equal(scan(new Grid('Q', 'W', 'A')), null, 'S was never touched. Compare the columns of every two rows');
});
test('the rectangle is found when its rows are far apart', () => {
  assert.equal(scan(new Grid('W', 'R', 'Space')), null, 'rows 0 and 3 share columns 1 and 3, and Enter was never touched');
});
```

```ts solution
function scan(grid: Grid): string[] | null {
  const rows = KEYS.map((_, r) => grid.power(r));
  for (let a = 0; a < rows.length; a += 1) {
    for (let b = a + 1; b < rows.length; b += 1) {
      const shared = rows[a].filter((on, c) => on && rows[b][c]).length;
      if (shared >= 2) return null;
    }
  }
  return KEYS.flatMap((names, r) => names.filter((_, c) => rows[r][c]));
}
```

```ts wrong | Reports the ghost as a real key
function scan(grid: Grid): string[] | null {
  return KEYS.flatMap((names, r) => { const on = grid.power(r); return names.filter((_, c) => on[c]); });
}
```

```ts wrong | Compares only neighboring rows
function scan(grid: Grid): string[] | null {
  const rows = KEYS.map((_, r) => grid.power(r));
  for (let r = 1; r < rows.length; r += 1) {
    if (rows[r].filter((on, c) => on && rows[r - 1][c]).length >= 2) return null;
  }
  return KEYS.flatMap((names, r) => names.filter((_, c) => rows[r][c]));
}
```

```ts wrong | Refuses rows that share a single column, so Q and A together are a dead key
function scan(grid: Grid): string[] | null {
  const seen = KEYS.map((_, row) => grid.power(row));
  for (let a = 0; a < seen.length; a += 1) for (let b = a + 1; b < seen.length; b += 1) if (seen[a].some((on, c) => on && seen[b][c])) return null;
  return KEYS.flatMap((names, r) => names.filter((_, c) => seen[r][c]));
}
```

hint: First store all four readings. The rectangle check needs to compare rows, so it cannot run while you are still scanning.
hint: Two rows form a rectangle when at least two columns are on in both of them.
why: In the last check, W, R and Space would have typed an Enter that nobody pressed. Cheap keyboards refuse the reading, which feels like a dead key when you hold three at once. Better ones put a diode behind every switch, so current cannot flow backwards and no rectangle can form.

## code | report | Pack the eight bytes
see: s02

A simple USB keyboard answers each poll with eight bytes. Write `report(usages)`, which takes the HID usage numbers of all pressed keys and returns them.

- Byte 0 holds the eight modifier keys (Ctrl, Shift, Alt and so on), one bit each. They have the usages `0xE0` to `0xE7`: `0xE0` is bit 0 and `0xE7` is bit 7.
- Byte 1 is always 0.
- Bytes 2 to 7 hold up to six other keys in the order given, and 0 where there is no key.
- With more than six other keys, all six of those bytes are `0x01`, which means "too many". The modifiers are still reported.

```ts setup
const ENTER = 0x28; const G = 0x0a; const LEFT_SHIFT = 0xe1; const RIGHT_ALT = 0xe6;
```

```ts starter
function report(usages: number[]): Uint8Array {
  const bytes = new Uint8Array(8);
  bytes[2] = usages[0] ?? 0;
  return bytes;
}
```

```ts tests
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ');
test('Enter alone is 28 in the first key byte', () => {
  assert.equal(hex(report([ENTER])), '00 00 28 00 00 00 00 00');
});
test('no key pressed is eight zero bytes: that is how a release is sent', () => {
  assert.equal(hex(report([])), '00 00 00 00 00 00 00 00');
});
test('modifiers become bits, not keys', () => {
  assert.equal(hex(report([LEFT_SHIFT, G])), '02 00 0a 00 00 00 00 00', 'left Shift is 0xE1, so bit 1, so the value 2');
  assert.equal(hex(report([G, RIGHT_ALT, LEFT_SHIFT])), '42 00 0a 00 00 00 00 00', 'bits 6 and 1 together');
});
test('six keys fit', () => {
  assert.equal(hex(report([4, 5, 6, 7, 8, 9, 0xe0])), '01 00 04 05 06 07 08 09');
});
test('seven keys report "too many" and keep the modifiers', () => {
  assert.equal(hex(report([4, 5, 6, 7, 8, 9, 10, LEFT_SHIFT])), '02 00 01 01 01 01 01 01');
});
test('0xE7 is the last modifier, and what lies outside the range is an ordinary key', () => {
  assert.equal(hex(report([0xe7])), '80 00 00 00 00 00 00 00');
  assert.equal(hex(report([0xe8])), '00 00 e8 00 00 00 00 00');
});
```

```ts solution
function report(usages: number[]): Uint8Array {
  const bytes = new Uint8Array(8);
  const keys: number[] = [];
  for (const usage of usages) {
    if (usage >= 0xe0 && usage <= 0xe7) bytes[0] |= 1 << (usage - 0xe0);
    else keys.push(usage);
  }
  if (keys.length > 6) bytes.fill(0x01, 2);
  else bytes.set(keys, 2);
  return bytes;
}
```

```ts wrong | Drops the seventh key without a word, so the computer believes six
function report(usages: number[]): Uint8Array {
  const bytes = new Uint8Array(8);
  const keys = usages.filter((u) => u < 0xe0);
  for (const u of usages) if (u >= 0xe0) bytes[0] |= 1 << (u - 0xe0);
  bytes.set(keys.slice(0, 6), 2);
  return bytes;
}
```

```ts wrong | Overwrites one modifier with the next
function report(usages: number[]): Uint8Array {
  const bytes = new Uint8Array(8);
  const keys = usages.filter((u) => u < 0xe0);
  for (const u of usages) if (u >= 0xe0) bytes[0] = 1 << (u - 0xe0);
  if (keys.length > 6) bytes.fill(1, 2); else bytes.set(keys, 2);
  return bytes;
}
```

hint: `1 << (usage - 0xe0)` gives the bit for a modifier. `|=` adds it to the bits already there.
hint: Split the usages into modifiers and other keys first. Then the length of the second list decides what bytes 2 to 7 hold.
why: The report says which keys are down now, not what happened. The computer compares it with the report before it, and works out presses and releases itself. That is also why it says `28` and not "Enter": a name comes later, from the operating system.

## number | latency | Add up the wait
see: s02

A keyboard needs 5 ms of equal readings before it believes a key. The computer then collects the report at its next poll. The key can settle just after a poll or just before one, so the wait for the poll is anything from 0 to one full interval.

field: Longest time from closed switch to collected report, polled every 8 ms || 13 || 0 || ms
field: Average time, polled every 8 ms || 9 || 0 || ms
field: Longest time, polled every 1 ms || 6 || 0 || ms

hint: The settling time is always paid in full. Add one full interval for the longest case.
hint: On average, a moment falls in the middle of an interval, so the average wait is half of it.
why: Going from 8 ms to 1 ms polling saves 7 ms at worst and 3.5 ms on average. A round trip across an ocean takes about ten times that. The faster poll matters in a fast game and does nothing for a page load.
