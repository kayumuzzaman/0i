---
title: Carry a key press through the kernel
minutes: 45
goal: Take the interrupt, poll the USB keyboard, decode what Windows and Linux say about Enter, and put the event into the right program's queue.
---
The number has left the keyboard. Now it has to reach one program out of many, and each operating system has its own way to bring it there. You will write the pieces that every one of them needs, and read the raw messages of two of them.

## code | interrupt | Take the interrupt and let go of it
see: s03

This is the path of an older, non-USB keyboard on an x86 PC. The keyboard signals on IRQ 1. The interrupt controller turns that into a vector, and the processor uses the vector as an index into the Interrupt Descriptor Table (IDT).

Write `onInterrupt(irq, pc)`, the few steps that follow a signal:

1. Turn the IRQ into a vector. Vectors 0 to 31 belong to the processor's own errors, so IRQ `n` is vector `32 + n`.
2. Run the handler at that index of `pc.idt`. If there is none, add 1 to `pc.spurious` and run nothing.
3. Call `pc.endOfInterrupt(vector)` in every case. Until that call, the controller holds back every further signal.

```ts setup
type Handler = () => void;
class Pc {
  idt: (Handler | undefined)[] = new Array(256);
  spurious = 0;
  private busy: number | null = null;
  private waiting: number[] = [];
  constructor(private onSignal: (irq: number, pc: Pc) => void) {}
  signal(irq: number) {
    if (this.busy !== null) { this.waiting.push(irq); return; }
    this.busy = 32 + irq;
    this.onSignal(irq, this);
  }
  endOfInterrupt(vector: number) {
    if (vector !== this.busy) throw new Error(`endOfInterrupt(${vector}), but the open interrupt is ${this.busy}`);
    this.busy = null;
    const next = this.waiting.shift();
    if (next !== undefined) this.signal(next);
  }
}
```

```ts starter
function onInterrupt(irq: number, pc: Pc): void {
  pc.idt[irq]?.();
}
```

```ts tests
function machine() {
  const pc = new Pc(onInterrupt);
  const keys: number[] = [];
  let register = 0;
  pc.idt[33] = () => { keys.push(register); };
  return { pc, keys, press(scanCode: number) { register = scanCode; pc.signal(1); } };
}
test('IRQ 1 runs the handler at vector 33', () => {
  const m = machine();
  m.press(0x1c);
  assert.deepEqual(m.keys, [0x1c], 'the kernel should have read scan code 0x1C, which is 28');
});
test('the second key arrives too', () => {
  const m = machine();
  m.press(0x22); m.press(0x1c);
  assert.deepEqual(m.keys, [0x22, 0x1c], 'the controller waits for endOfInterrupt before it signals again');
});
test('a signal that arrives while the handler runs waits until it is done', () => {
  const pc = new Pc(onInterrupt); const log: string[] = [];
  pc.idt[33] = () => { log.push('start'); if (log.length === 1) pc.signal(1); log.push('end'); };
  pc.signal(1);
  assert.deepEqual(log, ['start', 'end', 'start', 'end'], 'endOfInterrupt was called before the handler had finished, so the second signal broke into the first');
});
test('a vector without a handler is counted, and the next key still works', () => {
  const m = machine();
  m.pc.signal(7);
  assert.equal(m.pc.spurious, 1, 'spurious interrupts');
  m.press(0x1c);
  assert.deepEqual(m.keys, [0x1c], 'the empty vector blocked the keyboard');
});
```

```ts solution
function onInterrupt(irq: number, pc: Pc): void {
  const vector = 32 + irq;
  const handler = pc.idt[vector];
  if (handler) handler();
  else pc.spurious += 1;
  pc.endOfInterrupt(vector);
}
```

```ts wrong | Never says that the interrupt is over, so the first key is also the last
function onInterrupt(irq: number, pc: Pc): void {
  const handler = pc.idt[32 + irq];
  if (handler) handler(); else pc.spurious += 1;
}
```

```ts wrong | Returns early when there is no handler and leaves the controller waiting
function onInterrupt(irq: number, pc: Pc): void {
  const vector = 32 + irq;
  const handler = pc.idt[vector];
  if (!handler) { pc.spurious += 1; return; }
  handler();
  pc.endOfInterrupt(vector);
}
```

