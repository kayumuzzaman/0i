---
title: Build a tiny rendering engine
minutes: 60
goal: Turn HTML text into a tree, pick the winning style, compute the boxes, blend the layers into pixels, and make a change to the page cost as little as possible.
viz: layers
---
The response has arrived, and it is only text. In this lab you write the parts of the rendering engine that turn it into pixels, in the order of the chapter. Each one is a small version of something in your browser right now.

Start with the figure below. It pulls a page apart into its layers. Give the card its own layer or take it away, move it, recolor it, and watch which steps the browser has to repeat: layout, paint, composite, or only the last one. In the fourth task you write that decision yourself.

## code | tree | Build the DOM, forgive the author
see: s19

The function `tokenize` is given. It does the first half of parsing. Write `build(tokens)`, the second half. It returns the `html` element.

- `html` always holds a `head` and a `body`, even if the markup has neither. Start tags for these three do not create second ones, and their end tags do nothing.
- A start tag adds an element to the innermost open one, or to `body`, and is open from then on. The elements in `VOID` are never open.
- `<p>` closes a paragraph that is still open, with everything opened inside it.
- An end tag closes the nearest open element of that name and everything opened inside it. If there is none, it is ignored.
- Text goes into the innermost open element. Text that is only spaces and line breaks is dropped, as in the drawing of the chapter.

```ts setup
type Token = { kind: 'start' | 'end'; name: string } | { kind: 'text'; text: string };
interface El { name: string; children: (El | string)[] }
const VOID = new Set(['br', 'img', 'hr', 'input']);
const el = (name: string, ...children: (El | string)[]): El => ({ name, children });
function tokenize(html: string): Token[] {
  return (html.match(/<[^>]*>|[^<]+/g) ?? []).map((piece): Token => {
    const tag = /^<(\/?)([a-z][a-z0-9]*)/i.exec(piece);
    if (!tag) return { kind: 'text', text: piece };
    return { kind: tag[1] ? 'end' : 'start', name: tag[2].toLowerCase() };
  });
}
```

```ts starter
function build(tokens: Token[]): El {
  const body = el('body');
  // Keep a list of the open elements. The last one is the innermost.
  return el('html', body);
}
```

```ts tests
// Two texts side by side are drawn as one, so it does not matter whether you join them.
const joined = (list: (El | string)[]) => list.reduce<(El | string)[]>((out, n) => { const last = out[out.length - 1]; if (typeof n === 'string' && typeof last === 'string') out[out.length - 1] = last + n; else out.push(n); return out; }, []);
const draw = (n: El | string): string => (typeof n === 'string' ? JSON.stringify(n) : n.name + (n.children.length ? `(${joined(n.children).map(draw).join(' ')})` : ''));
const page = (html: string) => draw(build(tokenize(html)));
test('the document of the chapter', () => {
  assert.equal(page('<html>\n<body>\n<p>Hello <b>world</b></p>\n</body>\n</html>'), 'html(head body(p("Hello " b("world"))))');
});
test('bare text still gets html, head and body', () => { assert.equal(page('Hello'), 'html(head body("Hello"))'); });
test('text after a closed element belongs to its parent', () => {
  assert.equal(page('<p>a <b>b</b> c</p>d'), 'html(head body(p("a " b("b") " c") "d"))');
});
test('a new paragraph closes the open one', () => {
  assert.equal(page('<p>one<p>two'), 'html(head body(p("one") p("two")))', 'paragraphs never sit inside each other');
});
test('a new paragraph also closes what is open inside the old one', () => {
  assert.equal(page('<p>one <span>two<p>three'), 'html(head body(p("one " span("two")) p("three")))');
});
test('an end tag closes the nearest element of its name', () => {
  assert.equal(page('<div><div>a</div>b</div>c'), 'html(head body(div(div("a") "b") "c"))');
});
test('an end tag that matches nothing is ignored', () => {
  assert.equal(page('<p>a</div>b</p>'), 'html(head body(p("ab")))');
});
test('an end tag closes what was left open inside', () => {
  assert.equal(page('<div><span>x</div>y'), 'html(head body(div(span("x")) "y"))');
});
test('an image has no inside', () => {
  assert.equal(page('<p><img>caption</p>'), 'html(head body(p(img "caption")))');
});
```

