---
title: Page lazily, announce safely, undo exactly and order a chain
minutes: 45
goal: Build four behaviors of the photo app where the detail that matters is what happens when someone stops early, throws, undoes or sends an anonymous request.
---
The album screen, its events, the photo editor and the API gate each use one behavioral pattern. Every one of them works on the happy path already in your head. The tests look at the other paths.

## code | pages | Walk a paged album lazily
see: iterator

The server hands out photos a page at a time. Write the async generator `allPhotos(fetchPage)` that yields every photo. It must fetch a page only when the consumer needs it. The first call passes `null`, and a page with `next: null` is the last.

```ts setup
type Page = { photos: string[]; next: string | null };
type FetchPage = (cursor: string | null) => Promise<Page>;
```

```ts starter
async function* allPhotos(fetchPage: FetchPage): AsyncGenerator<string> {
  const first = await fetchPage(null);
  yield* first.photos;
}
```

```ts tests
function server(total: number, size: number) {
  const s = {
    fetched: 0,
    fetch: (async (cursor) => {
      s.fetched += 1;
      const from = Number(cursor ?? 0);
      const to = Math.min(total, from + size);
      return { photos: Array.from({ length: to - from }, (_, i) => `p${from + i}`), next: to < total ? String(to) : null };
    }) as FetchPage,
  };
  return s;
}
test('all 500 photos arrive in five pages', async () => {
  const s = server(500, 100);
  const seen: string[] = [];
  for await (const p of allPhotos(s.fetch)) seen.push(p);
  assert.deepEqual([seen.length, seen[0], seen[499], s.fetched], [500, 'p0', 'p499', 5]);
});
test('stopping at p150 fetches two pages', async () => {
  const s = server(500, 100);
  for await (const p of allPhotos(s.fetch)) if (p === 'p150') break;
  assert.equal(s.fetched, 2, 'pages fetched');
});
test('an empty album is one request and no photos', async () => {
  const s = server(0, 100);
  for await (const p of allPhotos(s.fetch)) assert.ok(false, `unexpected ${p}`);
  assert.equal(s.fetched, 1);
});
test('a page with no photos in the middle is not the end', async () => {
  const pages: Record<string, Page> = {
    start: { photos: ['a'], next: 'two' },
    two: { photos: [], next: 'three' }, // every photo on it was deleted a moment ago
    three: { photos: ['b'], next: null },
  };
  const seen: string[] = [];
  for await (const p of allPhotos(async (cursor) => pages[cursor ?? 'start'])) seen.push(p);
  assert.deepEqual(seen, ['a', 'b'], 'only next: null marks the last page');
});
```

```ts solution
async function* allPhotos(fetchPage: FetchPage): AsyncGenerator<string> {
  let cursor: string | null = null;
  do {
    const page: Page = await fetchPage(cursor);
    yield* page.photos;
    cursor = page.next;
  } while (cursor !== null);
}
```

```ts wrong | Collects every page before handing out the first photo
async function* allPhotos(fetchPage: FetchPage): AsyncGenerator<string> {
  const all: string[] = [];
  let cursor: string | null = null;
  do {
    const page: Page = await fetchPage(cursor);
    all.push(...page.photos);
    cursor = page.next;
  } while (cursor !== null);
  yield* all;
}
```

```ts wrong | Takes a page without photos for the end of the album
async function* allPhotos(fetchPage: FetchPage): AsyncGenerator<string> {
  let page = await fetchPage(null);
  while (page.photos.length > 0) {
    yield* page.photos;
    if (page.next === null) return;
    page = await fetchPage(page.next);
  }
}
```

hint: A generator pauses at each `yield`. Code after it runs only when another item is asked for.
why: The consumer's `break` saved three network calls without the generator knowing why it stopped. Gathering everything "to be safe" would cost all of them, and memory in proportion to the album.

## code | emitter | Announce to everyone, whatever one of them does
see: observer

Write the class `Subject`. `on(listener)` subscribes and returns a function that unsubscribes. `emit(value)` calls every listener subscribed **at the moment of the call**, in order, and returns the array of errors they threw.

```ts setup
type Listener = (value: string) => void;
```

```ts starter
class Subject {
  private listeners: Listener[] = [];

  on(listener: Listener): () => void {
    this.listeners.push(listener);
    return () => {};
  }

  emit(value: string): unknown[] {
    for (const listener of this.listeners) listener(value);
    return [];
  }
}
```