```ts wrong | Lets go of the interrupt first and runs the handler afterwards
function onInterrupt(irq: number, pc: Pc): void {
  const vector = 32 + irq;
  pc.endOfInterrupt(vector);
  const handler = pc.idt[vector];
  if (handler) handler();
  else pc.spurious += 1;
}
```

hint: The table is indexed by the vector, not by the IRQ number.
hint: `endOfInterrupt` takes the vector as well. Put it on the one path that every case goes through.
why: One forgotten line here looks to the user like a keyboard that works once and then dies. Real handlers are kept this short for the same reason: while an interrupt is open, others wait.

## code | poll | Ask the USB keyboard
see: s03

A USB keyboard cannot signal. It queues each report and waits to be asked. Write `pollKeyboard(reports, interval, until)`, which plays the USB host controller.

The controller polls at time 0, then every `interval` milliseconds, up to and including `until`. A poll takes **one** report, the oldest that was queued at or before that moment. A poll that finds nothing costs the processor nothing. A poll that finds a report makes the controller raise one interrupt.

Return the list of interrupts, each as `{ at, key }`. `reports` is in order of time.

```ts setup
interface Report { queuedAt: number; key: string }
interface Interrupt { at: number; key: string }
```

```ts starter
function pollKeyboard(reports: Report[], interval: number, until: number): Interrupt[] {
  return reports.map((r) => ({ at: r.queuedAt, key: r.key }));
}
```

```ts tests
test('a report waits for the next poll', () => {
  assert.deepEqual(pollKeyboard([{ queuedAt: 3, key: 'Enter' }], 8, 100), [{ at: 8, key: 'Enter' }]);
});
test('a report queued at the moment of a poll is taken by that poll', () => {
  assert.deepEqual(pollKeyboard([{ queuedAt: 16, key: 'Enter' }], 8, 100), [{ at: 16, key: 'Enter' }]);
});
test('two reports in one interval need two polls', () => {
  const taken = pollKeyboard([{ queuedAt: 1, key: 'm' }, { queuedAt: 2, key: 'Enter' }], 8, 100);
  assert.deepEqual(taken, [{ at: 8, key: 'm' }, { at: 16, key: 'Enter' }]);
});
test('a quiet keyboard raises no interrupt', () => {
  assert.deepEqual(pollKeyboard([], 1, 5000), [], 'an empty poll must not reach the processor');
});
test('polling stops at the end time, and that last poll counts', () => {
  const reports = [{ queuedAt: 0, key: 'g' }, { queuedAt: 9, key: 'o' }, { queuedAt: 17, key: 'x' }];
  assert.deepEqual(pollKeyboard(reports, 8, 16), [{ at: 0, key: 'g' }, { at: 16, key: 'o' }]);
});
```

```ts solution
function pollKeyboard(reports: Report[], interval: number, until: number): Interrupt[] {
  const interrupts: Interrupt[] = [];
  let next = 0;
  for (let at = 0; at <= until; at += interval) {
    if (next < reports.length && reports[next].queuedAt <= at) {
      interrupts.push({ at, key: reports[next].key });
      next += 1;
    }
  }
  return interrupts;
}
```

```ts wrong | Empties the whole queue in one poll
function pollKeyboard(reports: Report[], interval: number, until: number): Interrupt[] {
  return reports.map((r) => ({ at: Math.ceil(r.queuedAt / interval) * interval, key: r.key })).filter((i) => i.at <= until);
}
```

```ts wrong | Misses a report that was queued at the very moment of the poll
function pollKeyboard(reports: Report[], interval: number, until: number): Interrupt[] {
  const interrupts: Interrupt[] = [];
  let next = 0;
  for (let at = 0; at <= until; at += interval) {
    if (next < reports.length && reports[next].queuedAt < at) { interrupts.push({ at, key: reports[next].key }); next += 1; }
  }
  return interrupts;
}
```

hint: Loop over the polls, not over the reports. Keep an index of the next report that has not been taken.
hint: One `if` per poll takes at most one report. A `while` there would empty the queue.
why: So a USB key press reaches the processor as an interrupt after all, only it is the host controller that raises it. The empty polls are handled by that controller, which is why an idle keyboard at 1,000 polls per second does not slow your computer down.