```ts solution
function build(tokens: Token[]): El {
  const body = el('body');
  const open: El[] = [body];
  const close = (name: string) => {
    const at = open.findLastIndex((e) => e.name === name);
    if (at > 0) open.length = at;
  };
  for (const token of tokens) {
    if (token.kind === 'text') {
      if (token.text.trim()) open[open.length - 1].children.push(token.text);
      continue;
    }
    if (['html', 'head', 'body'].includes(token.name)) continue;
    if (token.kind === 'end') { close(token.name); continue; }
    if (token.name === 'p') close('p');
    const element = el(token.name);
    open[open.length - 1].children.push(element);
    if (!VOID.has(token.name)) open.push(element);
  }
  return el('html', el('head'), body);
}
```

```ts wrong | Closes the innermost element whatever the end tag says
function build(tokens: Token[]): El {
  const body = el('body'); const open: El[] = [body];
  for (const t of tokens) {
    const top = open[open.length - 1];
    if (t.kind === 'text') { if (t.text.trim()) top.children.push(t.text); continue; }
    if (['html', 'head', 'body'].includes(t.name)) continue;
    if (t.kind === 'end') { if (open.length > 1) open.pop(); continue; }
    const e = el(t.name); top.children.push(e); if (!VOID.has(t.name)) open.push(e);
  }
  return el('html', el('head'), body);
}
```

```ts wrong | Waits for the end tag of an image that never comes
function build(tokens: Token[]): El {
  const body = el('body'); const open: El[] = [body];
  const close = (name: string) => { const at = open.findLastIndex((e) => e.name === name); if (at > 0) open.length = at; };
  for (const t of tokens) {
    if (t.kind === 'text') { if (t.text.trim()) open[open.length - 1].children.push(t.text); continue; }
    if (['html', 'head', 'body'].includes(t.name)) continue;
    if (t.kind === 'start' && t.name !== 'p') { const e = el(t.name); open[open.length - 1].children.push(e); open.push(e); continue; }
    close(t.name);
    if (t.kind === 'start') { const e = el('p'); open[open.length - 1].children.push(e); open.push(e); }
  }
  return el('html', el('head'), body);
}
```

hint: The list of open elements is a stack. `body` is its first entry and is never removed.
hint: To close `div`, find the last `div` in the list and cut the list off there. Everything opened inside it goes too.
why: This is why you never see a syntax error on a web page. It is also why the tree can differ from what you typed: in a real browser a `div` closes an open paragraph as well, so a style for `p div` never matches what the author wrote.

## code | cascade | Pick the winning color
see: s20

Several rules can set the color of one element. Write two functions.

`specificity(selector)` returns `[ids, classes, types]`. Classes include attributes such as `[href]` and pseudo-classes such as `:hover`. Types are element names and pseudo-elements such as `::before`. `*` counts nothing.

`winner(declarations)` returns the value that wins. All of them match the element, and they come in the order of the page. Compare in this order: `important` beats normal, then a `style` attribute beats a stylesheet, then the higher specificity, compared from left to right, then the later one.

```ts setup
interface Declaration { value: string; selector?: string; styleAttribute?: boolean; important?: boolean }
```

```ts starter
function specificity(selector: string): [number, number, number] {
  return [0, 0, 0];
}

function winner(declarations: Declaration[]): string {
  return declarations[declarations.length - 1].value;
}
```

