# 0i isometric kit — snippets for converters

The shapes below are meant to be **pasted inline** into a figure's `<svg>`.
External `<use href="iso-symbols.svg#…">` is restricted under `file://`, so
inline geometry is the portable route; `iso-symbols.svg` is the canonical copy
and also works when the page is served over http.

Load `shared/iso/iso.css` after `components.css`. It supplies every face fill,
stroke, label and flow-path style; **never write inline colours**.

## Projection

Axes are at 30°, with one grid unit:

- `x` → `(+26, +15)`
- `y` → `( −26, +15)`
- `z` → `(0, −30)` (up)

The standard cube is the footprint of one `x` and one `y` unit: a **60 × 35**
top diamond with a **30px** drop. Its top-face centre is the local origin
`(0, 0)`, so `translate(x y)` positions the *centre of the lid*, not the corner.

| Face | Points (local coordinates) |
|---|---|
| top | `0,-17.5 30,0 0,17.5 -30,0` |
| left | `-30,0 0,17.5 0,47.5 -30,30` |
| right | `0,17.5 30,0 30,30 0,47.5` |
| shadow | ellipse `cx="0" cy="37" rx="29" ry="7"` |

Three tones come from the role token: top is 28% role + card, left 48%, right
68%. Strokes are 1.5px ink with `vector-effect: non-scaling-stroke`, so a 0.75
copy stays crisp.

## Role classes

Put one on the outer `<g>`: `iso-role-client`, `-edge`, `-service`,
`-data`, `-queue`, `-security`, `-fault`, `-ai`, `-neutral`. They map to
`--fig-*` / `--tag-*` tokens in both themes. Omit the class for the default
sand role.

## Placing a label pill

The pill is paper fill, a 1px ink rim and mono 11px text. Put it under the
shape, with `dominant-baseline="central"` to centre the text in the pill:

```html
<g class="pill-tag"><rect x="-30" y="52" width="60" height="20" rx="10"/><text x="0" y="62" dominant-baseline="central">database</text></g>
```

## Drawing an iso connector

Use `.flow-path` plus an optional role class. It is dashed from page load and
flows under `html.zi-motion`, stops under reduced motion and in print:

```html
<path class="flow-path sig" d="M30 0H90"/>
```

## Symbols

For every symbol: the standard block, then the same block at **0.75 scale**
(`scale(.75)` after the translate). Replace `x y` with the lid centre you want.

### `iso-box` — a plain crate; the small diamond is its lid seam

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-box" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-14 0 0 -7 14 0 0 7Z"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-box" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-14 0 0 -7 14 0 0 7Z"/></g>
</g>
```

### `iso-db` — a database: cylinder rim and two band edges on the top face

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-db" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><ellipse cx="0" cy="-2" rx="13" ry="5.5"/><path d="M-13 -2v8c0 3 5.8 5.5 13 5.5S13 9 13 6v-8M-13 2c0 3 5.8 5.5 13 5.5S13 5 13 2"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-db" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><ellipse cx="0" cy="-2" rx="13" ry="5.5"/><path d="M-13 -2v8c0 3 5.8 5.5 13 5.5S13 9 13 6v-8M-13 2c0 3 5.8 5.5 13 5.5S13 5 13 2"/></g>
</g>
```

### `iso-server` — a rack: three stacked slots with indicator dots

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-server" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-12 -9h24M-12 -3h24M-12 3h24"/><circle cx="-8" cy="-9" r="1"/><circle cx="-8" cy="-3" r="1"/><circle cx="-8" cy="3" r="1"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-server" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-12 -9h24M-12 -3h24M-12 3h24"/><circle cx="-8" cy="-9" r="1"/><circle cx="-8" cy="-3" r="1"/><circle cx="-8" cy="3" r="1"/></g>
</g>
```

### `iso-screen` — a browser window with a stand

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-screen" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><rect x="-15" y="-9" width="30" height="15" rx="2"/><path d="M-5 10h10"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-screen" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><rect x="-15" y="-9" width="30" height="15" rx="2"/><path d="M-5 10h10"/></g>
</g>
```