## code | lparam | Read what Windows says about Enter
see: s04

`WM_KEYDOWN` carries two numbers. `wParam` is the virtual-key code. `lParam` packs the rest into 32 bits:

| Bits | Meaning |
|---|---|
| 0 to 15 | repeat count |
| 16 to 23 | scan code |
| 24 | 1 for an extended key, such as the Enter on the number pad |
| 30 | 1 if the key was already down before this message |

Write `readKeyDown(wParam, lParam)`. It returns `{ repeat, scanCode, numpad, held, navigate }`. `navigate` tells the address box whether to load the page: true for either Enter key, but not again while the key is held down.

```ts setup
const VK_RETURN = 0x0d;
interface KeyDown { repeat: number; scanCode: number; numpad: boolean; held: boolean; navigate: boolean }
```

```ts starter
function readKeyDown(wParam: number, lParam: number): KeyDown {
  return { repeat: lParam, scanCode: 0, numpad: false, held: false, navigate: wParam === VK_RETURN };
}
```

```ts tests
test('Enter: scan code 0x1C, one press, load the page', () => {
  assert.deepEqual(readKeyDown(0x0d, 0x001c0001), { repeat: 1, scanCode: 0x1c, numpad: false, held: false, navigate: true });
});
test('the Enter on the number pad has the same codes and one bit more', () => {
  assert.deepEqual(readKeyDown(0x0d, 0x011c0001), { repeat: 1, scanCode: 0x1c, numpad: true, held: false, navigate: true });
});
test('a held Enter keeps sending messages, and the page loads only once', () => {
  assert.deepEqual(readKeyDown(0x0d, 0x401c0001), { repeat: 1, scanCode: 0x1c, numpad: false, held: true, navigate: false });
});
test('a slow program gets several repeats in one message', () => {
  assert.equal(readKeyDown(0x47, 0x40220005).repeat, 5);
  assert.equal(readKeyDown(0x47, 0x40220005).scanCode, 0x22);
  assert.equal(readKeyDown(0x47, 0x4022012c).repeat, 300, 'the count has 16 bits, not 8');
});
test('the letter G does not load a page', () => {
  assert.equal(readKeyDown(0x47, 0x00220001).navigate, false);
});
```

```ts solution
function readKeyDown(wParam: number, lParam: number): KeyDown {
  const held = ((lParam >>> 30) & 1) === 1;
  return {
    repeat: lParam & 0xffff,
    scanCode: (lParam >>> 16) & 0xff,
    numpad: ((lParam >>> 24) & 1) === 1,
    held,
    navigate: wParam === VK_RETURN && !held,
  };
}
```

```ts wrong | Loads the page again for every repeat of a held key
function readKeyDown(wParam: number, lParam: number): KeyDown {
  return { repeat: lParam & 0xffff, scanCode: (lParam >>> 16) & 0xff, numpad: ((lParam >>> 24) & 1) === 1, held: ((lParam >>> 30) & 1) === 1, navigate: wParam === VK_RETURN };
}
```

```ts wrong | Forgets to cut off the bits above the scan code
function readKeyDown(wParam: number, lParam: number): KeyDown {
  const held = ((lParam >>> 30) & 1) === 1;
  return { repeat: lParam & 0xffff, scanCode: lParam >>> 16, numpad: ((lParam >>> 24) & 1) === 1, held, navigate: wParam === VK_RETURN && !held };
}
```

hint: Shift the wanted bits to the right end with `>>>`, then keep only them with `&`: 8 bits are `0xff`, one bit is `1`.
hint: `held` and `wParam` together decide `navigate`.
why: The virtual-key code says what the key means, and the scan code says where it sits. A program that reads only the first cannot tell the two Enter keys apart. One that ignores bit 30 sends the same request again and again while a finger rests on the key.

## code | evdev | Read the same key on Linux
see: s04

On 64-bit Linux, the generic driver evdev hands out records of 24 bytes. The first 16 are a time. Then come `type` (2 bytes), `code` (2 bytes) and `value` (4 bytes, signed), all with the lowest byte first.