```ts tests
test('a listener that throws does not silence the next one', () => {
  const s = new Subject();
  const seen: string[] = [];
  s.on(() => seen.push('feed'));
  const down = new Error('push service down');
  s.on(() => { throw down; });
  s.on(() => seen.push('search'));
  const errors = s.emit('p1');
  assert.deepEqual(seen, ['feed', 'search']);
  assert.equal(errors.length, 1, 'the error should be handed back, not lost');
  assert.equal(errors[0], down, 'hand back the error itself, not a text made from it');
});
test('unsubscribing removes that listener only', () => {
  const s = new Subject();
  const seen: string[] = [];
  const stop = s.on(() => seen.push('screen'));
  s.on(() => seen.push('feed'));
  stop();
  stop();
  s.emit('p1');
  assert.deepEqual(seen, ['feed']);
});
test('a listener that leaves during an announcement does not make another be skipped', () => {
  const s = new Subject();
  const seen: string[] = [];
  const stop = s.on(() => { seen.push('once'); stop(); });
  s.on(() => seen.push('second'));
  s.emit('p1');
  assert.deepEqual(seen, ['once', 'second']);
});
test('a listener added during an announcement waits for the next one', () => {
  const s = new Subject();
  let late = 0;
  let added = false;
  s.on(() => {
    if (!added) s.on(() => { late += 1; });
    added = true;
  });
  s.emit('p1');
  assert.equal(late, 0);
  s.emit('p2');
  assert.equal(late, 1);
});
```

```ts solution
class Subject {
  private listeners: Listener[] = [];

  on(listener: Listener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  emit(value: string): unknown[] {
    const errors: unknown[] = [];
    for (const listener of [...this.listeners]) {
      try {
        listener(value);
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }
}
```

```ts wrong | Catches errors but walks the live list while it changes
class Subject {
  private listeners: Listener[] = [];
  on(listener: Listener): () => void {
    this.listeners.push(listener);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }
  emit(value: string): unknown[] {
    const errors: unknown[] = [];
    for (const listener of this.listeners) {
      try { listener(value); } catch (error) { errors.push(error); }
    }
    return errors;
  }
}
```

hint: Put `try` and `catch` inside the loop, around one listener.
hint: Loop over a copy, `[...this.listeners]`, so that changes made by a listener apply from the next announcement.
why: Each of these is a decision the pattern leaves open, and libraries differ: Node.js's `EventEmitter` stops at the first throw. Know which you have before a required step goes behind an event.

## code | undo | Undo and redo edits exactly
see: command

Write `History` with `run(command)`, `undo()` and `redo()`, and the command class `Crop(picture, width, height)`. `undo` and `redo` return `false` when there is nothing to do. A new command ends the possibility of redo. Undoing everything must restore the picture exactly.

```ts setup
type Picture = { width: number; height: number };
interface Command { run(): void; undo(): void }
```

```ts starter
class Crop implements Command {
  private picture: Picture;
  private width: number;
  private height: number;
  constructor(picture: Picture, width: number, height: number) {
    this.picture = picture;
    this.width = width;
    this.height = height;
  }
  run() {
    this.picture.width = this.width;
    this.picture.height = this.height;
  }
  undo() {}
}

class History {
  private done: Command[] = [];
  run(command: Command) {
    command.run();
    this.done.push(command);
  }
  undo(): boolean {
    return false;
  }
  redo(): boolean {
    return false;
  }
}
```