```ts tests
test('ids, classes and types are counted apart', () => {
  assert.deepEqual(specificity('p'), [0, 0, 1]);
  assert.deepEqual(specificity('nav a.link'), [0, 1, 2]);
  assert.deepEqual(specificity('#menu > li.open.new'), [1, 2, 1]);
  assert.deepEqual(specificity('*'), [0, 0, 0]);
});
test('attributes and :hover count as classes, ::before as a type', () => {
  assert.deepEqual(specificity('a[href]:hover'), [0, 2, 1]);
  assert.deepEqual(specificity('.note::before'), [0, 1, 1]);
});
test('with equal weight, the later rule wins', () => {
  assert.equal(winner([{ selector: 'p', value: 'red' }, { selector: 'p', value: 'blue' }]), 'blue');
});
test('a heavier selector wins from any position', () => {
  assert.equal(winner([{ selector: 'p.intro', value: 'red' }, { selector: 'p', value: 'blue' }]), 'red');
});
test('one id beats eleven classes', () => {
  const eleven = '.a.b.c.d.e.f.g.h.i.j.k';
  assert.equal(winner([{ selector: '#logo', value: 'red' }, { selector: eleven, value: 'blue' }]), 'red', 'the three numbers are compared one after another, never added up');
});
test('a style attribute beats an id, and important beats both', () => {
  const list: Declaration[] = [{ styleAttribute: true, value: 'red' }, { selector: '#logo', value: 'blue' }];
  assert.equal(winner(list), 'red');
  assert.equal(winner([{ selector: 'p', value: 'green', important: true }, ...list]), 'green');
});
```

```ts solution
function specificity(selector: string): [number, number, number] {
  const types = selector.replace(/\[[^\]]*\]|#[\w-]+|\.[\w-]+|(?<!:):(?!:)[\w-]+/g, ' ');
  const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;
  return [
    count(selector, /#[\w-]+/g),
    count(selector, /\[[^\]]*\]|\.[\w-]+|(?<!:):(?!:)[\w-]+/g),
    count(types, /[a-z][\w-]*/gi),
  ];
}

function winner(declarations: Declaration[]): string {
  const weight = (d: Declaration) => [d.important ? 1 : 0, d.styleAttribute ? 1 : 0, ...specificity(d.selector ?? '')];
  let best = declarations[0];
  for (const next of declarations.slice(1)) {
    const a = weight(best);
    const b = weight(next);
    const at = a.findIndex((n, i) => n !== b[i]);
    if (at < 0 || b[at] > a[at]) best = next;
  }
  return best.value;
}
```

```ts wrong | Adds up points, so eleven classes beat an id
function specificity(selector: string): [number, number, number] {
  const types = selector.replace(/\[[^\]]*\]|#[\w-]+|\.[\w-]+|(?<!:):(?!:)[\w-]+/g, ' ');
  const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;
  return [count(selector, /#[\w-]+/g), count(selector, /\[[^\]]*\]|\.[\w-]+|(?<!:):(?!:)[\w-]+/g), count(types, /[a-z][\w-]*/gi)];
}
function winner(declarations: Declaration[]): string {
  const points = (d: Declaration) => { const [i, c, t] = specificity(d.selector ?? ''); return (d.important ? 10000 : 0) + (d.styleAttribute ? 1000 : 0) + i * 100 + c * 10 + t; };
  return declarations.reduce((best, next) => (points(next) >= points(best) ? next : best)).value;
}
```

```ts wrong | Lets the first of two equal rules win
function specificity(selector: string): [number, number, number] {
  const types = selector.replace(/\[[^\]]*\]|#[\w-]+|\.[\w-]+|(?<!:):(?!:)[\w-]+/g, ' ');
  const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;
  return [count(selector, /#[\w-]+/g), count(selector, /\[[^\]]*\]|\.[\w-]+|(?<!:):(?!:)[\w-]+/g), count(types, /[a-z][\w-]*/gi)];
}
function winner(declarations: Declaration[]): string {
  const key = (d: Declaration) => [d.important ? 1 : 0, d.styleAttribute ? 1 : 0, ...specificity(d.selector ?? '')].map((n) => String(n).padStart(4, '0')).join('.');
  return declarations.reduce((best, next) => (key(next) > key(best) ? next : best)).value;
}
```