### `iso-device` — a phone with a home mark

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-device" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><rect x="-8" y="-12" width="16" height="24" rx="3"/><path d="M-3 8h6"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-device" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><rect x="-8" y="-12" width="16" height="24" rx="3"/><path d="M-3 8h6"/></g>
</g>
```

### `iso-user` — a person: head and shoulders

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-user" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><circle cx="0" cy="-6" r="5"/><path d="M-10 10c0-5.5 4.5-9 10-9s10 3.5 10 9"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-user" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><circle cx="0" cy="-6" r="5"/><path d="M-10 10c0-5.5 4.5-9 10-9s10 3.5 10 9"/></g>
</g>
```

### `iso-queue` — three messages waiting in a row

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-queue" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-18 -1 -12 -4.5 -6 -1 -12 2.5Z M-6 -1 0 -4.5 6 -1 0 2.5Z M6 -1 12 -4.5 18 -1 12 2.5Z"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-queue" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-18 -1 -12 -4.5 -6 -1 -12 2.5Z M-6 -1 0 -4.5 6 -1 0 2.5Z M6 -1 12 -4.5 18 -1 12 2.5Z"/></g>
</g>
```

### `iso-cloud` — an outline cloud sitting on the lid

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-cloud" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-16 6c-5 0-7-4-5-8 1-3 5-5 8-3C-9 -9 -5 -12 -1 -11c4 1 6 4 5 8 4 0 7 3 6 7-1 3-4 4-8 4h-18"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-cloud" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-16 6c-5 0-7-4-5-8 1-3 5-5 8-3C-9 -9 -5 -12 -1 -11c4 1 6 4 5 8 4 0 7 3 6 7-1 3-4 4-8 4h-18"/></g>
</g>
```

### `iso-lock` — a padlock: shackle, body and keyhole

Standard (60 × 35 footprint, 30px drop):

```html
<g class="iso iso-lock" transform="translate(x y)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-9 -2v-6a9 9 0 0 1 18 0v6"/><rect x="-12" y="-2" width="24" height="16" rx="3"/><circle cx="0" cy="5" r="2"/><path d="M0 7v3"/></g>
</g>
```

At 0.75 scale (45 × 26.25 footprint, 22.5px drop):

```html
<g class="iso iso-lock" transform="translate(x y) scale(.75)">
  <ellipse class="iso-shadow" cx="0" cy="37" rx="29" ry="7"/>
  <polygon class="iso-top" points="0,-17.5 30,0 0,17.5 -30,0"/>
  <polygon class="iso-left" points="-30,0 0,17.5 0,47.5 -30,30"/>
  <polygon class="iso-right" points="0,17.5 30,0 30,30 0,47.5"/>
  <g class="iso-glyph"><path d="M-9 -2v-6a9 9 0 0 1 18 0v6"/><rect x="-12" y="-2" width="24" height="16" rx="3"/><circle cx="0" cy="5" r="2"/><path d="M0 7v3"/></g>
</g>
```


## Grid pattern

For a stage background, inline the `<pattern>` from `iso-symbols.svg` and
paint a rectangle with it, or let `iso.css` draw the equivalent gradient on
`.zi-stage` (figure stages only, not legacy `.stage`):

```html
<svg class="iso-bg" aria-hidden="true"><defs><pattern id="zi-iso" width="28" height="14" patternUnits="userSpaceOnUse"><path d="M0 7 14 0 28 7 M0 7 14 14 28 7" fill="none" stroke="currentColor" stroke-width=".8" style="opacity:var(--iso-opacity,.3)"/></pattern></defs><rect width="100%" height="100%" fill="url(#zi-iso)"/></svg>
```

## Worked example — before / after

**Source:** `projects/system-design/src/chapters/what-is-system-design.html#fig-loop`.

Before, each step was a flat `<rect class="n" x="6" y="20" width="110" height="60" rx="6">`
with two lines of text inside it, and the six boxes were joined by short straight
``<path class="e" d="M116 50H125"/>``-style connectors.

After, each step is an isometric box from the `iso-box` snippet, placed so its
lid centre is at `(x, 72)` for `x` in `61, 180, 299, 418, 537, 656`. The two
text lines stay at the same font size (now both above the box, so the dashed
loop-back path has a clear channel underneath), the connectors become
`.flow-path.sig`, and the return arrow becomes `.flow-path.async`. The viewBox
grew from `720 × 168` to `720 × 200` to make room for the extruded faces.

The conversion changed **only** shapes, paths, positions and the viewBox: all
seven `data-s` groups, both `<title>`/`<desc>` strings, every `<text>`
string, the ids, the ARIA labels, the `<ol class="steps">` and the caption are
byte-for-byte identical. See the source file for the result.
