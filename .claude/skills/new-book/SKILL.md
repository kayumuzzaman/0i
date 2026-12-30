---
name: new-book
description: Add a new book to Zero Index, or add a new page type to an existing book. Use when asked to scaffold a book, register a sixth book, add a chapter/glossary/map/practice/run-the-code page type, or check a new book against the shell v3 contract.
---

# Add a book to Zero Index

Sources of truth, in this order: `shared/SHELL.md` (the **"NAV5 — shell
v3"** section at the top is authoritative; the NAV4 sections below it are the
record of shell v2), the NAV5 `CONTRACTS.md` / `PLAN-5.md` bundle supplied with
the build task (§3–§4 for names, anchors and markup; §2 for R1–R6 and O1–O9;
§4 for layout, code rules and this skill's requirements), `packages/book-kit/README.md`
(the Node book build), and `templates/book/` (the scaffold). The markup quoted
below is copied from built pages and the shell fixtures
`scripts/fixtures/shell.html` (chapter, with Listen) and
`scripts/fixtures/shell-home.html` (book home, with `#contents` and
`#how-to-use`). Generators emit it; a writer never hand-codes the bar, menu or
footer.

> **Shell v3 (NAV5) supersedes shell v2.** There is no always-visible left
> panel: the ☰ menu is the only navigation at every width. If any older note
> below or in the NAV4 sections of `SHELL.md` describes `.zi-shell`,
> `aside.zi-side`, a sidebar, a second `.zi-booklinks` group, sessionStorage
> part memory or 56rem figures, this document wins.

## 1. When to use it

- A **new book**: copy `templates/book/` to `projects/<book-id>/`, write the
  sources, register the book everywhere, run the checks.
- A **new page type in an existing book**: a chapter, a glossary, a map or
  practice page, an "about / how to read" page, or a run-the-code guide. Use the
  same shell and the same page skeleton; do not invent a new layout.
- A **review** of a book or page type against shell v3: walk §5 and record each
  check with its output.

Use `reference/registration.md` for the exact edit in every registration file
and `reference/checklist.md` as the tickable order of work.

## 2. The contract

### 2.1 Page skeleton and shared layer

Source order is **bar → drawer → main → footer**. There is **no**
`<div class="zi-shell">` and **no** `<aside class="zi-side">`: the menu
(`#zi-drawer`) is the only navigation panel at every width, and `.zi-main` is
centred in the full viewport. `id="main"` is the skip target and the focus
target after a back-to-top click. Load this shared layer on **every** page,
with `zi.js` deferred:

```html
<link rel="preload" as="font" type="font/woff2" crossorigin href="../shared/fonts/atkinson-hyperlegible-latin-400-normal.woff2">
<link rel="preload" as="font" type="font/woff2" crossorigin href="../shared/fonts/jetbrains-mono-latin-400-normal.woff2">
<link rel="stylesheet" href="../shared/fonts.css">
<link rel="stylesheet" href="../shared/tokens.css">
<link rel="stylesheet" href="../shared/base.css">
<link rel="stylesheet" href="../shared/components.css">
<link rel="stylesheet" href="../shared/iso/iso.css">
<script src="../shared/zi.js" defer></script>
<script src="../shared/search/palette.js" defer></script>
```

Set `data-zi-book="<book-id>"` on `<html>` (the id used in `tokens.css`) and
`data-book="<book-id>"` for the accent colour. From a book page the shared
prefix is `../shared/`; the site build passes `SITE_SHARED_BASE=../shared/` to
the kit. `--bar-h` defaults to `56px`; there is no `.zi-shell` to set it on.

```html
<body class="is-chapter">
<a class="skip zi-skip" href="#main">Skip to content</a>
<header class="zi-bar zi-top" data-zi-bar> … ☰ · 0i / short name · search · theme … </header>
<nav class="zi-drawer" id="zi-drawer" aria-label="Site menu" hidden> … §2.2 … </nav>
<main class="zi-main" id="main" tabindex="-1"> … §2.3 … </main>
<footer class="zi-foot"> … §2.3 … </footer>
```

Emit exactly one bar, with no book-specific bar classes (`masthead`,
`book-link`, `zi-btn is-quiet zi-theme`) and no book-specific buttons. The bar
is `☰ · 0i / short name · search · theme` in all five books; the theme button
carries **both** icons and the same classes everywhere (§2.6). Do **not** emit
a back-to-top link or `id="top"`. `shared/zi.js` injects
`<button class="zi-totop" aria-label="Back to top">` on every page that loads it
and removes a legacy `a.zi-totop[href="#top"]` at startup. Do not hand-write
page-local scroll or highlight scripts: zi.js owns the floating button, the
single `.zi-booklinks` highlight per group, and revealing the current chapter
when the menu opens. **Generators own part open/closed state** (§2.2); zi.js
does not open, close or remember `<details>` state, so every page load starts
identically.

### 2.2 Menu (the only navigation)

Real markup from `scripts/fixtures/shell.html` (chapter page) — everything
lives in the single `#zi-drawer`, in this order: fixed head, the five books,
the separator, the book heading row, "This book", Contents, and the position
strip on chapter pages. `N` stands for the counts on the home page's cards, which
`build-site.mjs` takes from the books themselves; `check-site.mjs` fails when a drawer
shows another number:

```html
<nav class="zi-drawer" id="zi-drawer" aria-label="Site menu" hidden>
  <div class="zi-drawer-head"><span class="zi-drawer-title">Menu</span><button class="zi-iconbtn" type="button" aria-label="Close menu" data-zi-drawer-close><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l12 12M16 4 4 16"/></svg></button></div>
  <p class="zi-drawer-label">Five books</p>
  <ul class="zi-drawer-books">
    <li><a href="index.html" data-book="ai-engineering" aria-current="page"><span class="zi-mark" aria-hidden="true">0i</span><span><b>AI Engineering</b><small>N chapters · N projects</small></span></a></li>
    <li><a href="../system-design/index.html" data-book="system-design"><span class="zi-mark" aria-hidden="true">0i</span><span><b>System Design</b><small>N chapters</small></span></a></li>
    <li><a href="../sql-and-nosql/index.html" data-book="sql-and-nosql"><span class="zi-mark" aria-hidden="true">0i</span><span><b>SQL and NoSQL</b><small>N chapters</small></span></a></li>
    <li><a href="../authentication-and-security/index.html" data-book="authentication-and-security"><span class="zi-mark" aria-hidden="true">0i</span><span><b>Behind the Login</b><small>N chapters</small></span></a></li>
    <li><a href="../url-to-pixels/index.html" data-book="url-to-pixels"><span class="zi-mark" aria-hidden="true">0i</span><span><b>URL to Pixels</b><small>24 stages</small></span></a></li>
  </ul>
  <hr class="zi-menu-sep" aria-hidden="true">
  <div class="zi-side-head">
    <span class="zi-side-mark" aria-hidden="true">0i</span>
    <b class="zi-side-name">AI Engineering</b>
    <span class="zi-side-count">N chapters</span>
  </div>
  <nav class="zi-booklinks" aria-label="This book"><p class="zi-booklinks-label">This book</p><ul>
    <li><a href="index.html"><span class="zi-booklinks-ico" data-ico="overview" aria-hidden="true"></span><span>Overview</span></a></li>
    <li><a href="index.html#contents"><span class="zi-booklinks-ico" data-ico="contents" aria-hidden="true"></span><span>Contents</span></a></li>
    <li><a href="index.html#how-to-use"><span class="zi-booklinks-ico" data-ico="howto" aria-hidden="true"></span><span>How to read this book</span></a></li>
    <li><a href="run-the-code.html"><span class="zi-booklinks-ico" data-ico="run" aria-hidden="true"></span><span>Run the code</span></a></li>
    <li><a href="appendix/b-glossary.html"><span class="zi-booklinks-ico" data-ico="glossary" aria-hidden="true"></span><span>Glossary</span></a></li>
    <li><a href="hld-maps.html"><span class="zi-booklinks-ico" data-ico="map" aria-hidden="true"></span><span>Map</span></a></li>
    <li><a href="capstone.html"><span class="zi-booklinks-ico" data-ico="capstone" aria-hidden="true"></span><span>Capstone</span></a></li>
    <li><a href="https://codespaces.new/kayumuzzaman/0i?devcontainer_path=.devcontainer/ai-engineering/devcontainer.json" aria-label="Open in Codespaces" title="Open in Codespaces"><span class="zi-booklinks-ico" data-ico="codespaces" aria-hidden="true"></span><span>Open in Codespaces</span></a></li>
  </ul></nav>
  <nav class="zi-side-toc" aria-label="Contents">
    <h2 class="zi-side-toc-label">Contents</h2>
    <details class="zi-side-part" data-part="0">
      <summary><span class="zi-side-part-name">Part 0 · Orientation</span><span class="zi-side-part-meta">Part 0 · 3 chapters</span></summary>
      <ol><li><a href="chapters/01-what-an-ai-engineer-does.html">1 · What an AI engineer does</a></li></ol>
    </details>
    <details class="zi-side-part" data-part="2" open>
      <summary><span class="zi-side-part-name">Part II · Working with models</span><span class="zi-side-part-meta">Part II · 3 chapters</span></summary>
      <ol>
        <li><a class="zi-side-overview" href="#models">Part overview</a></li>
        <li><a href="chapters/07-calling-models.html" aria-current="page">7 · Calling models: APIs and SDKs</a></li>
      </ol>
    </details>
  </nav>
  <p class="zi-side-pos">You are on <b>7</b> / 43</p>
</nav>
```

Rules:

- The **separator** `<hr class="zi-menu-sep" aria-hidden="true">` sits between
  the five-book list and the `.zi-side-head` row. SHELL styles it (1px accent
  rule, short heavier tab, 20px above / 16px below). Do not style it locally.
- `.zi-side-head` is a heading row: the `.zi-side-mark` (`0i`, book-tinted), the
  **short** name in `<b class="zi-side-name">` and the muted
  `<span class="zi-side-count">N chapters</span>`.
- "This book" order (CONTRACTS §3) and optional items:

  | Order | Item | Where it points | Optional? |
  |---|---|---|---|
  | 1 | Overview | `index.html` | every book |
  | 2 | Contents | `index.html#contents` | every book |
  | 3 | How to read this book | `about.html` (book-kit) or `index.html#how-to-use` (AI) | every book; **URL to Pixels omits the menu item** (R22) |
  | 4 | Run the code | `run-the-code.html` | books with runnable code (AI today) |
  | 5 | Glossary | `glossary.html` (book-kit) or `appendix/b-glossary.html` (AI) | every book |
  | 6 | Map **or** Practice | `hld-maps.html` / `practice.html` | only when the book has a map or exercises |
  | 7 | Capstone | `capstone.html` | AI only |
  | 8 | Sources | `#sources` on its home | URL to Pixels only |
  | 9 | Open in Codespaces | the `devcontainer` URL below | **AI only; always last** (D3) |

  The Codespaces item keeps the exact href
  `https://codespaces.new/kayumuzzaman/0i?devcontainer_path=.devcontainer/ai-engineering/devcontainer.json`,
  `aria-label="Open in Codespaces"`, `title="Open in Codespaces"` and
  `data-ico="codespaces"`. It is a menu item, not a bar button.
- Use the **short** name in the menu, bar, footer and search; the full title
  appears only on the book's own home page and as the shelf-card subtitle. The
  five existing short names are fixed in `CONTRACTS.md` §3.
- Every part lists **all** its chapters. Part name on line 1, `Part N · n
  chapters` on a small line 2. `data-part` is a stable key only: it is **not** a
  storage key any more. Emit `open` on **only** the part holding the current
  page; every other part has no `open` attribute. On a home, glossary, map,
  run-the-code or 404 page no part is open. Part state is never remembered
  between page loads.
- A "Part overview" row is a small muted link with the class
  `zi-side-overview` and a trailing → (O5); it must not look like a chapter row.
- `.zi-side-pos` appears on chapter pages **only**. Omit it on home, glossary,
  map, practice, about, run-the-code and 404.
- Generators emit **no** `aria-current` in `.zi-booklinks`; zi.js sets exactly
  one per group (zero is correct on chapter pages). The current chapter gets
  `aria-current="page"` in `.zi-side-toc`. There is no second `.zi-booklinks`
  group: the menu is the only one.
- Adding Run the code, Map or Practice for a new book needs the matching entry
  in the kit's `BOOK_LINKS` in `packages/book-kit/build.mjs` — request that from
  the integrator if the book does not own the kit.

### 2.3 Chapter head, sources, pager, footer

Real markup from `scripts/fixtures/shell.html`:

```html
<article class="chapter" data-slug="joins" data-number="4" data-title="Joins: putting tables back together" data-minutes="23">
<header class="zi-chead">
  <p class="crumb zi-crumbs">SQL and NoSQL / Part II · Asking questions with SQL / Chapter 4 of 17</p>
  <div class="zi-title-row"><h1>Joins: putting tables back together</h1></div>
  <p class="lede zi-lede">An order row says customer_id 1, not “Ayesha Rahman”…</p>
  <div class="pills zi-chips"><span class="pill zi-chip is-book">Asking questions with SQL</span><span class="pill zi-chip"><b>23</b> min read</span><span class="pill zi-chip">Checked November 2026</span><span class="pill zi-chip"><b>1</b> figure</span></div>
  <nav class="zi-onpage" aria-label="On this page">
  <h2>On this page</h2>
  <ol>
    <li><a href="#why">Why the data is in pieces</a></li>
    <li><a href="#sources">Sources and further reading</a></li>
  </ol>
</nav>
</header>
…
<section class="sources zi-sources"><h2 id="sources">Sources and further reading</h2><ol>
  <li><a href="https://www.postgresql.org/docs/current/tutorial-join.html">PostgreSQL documentation: Joins between tables</a> (tutorial).</li>
</ol></section>
<nav class="zi-pager" aria-label="Chapter navigation">
  <a class="zi-pager-card" href="select.html" rel="prev"><span>Previous</span><b>3 · SELECT: filtering, sorting and the order a query really runs in</b></a>
  <a class="zi-pager-card" href="group-by.html" rel="next"><span>Next</span><b>5 · GROUP BY: counting, summing and summarizing</b></a>
</nav>
</article>
```

```html
<footer class="zi-foot">
  <div class="zi-foot-top">
    <p class="zi-foot-brand">0i / SQL and NoSQL · November 2026 edition</p>
    <p class="zi-foot-tagline">From the first query to the data model</p>
  </div>
  <p class="zi-foot-facts">Facts last checked November 2026 · <a href="about.html#sources">Sources and acknowledgements</a> · © Kayumuzzaman Robin</p>
</footer>
```

Rules:

- **Eyebrow (O2):** one format everywhere —
  `Short name / Part III · Part name / Chapter n of N`. The separator after the
  part numeral is `·` (a middle dot), never `:`. For AI the eyebrow takes the
  full column width above the title row so it never wraps mid-phrase (O1);
  Listen stays beside the `h1` only.
- **Chip order (O6):** section, level, time, checked date, counts. Use one short
  factual chip per fact: section (`is-book` accent), level, `About 2 h reading`
  / `21 min read`, `Checked November 2026`, then counts (`N figures`, `N you
  can play`, `N calculators`, `N questions`). A long breakdown goes in a
  `title` tooltip, never a wrapped chip. Static facts stay; there is no live
  readout.
- **On this page (O4):** list authored section headings only. Do **not** list
  count links ("1 figure", "2 calculators", "6 questions") — those repeat the
  chips. Instead the count **chips are links** to the first figure, calculator
  or questions section, so no link target is lost. Compact box: two columns on
  desktop at every width, one on phones; one-line rows 28–32px apart, a wrapped
  label keeps its natural height.
- **Figures, tables and calculators (R4/D4):** everything directly inside
  `.zi-main` uses the 46rem text measure. Every `figure`, playable stage, table
  and calculator is the same width as the text column (46rem), centred, with
  its left and right edges equal to the prose edges. Do not mark them `.zi-wide`
  and do not let them break out to the viewport edge. No SVG label may render
  below **12px** at 1280 (use `font-size="12"` or larger); where a dense
  diagram would drop below that, keep the **Enlarge** button, which shows the
  figure full size. AI figures are unchanged by R4. There is no right column,
  no 56rem figure breakout, no minutes-left countdown and no reading-progress
  bar.
- `.zi-main` is centred in the full viewport: 46rem text, no second column.
  Everything above and below the prose (bar, drawer, footer, chips, letter bar,
  sources, pager) is shared; do not give the chapter head its own `max-width`.

### 2.4 Listen (books with audio only)

From `shared/SHELL.md` §4 (AI chapters, projects and appendices; never the
glossary):

```html
<button class="zi-listen" type="button" aria-pressed="false"
        aria-label="Listen to this chapter"
        title="Uses your browser's voice when available; code and interactive controls are not narrated.">
  <svg data-zi-listen-play viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8v4h3l4 3V5L6 8H3z"/><path d="M13 7a4 4 0 0 1 0 6M15 5a7 7 0 0 1 0 10"/></svg>
  <svg data-zi-listen-pause viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="currentColor"><rect x="5" y="4" width="3.5" height="12" rx="1"/><rect x="11.5" y="4" width="3.5" height="12" rx="1"/></svg>
  <span class="zi-listen-label">Listen</span>
</button>
```

The book's own playback script (AI: `assets/js/book.js`) owns `aria-pressed`,
the SVG swap and `--listen-progress` (a percentage). `zi.js` does not. Books
without audio emit only `<div class="zi-title-row"><h1>…</h1></div>`. Keep the
breadcrumb eyebrow on its own line above the title row so a long part name
never wraps beside Listen (O1).

### 2.5 Page types

| Type | File | Required anchors / content |
|---|---|---|
| Home | `index.html` | `#contents`; AI also `#how-to-use`. Short name in the bar; full title as `h1` and in the shelf-card subtitle. No part is `open` in the menu. |
| Chapter | `<slug>.html` | `.zi-chead`, authored sections, `.zi-sources`, `.zi-pager`; `.zi-side-pos` in the menu, with its part `open` only there. |
| Glossary | `glossary.html` (book-kit), `appendix/b-glossary.html` (AI) | One letter bar, terms from `<dfn>`, links back to the chapter. No Listen. No part open. |
| Map or Practice | `hld-maps.html` / `practice.html` | Same shell and centred column as a chapter; no position line, no part open. |
| About / how to read | `about.html` (book-kit), `#how-to-use` on AI home | Same shell; `#sources` must exist (the footer links to `about.html#sources`). |
| Run the code | `run-the-code.html` | Only when the book has code. Anchors: `#what-you-need`, `#codespaces`, `#local`, `#install`, `#keys-and-offline`, `#commands`, `#databases`, `#how-tests-judge`, `#labs-fork`, `#troubleshooting`. Pages link to `run-the-code.html#commands`. |
| 404 | `home/404.html` | Site-level, short names, five-book list, no bare "/" card. |

### 2.6 One bar and theme icon (R3 / O7)

Every book emits the identical bar DOM:

```html
<div class="zi-bar-actions">
  <button type="button" class="zi-iconbtn theme-toggle" data-zi-theme-toggle
          aria-label="Switch to dark theme" aria-pressed="false">
    <svg data-zi-theme-icon="moon" viewBox="0 0 20 20" width="19" height="19" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13 9.5A5.5 5.5 0 1 1 6.5 3 4.3 4.3 0 0 0 13 9.5z"/></svg>
    <svg data-zi-theme-icon="sun" viewBox="0 0 20 20" width="19" height="19" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10" cy="10" r="4"/><path d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6 16 16M16 4l-1.4 1.4M5.4 14.6 4 16"/></svg>
  </button>
</div>
```

No book-specific bar classes (`masthead`, `book-link`, `zi-btn is-quiet
zi-theme`) and no extra bar buttons. Both SVGs are required: zi.js shows the
icon of the theme the button switches **to** (a moon in light, a sun in dark),
updates the label and `aria-pressed`, and owns persistence. The control is a
quiet 44×44 icon button with no box in every book. The search pill and its label
remain owned by `shared/search/palette.js`.

### 2.7 Forbidden

- A separate search page (`home/search.html`, `projects/ai-engineering/search.html`)
  or a palette fallback link to one. ⌘K is the only search.
- A learning-paths page, track lists or track hours (`paths.html` is gone).
- A reader-notes page (`notes.html`), a footer link row, or a footer
  "Back to top" anchor.
- `<div class="zi-shell">`, `<aside class="zi-side">`, a sidebar copy of the
  head / "This book" / Contents lists, or a book-specific bar class or button.
  Live readouts of any kind (D4), external requests (no CDN, no web fonts from
  the internet), 56rem figure breakouts, SVG labels below 12px without Enlarge,
  and sideways scroll at 360/390/768/1280/1440/1600 px.

## 3. Scaffold with `packages/book-kit`

### 3.1 Copy the template

```sh
cp -R templates/book projects/<book-id>
cd projects/<book-id>
node build.mjs --strict        # must print "All internal links and anchors resolve."
```

`templates/book/` already contains `build.mjs`, `book.config.json`,
`project.json`, `src/outline.json`, one chapter with a figure and two `<dfn>`
terms, `src/glossary/<slug>.json`, `src/pages/about.html`, a practice stub and a
system-map SVG. The wrapper is:

```js
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBook } from '../../packages/book-kit/build.mjs';

await buildBook({ root: path.dirname(fileURLToPath(import.meta.url)) });
```

`--out`, `--only`, `--strict` and `SITE_URL` keep working; the site build passes
`SITE_URL` and `SITE_SHARED_BASE=../shared/` itself. Follow the copy-and-rename
steps in `templates/book/README.md` and set: the id (`kit.book`, `project.json`
`slug`, `data-zi-book`), the short name (`kit.shortTitle`, navigation lists),
the full title (`book.config.json` `title`), the accent and the line-art icon.

> The generator is owned by NODE. A template source that follows shell v3
> renders shell v3 once that generator lands; do not hand-write shell markup in
> a chapter or page source to compensate.

### 3.2 Register the book

Registration is **not** automatic. `scripts/build-site.mjs` discovers projects
from `projects/*/project.json`, but the short/full name maps, the shelf icon,
the search catalog, the palette, the ☰ lists, the 404 list, the contrast list,
the screen list, the CI job **and the checkers/tests that count the shelf**
(`search-check.mjs`, `topbar.mjs`, the AI site tests, the AI pagecheck test and
`system-design/tools/check.py`) are hard-coded. Work through every row in
`reference/registration.md`, including §13. Do not register the template itself.

### 3.3 Accent and icon

Add a contrast-checked accent to `shared/tokens.css` in both themes:

```css
:root[data-book="<book-id>"] { --book: #e2d9f5; --book-ink: #3d2d63; }
:root[data-theme="dark"][data-book="<book-id>"] { --book: #3c3352; --book-ink: #ece5f8; }
```

Use real values chosen for the new book and verified with
`node scripts/contrast.mjs` (≥4.5:1 for text pairs, ≥3:1 for figure strokes,
≥40° between figure hues). Add an original line-art `<svg viewBox="0 0 66 52">`
to `BOOK_ICONS` in `scripts/build-site.mjs`; do not reuse a raster or an
external asset.

## 4. Writing rules

- **Chapter head fields.** Put `<!--meta {…} -->` at the top of every chapter
  source: `description` (also the meta description), `lede`, `checked` (a
  month/year), optional `updated`, and the stage/level field declared by
  `kit.stageMeta`. Every `<h2 id>` becomes an On this page entry; give each one
  a plain-English heading. Count chips link to the first figure, calculator or
  questions section rather than appearing as On this page links.
- **Eyebrow and chips.** Use `Short name / Part III · Part name / Chapter n of
  N` (O2). Keep the chip order: section, level, time, checked date, counts
  (O6). Short sentences, no wrapped chips.
- **Dated facts and sources.** Every claim has a source and a check date. AI
  records facts in `data/facts.json`; book-kit books carry `checked` in the
  chapter meta and `factsChecked` in `book.config.json`. End every chapter with
  `<section class="sources">` containing an `<ol>` of real links. Never invent
  a fact, number, date or URL.
- **Glossary.** Wrap the first use of a term in `<dfn>Term</dfn>`; the kit
  collects it into `glossary.html` with the sentence that introduced it. Add
  `src/glossary/<chapter-slug>.json` for richer `{ "Term": { "plain": …,
  "example": …, "related": […] } }` entries.
- **Figures and steps.** Use `<figure class="fig" id="…">` with an SVG `<title>`
  and `<desc>` and a `<figcaption>`. Figures, playable stages, tables and
  calculators sit at the 46rem text width, centred with the prose; don't add
  `.zi-wide` to them. Keep SVG labels at `font-size="12"` or larger at 1280;
  for dense diagrams keep the **Enlarge** button so the full-size figure is
  available. A figure with `<ol class="steps">` becomes playable (`data-player`);
  `x-seq` and `x-rows` script blocks are compiled into playable figures.
  Declare the intended state in `figures.plan.json`
  (`"play"`, `"values"` or `"still"`) — `--strict` fails on an unconverted
  figure. Number steps after `||` in the short forms and give every step a
  6–40 word caption.
- **Plain English.** Short sentences, active voice, define a term on first use,
  and keep prose to the 46rem measure. No live readouts. Targets are at least
  24px on desktop and 44px on phones; honour `prefers-reduced-motion`.
- **Code (PLAN-4 §5).** Every code block is either synced from a real, tested
  file, or is an honest fragment with a one-line caption naming the file that
  runs it. AI uses `<!-- sync:code src="code/ts/…" lang="ts" region="…" -->`
  and the Python twin, and never edits inside a `<!-- sync:… -->` region —
  change the source and run `make sync`. Book-kit books author
  `<pre data-lang="ts" data-title="…" data-kind="runnable">…</pre>`. Every
  example, exercise, lab, project and capstone version must run offline with no
  API key; live-provider paths are type-checked only. A book with code has
  **one** setup guide; chapters and labs keep only the command specific to
  them and link to the guide for setup. No setup block appears twice.

## 5. Checks before done

Run from the repository root unless a command says otherwise. Keep the last
lines of each output in the DONE file.

| Gate | Command | What it proves |
|---|---|---|
| Template | `cd templates/book && node build.mjs --strict` | Minimal book builds; links, anchors and ids resolve; figures converted. |
| Site | `make site` | All projects build and `check-site.mjs` finds no broken links or stale URLs. |
| Labs | `make check-labs` | Every chapter has a lab in `labs/<book>/` (format: `labs/AUTHORING.md`), and each one is solvable and catches its listed mistakes. Add the book to `BOOKS` in `scripts/labs.mjs` first. |
| Search | `node scripts/search-check.mjs` | Catalog, scopes, links and first-payload sizes. |
| A11y | `node scripts/a11y.mjs` | axe-core: no serious/critical violation at 1280 and 390 in both themes. |
| Anchors | `node scripts/anchors.mjs` | In-page links land below the sticky bar. |
| Contrast | `node scripts/contrast.mjs` | Palette and new accent meet WCAG AA in light and dark. |
| Offline | `node scripts/offline.mjs` | No request leaves `127.0.0.1`, every file loads and no page reports an error. |
| Steps | `node scripts/count-steps.mjs .baseline/html public` | No playable figure lost a step or caption. |
| Figure scale | `node scripts/figure-scale.mjs <refDir> <newDir>` | Every figure fits the 46rem text column (edges equal to prose), its SVG labels are ≥12px at 1280 or Enlarge is available, and there is no 390px sideways scroll. |
| Text | `node scripts/snapshot.mjs <before>` then `node scripts/snapshot.mjs <after>` then `node scripts/compare-html.mjs <before> <after>` | Every removed string is intentional and listed with a reason on the removal allow list. |
| Code | `make -C projects/ai-engineering sync-check`, `make -C projects/ai-engineering test-tools`, `make test`, `cd projects/ai-engineering/code/ts && pnpm test`, `cd projects/ai-engineering/code/py && uv run pytest` | Synced code and every solution still pass with no keys. |
| Screenshots | `node scripts/screens.mjs <outDir>` (uses `scripts/screens.list`; port 8140) | 1280×900 and 390×844 captures in light and dark for the pages you touched. |

The Playwright-backed gates read `ZI_PORT` (a11y, anchors, offline, search-check,
figure-scale, motion-check); set it to a free port inside your assigned range if
the default is taken. In build rounds only the integrator runs the fixed-port
gates (`a11y.mjs`, `anchors.mjs`, `figure-scale.mjs`). Also open the new book's
home, a chapter, the glossary and a special page side by side with the same page
type in `sql-and-nosql` at 1280 and 390 in both themes: the head, chips, On this
page box, menu and footer must align, and the main column must have the same
geometry in every book.

## 6. Never

- Never push, publish, deploy or open a PR without the owner's OK. Everything
  stays local to the worktree and branch.
- Never remove content without listing the exact text and the reason in DONE
  and on the removal allow list. Move a fact or link somewhere sensible instead
  of dropping it.
- Never invent facts, numbers, dates or sources. Keep authored prose verbatim
  unless a requirement changes it.
- Never add a separate search, paths or notes page, a footer link row, a live
  readout, an external request, a `.zi-shell` / `.zi-side` left panel, a
  book-specific bar class or button, or a new page layout that bypasses shell
  v3.
- Never edit inside a `<!-- sync:NAME … -->` region; change the source and run
  `make sync`.

## References

- `reference/checklist.md` — tickable list from an empty folder to a merged book.
- `reference/registration.md` — every registration file with the exact snippet.