hint: Remove everything that is an id, a class, an attribute or a pseudo-class from the text. The names that are left are types.
hint: To compare two lists of numbers, find the first position where they differ. If there is none, the later rule wins.
why: The usual shortcut of 100 points for an id and 10 for a class is wrong as soon as somebody writes eleven classes. When a color will not change, count the three numbers of both rules before you reach for `!important`.

## code | layout | Work out every box
see: s21

Write `layout(box, x, y, available)`. It returns the finished box `{ x, y, width, height, children }` for a page of stacked boxes.

- **Width comes from above.** A box is as wide as the space it is given. Its content is narrower by `padding` on the left and on the right.
- **Height comes from below.** Text is set in letters 10 pixels wide and lines 20 pixels high, and breaks at any letter. The height of a box is its text, plus the heights of its children, plus `padding` above and below.
- Children start below the text of their parent, one under the other, inside its padding.

```ts setup
interface Box { padding?: number; text?: string; children?: Box[] }
interface Placed { x: number; y: number; width: number; height: number; children: Placed[] }
const LETTER = 10;
const LINE = 20;
```

```ts starter
function layout(box: Box, x: number, y: number, available: number): Placed {
  return { x, y, width: available, height: LINE, children: [] };
}
```

```ts tests
const size = (p: Placed) => [p.x, p.y, p.width, p.height];
test('one line of text', () => { assert.deepEqual(size(layout({ text: 'Hello world' }, 0, 0, 200)), [0, 0, 200, 20]); });
test('text wraps when it does not fit, and the box grows', () => {
  assert.equal(layout({ text: 'Hello world' }, 0, 0, 100).height, 40, '11 letters at 10 to a line are two lines');
  assert.equal(layout({ text: 'Hello worl' }, 0, 0, 100).height, 20, '10 letters fit exactly');
  assert.equal(layout({ text: 'x'.repeat(21) }, 0, 0, 105).height, 60, 'a line of 105 pixels holds 10 whole letters, so 21 letters need three lines');
});
test('padding leaves less room for the text', () => {
  assert.deepEqual(size(layout({ padding: 20, text: 'Hello world' }, 0, 0, 140)), [0, 0, 140, 80], '100 pixels are left inside, so two lines, plus 20 above and 20 below');
});
test('children are stacked inside the padding', () => {
  const page = layout({ padding: 10, children: [{ text: 'a' }, { padding: 5, text: 'b' }, { text: 'c' }] }, 0, 0, 120);
  assert.deepEqual(page.children.map(size), [[10, 10, 100, 20], [10, 30, 100, 30], [10, 60, 100, 20]]);
  assert.equal(page.height, 90);
});
test('a parent with text and children, somewhere on the page', () => {
  const box = layout({ padding: 10, text: 'title', children: [{ padding: 10, children: [{ text: 'deep' }] }] }, 100, 50, 200);
  assert.deepEqual(size(box), [100, 50, 200, 80]);
  assert.deepEqual(size(box.children[0].children[0]), [120, 90, 160, 20]);
});
test('a narrower window makes the same page taller', () => {
  const page: Box = { padding: 10, children: [{ text: 'x'.repeat(100) }, { text: 'y'.repeat(30) }] };
  assert.deepEqual([layout(page, 0, 0, 520).height, layout(page, 0, 0, 220).height], [80, 160]);
});
```

```ts solution
function layout(box: Box, x: number, y: number, available: number): Placed {
  const padding = box.padding ?? 0;
  const inside = available - 2 * padding;
  const perLine = Math.floor(inside / LETTER);
  let bottom = y + padding + Math.ceil((box.text ?? '').length / perLine) * LINE;
  const children: Placed[] = [];
  for (const child of box.children ?? []) {
    const placed = layout(child, x + padding, bottom, inside);
    children.push(placed);
    bottom += placed.height;
  }
  return { x, y, width: available, height: bottom + padding - y, children };
}
```

