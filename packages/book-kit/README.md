# Book kit

One static-site build shared by the three Node books. It is the SQL and NoSQL
build (the superset); features a book does not use are switched off in that
book's `book.config.json`, so each book produces exactly the same pages as it
did before the kit existed.

## Use

Each project keeps a three-line wrapper:

```js
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBook } from '../../packages/book-kit/build.mjs';

await buildBook({ root: path.dirname(fileURLToPath(import.meta.url)) });
```

`--out`, `--only`, `--strict` and `SITE_URL` keep working: the kit reads them
from `process.argv` / `process.env` (the caller may also pass `outDir`,
`siteUrl` and `strict` directly).

## What the kit owns

`assets/book.js` (the shared core), `assets/figures.js` and `assets/book.css`
(the Behind the Login / SQL version) are copied into every book's output. No
book keeps its own copy.

Every page emits the shared top bar from `shared/components.css`: ☰ opens the
site drawer (`[data-zi-drawer-open]`), `0i` goes to the site home, the book name
goes to the book home, and `[data-zi-search]` opens the one ⌘K palette. The
drawer carries the five books and one compact `.zi-booklinks` "This book"
list, repeated at the top of the lesson tree. Theme toggling uses
`[data-zi-theme-toggle]`; `shared/zi.js` owns the drawer and theme behaviour,
and `shared/search/palette.js` owns the search trigger's name, the shortcut
chip and the palette itself (it injects its own stylesheet on first open).

- The browser storage prefix comes from `<html data-store="sd|btl|rd">`. Keys
  are `sd-last`, `btl-last`, `rd-last` (saved position with a `ts` timestamp,
  read by the home continue card), `*-pos`, `*-quiz`, … ; `book-theme` stays shared.
  The old `*-read` keys are no longer written. The removed reader
  highlight/notes feature left no storage keys behind; authored
  `<aside class="mine">` notes stay in their chapters.
- System Design's calculators live in its own
  `src/assets/calculators.js`, loaded after `book.js`. The shared core exposes
  `window.BookKit` (and the older alias `window.BOOK_HELPERS`) with the helpers
  the widgets use.
- System Design's CSS differences live in `src/assets/book-extra.css`, loaded
  after the shared `book.css`.
- `figures.js` handles `x-seq` scenes and `swap` figures for every book; a book
  without those classes is unaffected.

## Home-page markup (the shared reference)

`indexPage()` is the format the other book homes copy. The block order and the
classes below are stable; changing them changes `scripts/check-shell.cjs`'s
"homes look the same" check and the AI home that mirrors them:

1. `<header class="hero zi-chead">` — `.zi-crumbs`, `.tag-row`,
   `.zi-title-row h1`, `.sub.zi-lede`, `.byline` (when there is an author),
   `.intro`, `.statline`, `.strip` of `.dchip.zi-chip` part chips, `.actions`
   with `.btn` / `.btn.ghost`, `.status`.
2. `.resume` cards `#continue-card` and `#again-card` (both hidden until used).
3. `<section class="section map" id="map" aria-labelledby="map-h">` —
   `.section-head` with `h2#map-h` and `.link`, then `.map-scroll`.
4. `<section class="section" aria-label="Browse by topic">` — `.section-head`
   with a `.link`, then `.toc.topic-grid#contents` holding one
   `section.part.zi-panel#part-*` per part with `.part-head`, `.blurb` and
   `ol.chapters`.
5. The footer from `siteFooter()`.

NAV6 R1 adds only the shared theme snippet in `<head>`; R4 adds `id="map"` to
the map section and points System Design's Map menu item at `index.html#map`.
No home class name changed.

## `kit` options in a book's `book.config.json`

Every option is optional; the default is the SQL-and-NoSQL behaviour unless
stated otherwise. Each option exists to preserve a book's previous output or
to declare a book-specific asset — none of them changes chapter prose.

