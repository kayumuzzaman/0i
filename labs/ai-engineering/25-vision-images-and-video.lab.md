---
title: Price an invoice image and check what was read from it
minutes: 35
goal: Compute image tokens with the tile rule, put boxes back on the page, refuse broken ones and know what provenance can tell you.
---
Scanned invoices arrive at Kestrel as images. Before you send thousands of them to a vision model you want to know the price, and before you trust a total you want to see where on the page it came from.

The detections are written by hand. No image is read and no model is called.

## code | tiles | Count the tokens
see: mental-model

Write `imageTokens(width, height)` for the dated gpt-4o / gpt-4.1 high-detail EXAMPLE rule:

1. If either side is over 2048, scale the image down to fit a 2048 × 2048 square.
2. Then, if the shortest side is over 768, scale it down so the shortest side is 768. Round the other side down.
3. Count 512 × 512 tiles (a part of a tile counts as one). The cost is 85 + 170 per tile.

```ts setup
// Sizes in the tests divide cleanly in step 1.
```

```ts starter
function imageTokens(width: number, height: number): number {
  return 85 + 170 * Math.ceil(width / 512) * Math.ceil(height / 512);
}
```

```ts tests
test('a 2048 square costs 4 tiles, not 16', () => {
  assert.equal(imageTokens(2048, 2048), 765);
});
test('a small image is not scaled up', () => {
  assert.equal(imageTokens(512, 512), 255);
  assert.equal(imageTokens(600, 400), 425);
});
test('both resize steps apply to a tall scan', () => {
  assert.equal(imageTokens(2048, 4096), 1105, '1024 x 2048, then 768 x 1536');
});
test('a long strip is fitted to the square first', () => {
  assert.equal(imageTokens(1024, 4096), 765, '512 x 2048');
});
test('the other side is rounded down', () => {
  assert.equal(imageTokens(800, 1067), 765, '768 x 1024.32 becomes 768 x 1024, which is 2 x 2 tiles');
});
```

```ts solution
function imageTokens(width: number, height: number): number {
  const fit = Math.min(1, 2048 / Math.max(width, height));
  let w = Math.floor(width * fit);
  let h = Math.floor(height * fit);
  const short = Math.min(w, h);
  if (short > 768) {
    w = Math.floor((w * 768) / short);
    h = Math.floor((h * 768) / short);
  }
  return 85 + 170 * Math.ceil(w / 512) * Math.ceil(h / 512);
}
```

```ts wrong | Skips the step that shrinks the shortest side
function imageTokens(width: number, height: number): number {
  const fit = Math.min(1, 2048 / Math.max(width, height));
  return 85 + 170 * Math.ceil((width * fit) / 512) * Math.ceil((height * fit) / 512);
}
```

hint: `Math.min(1, 2048 / longest)` is the first scale. It never enlarges.
why: A naive count says 2,805 tokens for the 2048 square. A cost model that is wrong by that much will mislead your budget.

## code | boxes | Put the box back on the page
see: mental-model

The model returns `[y_min, x_min, y_max, x_max]` on a 0 to 1000 scale. Write `toPixels(box, width, height)` returning `{ left, top, right, bottom }` in pixels, rounded to whole numbers. Return `null` for a box that has a value outside 0 to 1000, or whose maximum is not greater than its minimum on either axis.

```ts setup
type Box = [number, number, number, number];
```

```ts starter
function toPixels(box: Box, width: number, height: number) {
  const [a, b, c, d] = box;
  return { left: a, top: b, right: c, bottom: d };
}
```

```ts tests
test('the vendor box lands where the vendor is printed', () => {
  assert.deepEqual(toPixels([50, 100, 80, 480], 2000, 3000), { left: 200, top: 150, right: 960, bottom: 240 });
});
test('a box beyond the canvas is refused', () => {
  assert.equal(toPixels([0, 0, 1200, 1500], 800, 600), null);
  assert.equal(toPixels([-5, 0, 10, 10], 800, 600), null);
});
test('inverted and empty boxes are refused', () => {
  assert.equal(toPixels([80, 100, 50, 480], 800, 600), null);
  assert.equal(toPixels([50, 100, 80, 100], 800, 600), null);
});
test('a box may cover the whole page, and pixels are rounded', () => {
  assert.deepEqual(toPixels([0, 0, 1000, 1000], 800, 600), { left: 0, top: 0, right: 800, bottom: 600 });
  assert.deepEqual(toPixels([333, 333, 667, 667], 100, 100), { left: 33, top: 33, right: 67, bottom: 67 });
});
```

```ts solution
function toPixels(box: Box, width: number, height: number) {
  const [y0, x0, y1, x1] = box;
  if (box.some((v) => v < 0 || v > 1000) || y1 <= y0 || x1 <= x0) return null;
  return {
    left: Math.round((x0 * width) / 1000), top: Math.round((y0 * height) / 1000),
    right: Math.round((x1 * width) / 1000), bottom: Math.round((y1 * height) / 1000),
  };
}
```

```ts wrong | Reads the box as x first
function toPixels(box: Box, width: number, height: number) {
  const [x0, y0, x1, y1] = box;
  if (box.some((v) => v < 0 || v > 1000) || y1 <= y0 || x1 <= x0) return null;
  return {
    left: Math.round((x0 * width) / 1000), top: Math.round((y0 * height) / 1000),
    right: Math.round((x1 * width) / 1000), bottom: Math.round((y1 * height) / 1000),
  };
}
```

hint: y comes first in this convention. Multiply x by the width and y by the height.
why: A box that lets a reviewer see the source of a number is only useful if it lands on the right words. Other providers order the values differently, so check yours.

## sort | provenance | What can each check tell you?
see: mental-model
Which mechanism answers each question?
item: Read the signed record of which tool produced or edited this file || C2PA manifest || The manifest travels with the file and its signature shows tampering.
item: The metadata was stripped by a re-upload, but the generator watermarks its pixels || Watermark detector || SynthID sits in the content itself and needs its detector.
item: A scanned supplier invoice has no manifest and no watermark, so is it genuine? || Neither can say || Absence of a mark is not evidence that a person made it.
item: Show a reviewer who signed the claim that this image was edited || C2PA manifest || Signed assertions name the signer; a watermark does not carry that record.
item: Is the total on this genuine photo the correct amount? || Neither can say || Provenance is about origin and edits, never about whether the content is true.
why: These checks reduce doubt about origin. None of them replaces validating the values you extract.