```ts wrong | Divides the total length by the width, as if half a letter could stand at the end of a line
function layout(box: Box, x: number, y: number, available: number): Placed {
  const padding = box.padding ?? 0;
  const inner = available - 2 * padding;
  let bottom = y + padding + Math.ceil(((box.text ?? '').length * LETTER) / inner) * LINE;
  const children = (box.children ?? []).map((c) => {
    const placed = layout(c, x + padding, bottom, inner);
    bottom += placed.height;
    return placed;
  });
  return { x, y, width: available, height: bottom + padding - y, children };
}
```

```ts wrong | Wraps the text at the outer width and lets it run into the padding
function layout(box: Box, x: number, y: number, available: number): Placed {
  const p = box.padding ?? 0;
  let bottom = y + p + Math.ceil((box.text ?? '').length / Math.floor(available / LETTER)) * LINE;
  const children = (box.children ?? []).map((c) => { const placed = layout(c, x + p, bottom, available - 2 * p); bottom += placed.height; return placed; });
  return { x, y, width: available, height: bottom + p - y, children };
}
```

```ts wrong | Puts every child at the same place, one on top of the other
function layout(box: Box, x: number, y: number, available: number): Placed {
  const p = box.padding ?? 0; const inside = available - 2 * p;
  const top = y + p + Math.ceil((box.text ?? '').length / Math.floor(inside / LETTER)) * LINE;
  const children = (box.children ?? []).map((c) => layout(c, x + p, top, inside));
  return { x, y, width: available, height: top + children.reduce((s, c) => s + c.height, 0) + p - y, children };
}
```

hint: Go down with the width, come back up with the height. Calling `layout` for a child does both for everything below it.
hint: Keep one variable with the lowest edge so far. Each child starts there and moves it down by its own height.
why: Changing one width can move everything after it, which is why layout is the step to avoid. A picture without a stated size shows this to every reader: when it arrives, its height changes, and the text below it jumps.

## code | cost | Do only the work that is needed
see: s21

This is the decision behind the figure at the top. Write `work(changes)`. It takes all the changes of one frame and returns the steps the browser must run, in this order and each at most once: `layout`, `paint`, `composite`.

- `left` and `width` change the geometry. They need all three steps.
- `color` changes pixels but moves nothing. It needs paint and composite.
- `transform` and `opacity` need only composite if the box has its own layer. If it shares a layer, that layer must be painted again first.

No changes mean no work. Then write `layerBytes(width, height, ratio)`, the price of a layer: 4 bytes for each pixel of the screen, where a screen with `ratio` 2 has two pixels in each direction for every CSS pixel.

```ts setup
type Step = 'layout' | 'paint' | 'composite';
interface Change { property: 'left' | 'width' | 'color' | 'transform' | 'opacity'; ownLayer: boolean }
```

```ts starter
function work(changes: Change[]): Step[] {
  return ['layout', 'paint', 'composite'];
}

function layerBytes(width: number, height: number, ratio: number): number {
  return width * height * 4;
}
```