| Option | Meaning | Used by |
|---|---|---|
| `storePrefix` | Prefix for browser storage keys (`sd`, `btl`, `rd`); written as `<html data-store>`. | all three |
| `book` | Value written as `<html data-book>` so `tokens.css` can set the book colour. Defaults to the project folder name. | none (all use the default) |
| `logo` | Brand-mark SVG string in the top bar and footer. | SD, BtL (SQL uses the default database mark) |
| `contentsLabel` | Text of the "contents" link in the sidebar and the "Back to" pager link. Defaults to `Contents and map`. | SD, BtL (`Contents and system map`) |
| `stageMeta` | Chapter meta field used for the stage/level chip: `stage` (BtL) or `level` (SQL). Absent means no chip (SD). | BtL, SQL |
| `stagePrefix` | Text prepended to that chip's value: `WorkSphere ` for BtL, empty for SQL. | BtL, SQL |
| `styles` | Extra stylesheets in `assets/`, linked after `book.css`. | SD `book-extra.css`, SQL `rd.css` |
| `scripts` | Extra scripts in `assets/`, loaded after `book.js`. SD's `calculators.js` is only included on pages that contain a calculator widget. | SD `calculators.js`, BtL `btl.js`, SQL `btl.js` + `sqlbox.js` |
| `assets` | Files/folders copied from `src/assets/` into `assets/`. Fonts now come from `shared/fonts/`, so this list no longer contains `fonts`. | all three |
| `legacyIntro`, `legacyMapTitle`, `legacyMapBlurb` | Home-page text for books whose old build hardcoded it and which have no `intro` / `mapTitle` / `mapBlurb` config keys. | SD, BtL |
| `allPublishedStatus` | Set `false` to keep the old "N of M chapters are published" status on a fully published book. | SD |
| `exampleLabel` (top-level config key) | Label for the example in a richer glossary entry. | SQL `In Jhuri`, BtL `In WorkSphere` |
| `sqlKeywordsFull` | Use the extended SQL keyword highlighter. | SQL |
| `langNamesFull` | Add `json`, `mongo`, `redis`, `text` language badges and highlighting. | SQL |
| `codeKindsFull` | Add `session`, `slow`, `fast` code-kind badges. | SQL |
| `highlightRedis` | Highlight Redis CLI sessions. | SQL |
| `decodeCodeEntities` | Decode HTML entities before highlighting code. | SQL, BtL |
| `highlightHttp` | Highlight HTTP traces. Set `false` for SD's older pipeline. | SD sets `false` |
| `markLines` | Tint ✗/✓ code lines. Set `false` for SD's older pipeline. | SD sets `false` |
| `codeAttrs` | Set `false` to use System Design's older code-block form (only `data-title`, no badges or decoding). | SD |
| `xSeq` | Set `false` when a book has no `x-seq` markup. | SD |
| `assets` under `kit` | See above. | all |
| `sharedBase` | Path prefix for shared assets, ending in `/`. Defaults to `shared/` for a standalone `node build.mjs` (the kit then copies the repository's `shared/` beside the output). The site build passes `SITE_SHARED_BASE=../shared/` instead, so there is one copy at the site root. The caller may also pass `sharedBase` to `buildBook()`. | all, from the site build |
| D2 shared layer | Every page preloads the two 400-weight fonts, links `${sharedBase}fonts.css`, `tokens.css`, `base.css` and `components.css`, and loads `${sharedBase}zi.js` and `${sharedBase}search/palette.js` (deferred) before `assets/book.css`. Not configurable, so all books get the same design layer. | all three |

Features detected from the book's sources, not configured:

- `src/glossary/` → richer glossary entries (`glossExtra`, `glossId`, `dt id`).
  SD has no such folder, so its glossary page is unchanged.
- `src/results/` → runnable SQL results and `x-rows` figures
  (`renderResult`, `renderRows`, `resultsFor`, `highlightRedis`). Only SQL has it.
- `src/assets/widgets/<slug>.js` → a per-chapter widget script in the page tail.
- `src/data/*.sql` → copied to `assets/data/` for the Run buttons.

## Outputs and checks

The kit writes the HTML pages, `assets/search-index.js` (the full book index
read by the shared search-index builder but no longer loaded by pages), a small
`assets/xref-index.js` with chapter records only for the hover preview,
`.nojekyll`, and — when a site URL is known — `sitemap.xml` and `robots.txt`.
It runs the same
internal-link, duplicate-id, duplicate-term and figure-plan checks as before,
and prints the same build summary.