```ts tests
const size = (p: Picture) => `${p.width}x${p.height}`;
test('two crops undo back to the start, one step at a time', () => {
  const p = { width: 4000, height: 3000 };
  const h = new History();
  h.run(new Crop(p, 3000, 3000));
  h.run(new Crop(p, 1000, 500));
  assert.equal(h.undo(), true);
  assert.equal(size(p), '3000x3000');
  h.undo();
  assert.equal(size(p), '4000x3000');
  assert.equal(h.undo(), false);
});
test('redo applies the same edits again', () => {
  const p = { width: 4000, height: 3000 };
  const h = new History();
  h.run(new Crop(p, 3000, 3000));
  h.undo();
  assert.equal(h.redo(), true);
  assert.equal(size(p), '3000x3000');
  assert.equal(h.redo(), false);
});
test('a new edit after an undo throws the undone one away', () => {
  const p = { width: 4000, height: 3000 };
  const h = new History();
  h.run(new Crop(p, 3000, 3000));
  h.undo();
  h.run(new Crop(p, 2000, 2000));
  assert.equal(h.redo(), false, 'redo still offers an edit from a future that no longer exists');
  h.undo();
  assert.equal(size(p), '4000x3000');
});
test('a command remembers what it replaced when it runs, not when it is made', () => {
  const p = { width: 4000, height: 3000 };
  const first = new Crop(p, 3000, 3000);
  const second = new Crop(p, 1000, 500);
  const h = new History();
  h.run(first);
  h.run(second);
  h.undo();
  assert.equal(size(p), '3000x3000');
});
test('width and height are both changed, and an edit that was redone can be undone', () => {
  const p = { width: 4000, height: 3000 };
  const h = new History();
  h.run(new Crop(p, 3000, 2000));
  assert.equal(size(p), '3000x2000');
  h.undo();
  h.redo();
  assert.equal(size(p), '3000x2000');
  assert.equal(h.undo(), true, 'after a redo there is something to undo again');
  assert.equal(size(p), '4000x3000');
});
test('two edits undone come back in the order they were made', () => {
  const p = { width: 4000, height: 3000 };
  const h = new History();
  h.run(new Crop(p, 3000, 3000));
  h.run(new Crop(p, 1000, 500));
  h.undo();
  h.undo();
  h.redo();
  assert.equal(size(p), '3000x3000', 'the edit undone last is the first to come back');
  h.redo();
  assert.equal(size(p), '1000x500');
});
```

```ts solution
class Crop implements Command {
  private before: Picture = { width: 0, height: 0 };
  private picture: Picture;
  private width: number;
  private height: number;
  constructor(picture: Picture, width: number, height: number) {
    this.picture = picture;
    this.width = width;
    this.height = height;
  }
  run() {
    this.before = { width: this.picture.width, height: this.picture.height };
    this.picture.width = this.width;
    this.picture.height = this.height;
  }
  undo() {
    this.picture.width = this.before.width;
    this.picture.height = this.before.height;
  }
}

class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  run(command: Command) {
    command.run();
    this.done.push(command);
    this.undone = [];
  }
  undo(): boolean {
    const command = this.done.pop();
    if (!command) return false;
    command.undo();
    this.undone.push(command);
    return true;
  }
  redo(): boolean {
    const command = this.undone.pop();
    if (!command) return false;
    command.run();
    this.done.push(command);
    return true;
  }
}
```

```ts wrong | Keeps the undone stack after a new command
class Crop implements Command {
  private before: Picture = { width: 0, height: 0 };
  private picture: Picture;
  private width: number;
  private height: number;
  constructor(picture: Picture, width: number, height: number) {
    this.picture = picture;
    this.width = width;
    this.height = height;
  }
  run() {
    this.before = { width: this.picture.width, height: this.picture.height };
    this.picture.width = this.width;
    this.picture.height = this.height;
  }
  undo() { this.picture.width = this.before.width; this.picture.height = this.before.height; }
}
class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  run(command: Command) { command.run(); this.done.push(command); }
  undo(): boolean { const c = this.done.pop(); if (!c) return false; c.undo(); this.undone.push(c); return true; }
  redo(): boolean { const c = this.undone.pop(); if (!c) return false; c.run(); this.done.push(c); return true; }
}
```

```ts wrong | Records the old size when the command is created
class Crop implements Command {
  private before: Picture;
  private picture: Picture;
  private width: number;
  private height: number;
  constructor(picture: Picture, width: number, height: number) {
    this.picture = picture;
    this.width = width;
    this.height = height;
    this.before = { width: picture.width, height: picture.height };
  }
  run() { this.picture.width = this.width; this.picture.height = this.height; }
  undo() { this.picture.width = this.before.width; this.picture.height = this.before.height; }
}
class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  run(command: Command) { command.run(); this.done.push(command); this.undone = []; }
  undo(): boolean { const c = this.done.pop(); if (!c) return false; c.undo(); this.undone.push(c); return true; }
  redo(): boolean { const c = this.undone.pop(); if (!c) return false; c.run(); this.done.push(c); return true; }
}
```