```ts tests
const one = (property: Change['property'], ownLayer = false) => work([{ property, ownLayer }]);
test('moving a box with left or making it wider repeats everything', () => {
  assert.deepEqual(one('left'), ['layout', 'paint', 'composite']);
  assert.deepEqual(one('width', true), ['layout', 'paint', 'composite'], 'its own layer does not help, because the geometry has changed');
});
test('a new color skips layout', () => {
  assert.deepEqual(one('color'), ['paint', 'composite']);
  assert.deepEqual(one('color', true), ['paint', 'composite'], 'the pixels in its layer are still the old color');
});
test('transform and opacity are cheap only with a layer of their own', () => {
  for (const property of ['transform', 'opacity'] as const) {
    assert.deepEqual(one(property, true), ['composite'], property);
    assert.deepEqual(one(property, false), ['paint', 'composite'], `${property} without its own layer`);
  }
});
test('a frame does the work of all its changes once, in order', () => {
  const frame: Change[] = [{ property: 'opacity', ownLayer: true }, { property: 'color', ownLayer: false }, { property: 'color', ownLayer: true }];
  assert.deepEqual(work(frame), ['paint', 'composite']);
  assert.deepEqual(work([...frame, { property: 'left', ownLayer: false }]), ['layout', 'paint', 'composite']);
});
test('a frame without changes costs nothing', () => { assert.deepEqual(work([]), []); });
test('a layer over a whole phone screen takes almost 12 MB', () => {
  assert.equal(layerBytes(390, 844, 3), 11849760, '1,170 by 2,532 real pixels, 4 bytes each');
  assert.equal(layerBytes(100, 50, 1), 20000);
});
```

```ts solution
function work(changes: Change[]): Step[] {
  const steps: Step[] = [];
  const cheap = (c: Change) => (c.property === 'transform' || c.property === 'opacity') && c.ownLayer;
  if (changes.some((c) => c.property === 'left' || c.property === 'width')) steps.push('layout');
  if (changes.some((c) => !cheap(c))) steps.push('paint');
  if (changes.length) steps.push('composite');
  return steps;
}

function layerBytes(width: number, height: number, ratio: number): number {
  return width * ratio * height * ratio * 4;
}
```

```ts wrong | Believes that transform is always free
function work(changes: Change[]): Step[] {
  const steps: Step[] = [];
  if (changes.some((c) => c.property === 'left' || c.property === 'width')) steps.push('layout');
  if (changes.some((c) => c.property !== 'transform' && c.property !== 'opacity')) steps.push('paint');
  if (changes.length) steps.push('composite');
  return steps;
}
function layerBytes(width: number, height: number, ratio: number): number { return width * ratio * height * ratio * 4; }
```

```ts wrong | Believes that a box with its own layer never has to be painted
function work(changes: Change[]): Step[] {
  const steps: Step[] = [];
  if (changes.some((c) => c.property === 'left' || c.property === 'width')) steps.push('layout');
  if (steps.length || changes.some((c) => !c.ownLayer)) steps.push('paint');
  if (changes.length) steps.push('composite');
  return steps;
}
function layerBytes(width: number, height: number, ratio: number): number { return width * ratio * height * ratio * 4; }
```

hint: Ask one question per step: does any change in this frame need it? The order then takes care of itself.
hint: Apply the ratio to the width and to the height.
why: A menu that slides in with `transform` on its own layer costs one cheap step per frame. The same menu moved with `left` repeats all three, 60 times a second. The second half of the task is the limit: giving every box a layer fills the graphics memory and makes the page slower.

## code | composite | Blend the layers into pixels
see: s22

At the end, the layers become one picture. The browser does this with the layers of a page, and the window system does it again with the windows on your desktop.

Write `pixel(x, y, layers)`, which returns the color of one pixel as `[red, green, blue]`. Start with black, `[0, 0, 0]`. Go through the layers from the lowest `z` to the highest, and for each one that covers the pixel, blend: `new = layer * opacity + below * (1 - opacity)`. With equal `z`, the later one in the list is on top. A layer covers its left and top edge, but not its right and bottom edge.

The tests call your function for many pixels in any order, like a graphics processor that computes thousands at a time. So it must not remember anything between two calls or change the list.

```ts setup
type Color = [number, number, number];
interface Layer { x: number; y: number; width: number; height: number; z: number; color: Color; opacity: number }
```

```ts starter
function pixel(x: number, y: number, layers: Layer[]): Color {
  return layers[0]?.color ?? [0, 0, 0];
}
```