Write `keyPresses(bytes)`. Return the codes of the keys that went down, in order. Only records with type 1 are keys. Their value is 1 for down, 0 for up and 2 for a repeat.

Watch the number for Enter. The keyboard sent usage `0x28`, and Linux reports code **28** in decimal, which is `0x1C`. They look alike and are not the same number.

```ts setup
const RECORD = 24;
// Builds the bytes that a program would read from /dev/input/event0.
function record(type: number, code: number, value: number): number[] {
  const view = new DataView(new ArrayBuffer(RECORD));
  view.setBigInt64(0, 1766400000n, true);
  view.setUint16(16, type, true); view.setUint16(18, code, true); view.setInt32(20, value, true);
  return [...new Uint8Array(view.buffer)];
}
const SCAN = (usage: number) => record(4, 4, 0x70000 + usage); // what the keyboard itself sent
const KEY = (code: number, value: number) => record(1, code, value);
const SYNC = record(0, 0, 0); // end of one group of records
```

```ts starter
function keyPresses(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const codes: number[] = [];
  // Walk through the records, 24 bytes at a time.
  return codes;
}
```

```ts tests
const stream = (...records: number[][]) => new Uint8Array(records.flat());
test('one press of Enter is code 28', () => {
  assert.deepEqual(keyPresses(stream(SCAN(0x28), KEY(28, 1), SYNC, SCAN(0x28), KEY(28, 0), SYNC)), [28]);
});
test('typing g, o and Enter gives three codes in order', () => {
  const press = (code: number) => [KEY(code, 1), SYNC, KEY(code, 0), SYNC];
  assert.deepEqual(keyPresses(stream(...press(34), ...press(24), ...press(28))), [34, 24, 28]);
});
test('repeats of a held key are not new presses', () => {
  assert.deepEqual(keyPresses(stream(KEY(28, 1), SYNC, KEY(28, 2), SYNC, KEY(28, 2), SYNC, KEY(28, 0), SYNC)), [28]);
});
test('the Caps Lock light going on is not a key', () => {
  assert.deepEqual(keyPresses(stream(KEY(58, 1), SYNC, record(17, 1, 1), SYNC, KEY(58, 0), SYNC)), [58], 'type 17 is a light on the keyboard; look at the type before you look at the value');
});
test('codes above 255 use both bytes', () => {
  assert.deepEqual(keyPresses(stream(KEY(0x161, 1), SYNC)), [0x161], 'the code is a 16-bit number');
});
test('an empty read gives no keys', () => { assert.deepEqual(keyPresses(stream()), []); });
```

```ts solution
function keyPresses(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const codes: number[] = [];
  for (let at = 0; at + RECORD <= bytes.length; at += RECORD) {
    const type = view.getUint16(at + 16, true);
    const code = view.getUint16(at + 18, true);
    const value = view.getInt32(at + 20, true);
    if (type === 1 && value === 1) codes.push(code);
  }
  return codes;
}
```

```ts wrong | Takes every record that is not a release, so repeats become presses
function keyPresses(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const codes: number[] = [];
  for (let at = 0; at + RECORD <= bytes.length; at += RECORD) {
    if (view.getUint16(at + 16, true) === 1 && view.getInt32(at + 20, true) !== 0) codes.push(view.getUint16(at + 18, true));
  }
  return codes;
}
```

```ts wrong | Reads the numbers with the highest byte first
function keyPresses(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const codes: number[] = [];
  for (let at = 0; at + RECORD <= bytes.length; at += RECORD) {
    if (view.getUint16(at + 16) === 1 && view.getInt32(at + 20) === 1) codes.push(view.getUint16(at + 18));
  }
  return codes;
}
```

```ts wrong | Never looks at the type, so a light that goes on counts as a key
function keyPresses(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const codes: number[] = [];
  for (let at = 0; at + RECORD <= bytes.length; at += RECORD) {
    if (view.getInt32(at + 20, true) === 1) codes.push(view.getUint16(at + 18, true));
  }
  return codes;
}
```

hint: `view.getUint16(position, true)` reads two bytes with the lowest first. Without `true` it reads them the other way round.
hint: In each record the type is at 16, the code at 18 and the value at 20.
why: One key now has four names: usage `0x28` on the cable, scan code `0x1C` on a PC, code 28 in evdev and virtual key 13 in a Windows program. When a remapped or foreign keyboard does something strange, finding the layer where the number first looks wrong finds the fault.