```ts wrong | Redoes the edit that was undone first
class Crop implements Command {
  private before: Picture = { width: 0, height: 0 };
  private picture: Picture;
  private width: number;
  private height: number;
  constructor(picture: Picture, width: number, height: number) {
    this.picture = picture;
    this.width = width;
    this.height = height;
  }
  run() { this.before = { ...this.picture }; this.picture.width = this.width; this.picture.height = this.height; }
  undo() { this.picture.width = this.before.width; this.picture.height = this.before.height; }
}
class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  run(command: Command) { command.run(); this.done.push(command); this.undone = []; }
  undo(): boolean { const c = this.done.pop(); if (!c) return false; c.undo(); this.undone.push(c); return true; }
  redo(): boolean { const c = this.undone.shift(); if (!c) return false; c.run(); this.done.push(c); return true; }
}
```

hint: Two stacks: undo moves the top of one to the other, and redo moves it back.
hint: Cropping cannot be reversed by arithmetic. Save the old size inside `run`.
why: The history never learns what a command does, so it works for edits not written yet. The price is that every `undo` must be exact, and the test that runs everything and then undoes everything is how you find the one that is not.

## code | gate | Order the checks in front of the photo list
see: chain

The links are given. Write `buildGate(log, handler)`, which returns a handler that applies them so that:

- every request is logged with its final status, refused ones too,
- a request with no user gets 401, however many came before it,
- each signed-in user gets two requests, then 429.

```ts setup
type Req = { path: string; user?: string };
type Res = { status: number };
type Handler = (request: Req) => Res;
type Middleware = (request: Req, next: Handler) => Res;

const logged = (log: string[]): Middleware => (request, next) => {
  const response = next(request);
  log.push(`${request.path} ${response.status}`);
  return response;
};
const signedIn: Middleware = (request, next) => (request.user ? next(request) : { status: 401 });
const limited = (perUser: number): Middleware => {
  const seen = new Map<string, number>();
  return (request, next) => {
    const user = request.user ?? 'anonymous';
    const count = (seen.get(user) ?? 0) + 1;
    seen.set(user, count);
    return count > perUser ? { status: 429 } : next(request);
  };
};
```

```ts starter
function buildGate(log: string[], handler: Handler): Handler {
  return handler;
}
```

```ts tests
function send(users: (string | undefined)[]) {
  const log: string[] = [];
  let served = 0;
  const gate = buildGate(log, () => { served += 1; return { status: 200 }; });
  const statuses = users.map((user) => gate({ path: '/photos', user }).status);
  return { statuses, served, log };
}
test('anonymous requests are always 401', () => {
  assert.deepEqual(send([undefined, undefined, undefined, undefined]).statuses, [401, 401, 401, 401]);
});
test('each user has a separate allowance of two', () => {
  const r = send(['ana', 'ana', 'ana', 'ben']);
  assert.deepEqual(r.statuses, [200, 200, 429, 200]);
  assert.equal(r.served, 3, 'the handler ran for a refused request');
});
test('refusals appear in the log', () => {
  assert.deepEqual(send([undefined, 'ana', 'ana', 'ana']).log, ['/photos 401', '/photos 200', '/photos 200', '/photos 429']);
});
```

```ts solution
function buildGate(log: string[], handler: Handler): Handler {
  return [logged(log), signedIn, limited(2)].reduceRight<Handler>((next, link) => (request) => link(request, next), handler);
}
```

```ts wrong | Counts requests before asking who sent them
function buildGate(log: string[], handler: Handler): Handler {
  return [logged(log), limited(2), signedIn].reduceRight<Handler>((next, link) => (request) => link(request, next), handler);
}
```

```ts wrong | Puts the log next to the handler, where refusals never reach it
function buildGate(log: string[], handler: Handler): Handler {
  return [signedIn, limited(2), logged(log)].reduceRight<Handler>((next, link) => (request) => link(request, next), handler);
}
```

hint: Each link needs the rest of the chain as `next`, so build from the handler outward: `reduceRight` over the list.
hint: Call `limited(2)` once, when you build the gate. A new one for each request would forget the counts.
why: The three links are unchanged in every ordering, and the behavior is not. Assembled in one line in one place, the order can be reviewed like any other decision.