```ts tests
const page: Layer = { x: 0, y: 0, width: 100, height: 100, z: 0, color: [255, 255, 255], opacity: 1 };
const card: Layer = { x: 20, y: 20, width: 40, height: 30, z: 1, color: [200, 0, 0], opacity: 1 };
const shade: Layer = { x: 0, y: 0, width: 100, height: 100, z: 2, color: [0, 0, 0], opacity: 0.5 };
test('the top layer hides what is below it', () => {
  assert.deepEqual(pixel(30, 30, [page, card]), [200, 0, 0]); assert.deepEqual(pixel(5, 5, [page, card]), [255, 255, 255]);
});
test('z decides, not the order of the list', () => { assert.deepEqual(pixel(30, 30, [card, page]), [200, 0, 0]); });
test('with equal z, the later one is on top', () => {
  assert.deepEqual(pixel(30, 30, [card, { ...card, color: [0, 0, 200] }]), [0, 0, 200]);
});
test('a half transparent shade darkens everything', () => {
  assert.deepEqual(pixel(30, 30, [shade, page, card]), [100, 0, 0]); assert.deepEqual(pixel(5, 5, [shade, page, card]), [127.5, 127.5, 127.5]);
});
test('the right and the bottom edge are outside', () => {
  assert.deepEqual([pixel(59, 49, [page, card])[1], pixel(60, 49, [page, card])[1], pixel(59, 50, [page, card])[1]], [0, 255, 255]);
});
test('no layer at all is black', () => { assert.deepEqual(pixel(500, 500, [page]), [0, 0, 0]); });
test('pixels can be computed in any order, and the list stays as it was', () => {
  const layers = [shade, card, page]; const copy = [...layers];
  const all = Array.from({ length: 400 }, (_, i) => [(i % 20) * 5, Math.floor(i / 20) * 5] as const);
  const there = all.map(([x, y]) => pixel(x, y, layers)); const back = [...all].reverse().map(([x, y]) => pixel(x, y, layers)).reverse();
  assert.deepEqual(there, back); assert.ok(layers.every((l, i) => l === copy[i]), 'the list was reordered: sort a copy');
});
test('the left and the top edge are inside, and one step before them is not', () => {
  assert.deepEqual([pixel(20, 20, [page, card])[1], pixel(19, 30, [page, card])[1], pixel(30, 19, [page, card])[1]], [0, 255, 255]);
});
```

```ts solution
function pixel(x: number, y: number, layers: Layer[]): Color {
  let color: Color = [0, 0, 0];
  for (const layer of [...layers].sort((a, b) => a.z - b.z)) {
    const covers = x >= layer.x && x < layer.x + layer.width && y >= layer.y && y < layer.y + layer.height;
    if (!covers) continue;
    const mix = (i: number) => layer.color[i] * layer.opacity + color[i] * (1 - layer.opacity);
    color = [mix(0), mix(1), mix(2)];
  }
  return color;
}
```

```ts wrong | Takes the top layer and ignores that it is half transparent
function pixel(x: number, y: number, layers: Layer[]): Color {
  const hit = [...layers].sort((a, b) => a.z - b.z).filter((l) => x >= l.x && x < l.x + l.width && y >= l.y && y < l.y + l.height);
  return hit.length ? hit[hit.length - 1].color : [0, 0, 0];
}
```

```ts wrong | Blends in the order of the list instead of from bottom to top
function pixel(x: number, y: number, layers: Layer[]): Color {
  let color: Color = [0, 0, 0];
  for (const l of layers) {
    if (x < l.x || x >= l.x + l.width || y < l.y || y >= l.y + l.height) continue;
    color = color.map((c, i) => l.color[i] * l.opacity + c * (1 - l.opacity)) as Color;
  }
  return color;
}
```