## code | focus | Put the event into the right queue
see: s04

Each thread has its own message queue. A key goes to the queue of the thread that owns the window **with keyboard focus at the moment of the press**. The program may read it much later.

Finish the class. `press(key)` queues the key for the focused window, or drops it if no window has focus. `read(thread)` takes the oldest message of that thread, `{ window, key }`, or returns `null`.

```ts setup
interface Window { name: string; thread: number }
interface Message { window: string; key: string }
```

```ts starter
class Desktop {
  focused: Window | null = null;
  private queue: string[] = [];

  press(key: string): void {
    this.queue.push(key);
  }

  read(thread: number): Message | null {
    const key = this.queue.shift();
    return key && this.focused ? { window: this.focused.name, key } : null;
  }
}
```

```ts tests
const browser: Window = { name: 'address box', thread: 1 };
const editor: Window = { name: 'editor', thread: 2 };
const settings: Window = { name: 'browser settings', thread: 1 };
test('Enter goes to the focused window', () => {
  const d = new Desktop(); d.focused = browser; d.press('Enter');
  assert.deepEqual(d.read(1), { window: 'address box', key: 'Enter' });
  assert.equal(d.read(1), null, 'a message is read once');
});
test('a click on another window does not move keys that were already typed', () => {
  const d = new Desktop(); d.focused = browser; d.press('Enter'); d.focused = editor;
  assert.equal(d.read(2), null, 'the editor received an Enter that was meant for the browser');
  assert.deepEqual(d.read(1), { window: 'address box', key: 'Enter' });
});
test('a busy program does not hold up another one', () => {
  const d = new Desktop(); d.focused = browser; d.press('g'); d.focused = editor; d.press('x');
  assert.deepEqual(d.read(2), { window: 'editor', key: 'x' }, 'the browser has not read its key yet, and the editor should not have to wait for it');
});
test('two windows of one thread share a queue and keep the order', () => {
  const d = new Desktop(); d.focused = settings; d.press('a'); d.focused = browser; d.press('b');
  assert.deepEqual([d.read(1), d.read(1)], [{ window: 'browser settings', key: 'a' }, { window: 'address box', key: 'b' }]);
});
test('without a focused window the key is dropped, not kept for later', () => {
  const d = new Desktop(); d.press('Enter'); d.focused = browser;
  assert.equal(d.read(1), null);
});
```

```ts solution
class Desktop {
  focused: Window | null = null;
  private queues = new Map<number, Message[]>();

  press(key: string): void {
    if (!this.focused) return;
    const { name, thread } = this.focused;
    const queue = this.queues.get(thread) ?? [];
    queue.push({ window: name, key });
    this.queues.set(thread, queue);
  }

  read(thread: number): Message | null {
    return this.queues.get(thread)?.shift() ?? null;
  }
}
```

```ts wrong | Remembers the thread but looks up the focused window only when the program reads
class Desktop {
  focused: Window | null = null;
  private queues = new Map<number, string[]>();
  press(key: string): void {
    if (this.focused) this.queues.set(this.focused.thread, [...(this.queues.get(this.focused.thread) ?? []), key]);
  }
  read(thread: number): Message | null {
    const key = this.queues.get(thread)?.shift();
    return key ? { window: this.focused?.name ?? '', key } : null;
  }
}
```

```ts wrong | Uses one queue for the whole desktop, so one busy program stops all typing
class Desktop {
  focused: Window | null = null;
  private queue: (Message & { thread: number })[] = [];
  press(key: string): void {
    if (this.focused) this.queue.push({ window: this.focused.name, key, thread: this.focused.thread });
  }
  read(thread: number): Message | null {
    if (this.queue[0]?.thread !== thread) return null;
    const { window, key } = this.queue.shift()!;
    return { window, key };
  }
}
```

hint: Decide who gets the key inside `press`, while you still know which window has focus.
hint: A `Map` from thread number to an array gives each thread its own queue.
why: This is why typing into a frozen program is not lost: the keys sit in its queue and appear all at once when it wakes up. It is also why the Enter you pressed before you clicked away still loads the page.