hint: `[...layers].sort((a, b) => a.z - b.z)` sorts a copy. Equal values keep their order.
hint: Carry one color from layer to layer. Each layer changes it or leaves it alone.
why: No pixel needs to know about its neighbor, so a screen with two million of them is two million small, equal jobs. That is what a graphics processor is made for, and it is why this last step can run for every frame when the ones before it cannot.

## code | thrash | Stop a script from repeating layout
see: s24

The page is on screen, and a script runs: every card in a row should be as tall as the tallest one. The browser is lazy, so writing a height only marks the page as changed. But when the script then **reads** a height, the browser must run layout first, because the old answer could be wrong.

The function below gives the right result and runs layout once per card. Rewrite `equalize(page)` so that layout runs at most once. It still returns the total height of all cards after the change. If the cards already have the same height, it must not cause any layout.

`page.height(i)` reads, `page.setHeight(i, value)` writes, and `page.count` is the number of cards.

```ts setup
class Page {
  layouts = 0;
  private changed = false;
  private heights: number[];
  constructor(...heights: number[]) { this.heights = heights; }
  get count() { return this.heights.length; }
  height(i: number): number {
    if (this.changed) { this.layouts += 1; this.changed = false; }
    return this.heights[i];
  }
  setHeight(i: number, value: number) { this.heights[i] = value; this.changed = true; }
}
```

```ts starter
function equalize(page: Page): number {
  let total = 0;
  for (let i = 0; i < page.count; i += 1) {
    let tallest = 0;
    for (let j = 0; j < page.count; j += 1) tallest = Math.max(tallest, page.height(j));
    page.setHeight(i, tallest);
    total += page.height(i);
  }
  return total;
}
```

```ts tests
const heights = (page: Page) => Array.from({ length: page.count }, (_, i) => page.height(i));
test('all cards end up as tall as the tallest', () => {
  const page = new Page(120, 80, 200, 90);
  assert.equal(equalize(page), 800, 'the total after the change');
  assert.deepEqual(heights(page), [200, 200, 200, 200]);
});
test('fifty cards cause at most one layout', () => {
  const page = new Page(...Array.from({ length: 50 }, (_, i) => 100 + i));
  equalize(page); page.height(0);
  assert.ok(page.layouts <= 1, `layout ran ${page.layouts} times; do all the reading before the first write`);
});
test('cards that are already equal cause no layout at all', () => {
  const page = new Page(150, 150, 150);
  assert.equal(equalize(page), 450); page.height(0);
  assert.equal(page.layouts, 0, 'writing the value that is already there still marks the page as changed');
});
test('an empty row is no problem', () => { assert.equal(equalize(new Page()), 0); });
```

```ts solution
function equalize(page: Page): number {
  const heights = Array.from({ length: page.count }, (_, i) => page.height(i));
  const tallest = Math.max(0, ...heights);
  heights.forEach((height, i) => {
    if (height !== tallest) page.setHeight(i, tallest);
  });
  return tallest * page.count;
}
```

```ts wrong | Finds the tallest first, but still reads each height again after writing it
function equalize(page: Page): number {
  let tallest = 0; let total = 0;
  for (let i = 0; i < page.count; i += 1) tallest = Math.max(tallest, page.height(i));
  for (let i = 0; i < page.count; i += 1) { page.setHeight(i, tallest); total += page.height(i); }
  return total;
}
```

```ts wrong | Writes every card, even when nothing needs to change
function equalize(page: Page): number {
  const heights = Array.from({ length: page.count }, (_, i) => page.height(i));
  const tallest = Math.max(0, ...heights);
  heights.forEach((_, i) => page.setHeight(i, tallest));
  return tallest * page.count;
}
```

hint: First a loop that only reads, then a loop that only writes.
hint: You know the total without asking: every card is as tall as the tallest one.
why: This fault is called layout thrashing, and it hides well, because each line looks harmless. With one layout of 4 ms, fifty cards cost 200 ms, and the page freezes for that long while the reader scrolls. Reading first and writing afterwards brings it back to 4.
