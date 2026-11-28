# Book shell v3 — generator contract (NAV5)

Source of truth: `CONTRACTS.md` §4 and the approved `PLAN-5.md`. This file
describes what SHELL ships in `shared/components.css` (section **Book shell
v3**) and `shared/zi.js` (section **NAV5 book shell v3**), and the exact HTML
every book generator must emit. The NAV4 sections below are kept as the record
of shell v2; the "NAV5 — shell v3" section at the top is authoritative. SHELL
owns no page generator.

Read this before emitting a page. A complete working copy of each piece is in
`fixtures/shell.html` (chapter, with Listen) and `fixtures/shell-home.html`
(book home, with `#contents` and `#how-to-use`). Both use only `shared/` CSS
and `shared/zi.js`.

> **NAV6 (R1 / I5):** every generator now pastes the one theme start-up snippet
> from §"NAV5 — shell v3 → Theme (R1 / I5)" in `<head>`, and `zi.js` writes only
> `book-theme`. NAV6 also adds the built-site cross-book theme test and the
> "homes look the same" check (I4) to `check-shell.cjs`.

> **NAV5 supersedes NAV4.** The "NAV5 — shell v3" section below is the contract
> for every generator. Later NAV4 sections are kept as the record of the shell
> v2 design (components, chips, letter bar, On this page, sources, pager,
> footer and one-highlight rule); where they describe the old grid or sidebar,
> the NAV5 section wins.

## NAV5 — shell v3 (CONTRACTS §4, PLAN-5 §2)

Source of truth: `CONTRACTS.md` §4 and the approved `PLAN-5.md` R1, R3, R5, R6,
O5 and O7. SHELL owns `shared/components.css` (section **Book shell v3**) and
`shared/zi.js` (section **NAV5 book shell v3**); generators own the markup.

### Page skeleton (no left panel)

```html
<body>
<a class="zi-skip" href="#main">Skip to content</a>

<header class="zi-bar" data-zi-bar> … ☰ · 0i / short name · search · theme … </header>

<nav class="zi-drawer" id="zi-drawer" aria-label="Site menu" hidden> … §Menu order … </nav>

<main class="zi-main" id="main" tabindex="-1"> … chapter / book home … </main>

<footer class="zi-foot"> … unchanged … </footer>
</body>
```

Emit **no** `<div class="zi-shell">` and **no** `<aside class="zi-side">`.
Source order is bar → drawer → main → footer. `#main` is the skip and
back-to-top focus target; zi.js adds `tabindex="-1"` when omitted, and injects
the one `button.zi-totop`. Do not emit a back-to-top control or a `#top` anchor.
`.zi-main` is centred in the full viewport width: 46rem for children, 56rem
for `.zi-wide` children. The `@media (max-width: 1099px)` sidebar rule is gone:
the menu is the only navigation panel at **every** width.

### Menu order

One `<nav class="zi-drawer" id="zi-drawer">` holds, in this order:

1. `.zi-drawer-head` — fixed "Menu" title and close button.
2. Five books — `.zi-drawer-label` + `ul.zi-drawer-books` (unchanged, one
   `aria-current="page"`).
3. `hr.zi-menu-sep` (below).
4. `.zi-side-head` — book heading row.
5. `.zi-booklinks` — "This book": Overview · Contents · How to read this book ·
   Run the code (AI only) · Glossary · Map or Practice · Capstone (AI only) ·
   Sources (URL to Pixels only) · **Open in Codespaces** last (AI only, D3).
6. `.zi-side-toc` — Contents: one `details.zi-side-part` per part with every
   chapter, plus any "Part overview" row (O5).
7. `.zi-side-pos` — chapter pages only: `You are on <b>n</b> / N`. Omit it on
   home, glossary, map, run-the-code and 404 pages.

zi.js wraps steps 2–6 in a single `.zi-side-scroll` row between the fixed head
and the opaque position strip; no list item may render through the strip. When
the menu opens it reveals the current chapter with `block:'nearest'` inside that
row, without scrolling the document. The focus trap, Escape close and focus
return to ☰ are unchanged. The five-book list keeps its `data-book` accent
tiles. The classes `.zi-drawer`, `.zi-side-head`, `.zi-booklinks`,
`.zi-side-toc`, `details.zi-side-part` and `.zi-side-pos` are unchanged so
NAV4 generator markup moves rather than being rewritten.

### Separator (R6)

```html
</ul><!-- end .zi-drawer-books -->
<hr class="zi-menu-sep" aria-hidden="true">
<div class="zi-side-head">
  <span class="zi-side-mark" aria-hidden="true">0i</span>
  <b class="zi-side-name">AI Engineering</b>
  <span class="zi-side-count">43 chapters</span>
</div>
```

SHELL styles it as a 1px rule in `--book-ink` with a 24×3px heavier tab at its
left (a `::before` pseudo-element), 20px above and 16px below. The heading row
carries a 0i mark tinted with `--book` / `--book-ink`, the short name in bold and
the muted chapter count on the right. Nothing animates; both themes meet AA.

### Collapsed contents (R1 / D2)

```html
<nav class="zi-side-toc" aria-label="Contents">
  <h2 class="zi-side-toc-label">Contents</h2>
  <details class="zi-side-part" data-part="0">…</details>
  <details class="zi-side-part" data-part="2" open>
    <summary><span class="zi-side-part-name">Part II · Working with models</span><span class="zi-side-part-meta">Part II · 3 chapters</span></summary>
    <ol>
      <li><a class="zi-side-overview" href="#models">Part overview</a></li>
      <li><a href="chapters/07-calling-models.html" aria-current="page">7 · Calling models: APIs and SDKs</a></li>
    </ol>
  </details>
</nav>
```

Emit `open` on **only** the part holding the current page; every other part has
no `open` attribute. On a home, glossary, map or 404 page no part is open.
`data-part` is a stable part key but is no longer a storage key: **zi.js removed
the `sessionStorage` memory**, so each page load starts from the generator's
markup. Expanding and collapsing still works by mouse and keyboard.

### Part overview (O5)

A `.zi-side-toc` row whose link text is `Part overview` gets the class
`zi-side-overview`. SHELL styles it as a small muted link with a trailing →
and keeps a 44px target on phones; it must not look like a chapter row.

### One bar and theme icon (R3 / O7)

Every book emits the identical bar DOM:

```html
<div class="zi-bar-actions">
  <button type="button" class="zi-iconbtn theme-toggle" data-zi-theme-toggle
          aria-label="Switch to dark theme" aria-pressed="false">
    <svg data-zi-theme-icon="moon" …></svg>
    <svg data-zi-theme-icon="sun" …></svg>
  </button>
</div>
```

No book-specific bar classes (`masthead`, `book-link`, `zi-btn is-quiet
zi-theme`) and no extra bar buttons. zi.js shows the icon of the theme the
button switches **to** — a moon in light, a sun in dark — updates the label and
`aria-pressed`, and owns persistence. The control is a quiet 44×44 icon button
with no box in every book. The search pill and its label remain owned by
`shared/search/palette.js`.

### Theme (R1 / I5) — the one start-up snippet

Every page — site home, 404, all five books and every AI page — pastes the
**same** snippet in `<head>` **before every stylesheet**, so the theme is set
before CSS paints and there is no flash. There are no other theme start-up
scripts and no page-local theme storage.

Source order, first match wins:

1. `?theme=light|dark` — **AI pages only**: set `data-theme-url="1"` on `<html>`.
   A preview override; it is not persisted.
2. `localStorage['book-theme']` — the one stored setting on every page.
3. Legacy AI reader state — **AI pages only**: set `data-theme-store="aieb"` on
   `<html>`. If `book-theme` is empty and `aieb:v1` has a valid `.theme`, copy
   it into `book-theme` once and use it. This is the only write to the legacy
   key's value's destination: `book-theme`; `aieb:v1` itself is never written.
4. No valid value: leave `data-theme` **unset**, so CSS follows
   `prefers-color-scheme`. Nothing writes a default choice.

`zi.js` never overrides the snippet and never reads or writes `aieb:v1`. Its
`ZI.setTheme()` writes only `book-theme`, flips `data-theme` and emits
`zi:themechange`; the theme button shows the icon of the theme it switches to
(§"One bar and theme icon"). Export/import carries the theme only through
`book-theme`. A legacy `aieb:v1` value left over from the old AI book is
harmless once `book-theme` exists.

Paste this exact minified `<script>` immediately after the viewport `<meta>`
and before the first `<link rel="stylesheet">`:

```html
<script>(function(){var d=document.documentElement,t=null,m=/[?&]theme=(light|dark)(?:&|$)/.exec(location.search);if(d.getAttribute('data-theme-url')==='1'&&m)t=m[1];if(t!=='light'&&t!=='dark'){try{t=localStorage.getItem('book-theme')}catch(e){}}if(t!=='light'&&t!=='dark'&&d.getAttribute('data-theme-store')==='aieb'){try{var s=JSON.parse(localStorage.getItem('aieb:v1')||'{}');if(s&&(s.theme==='light'||s.theme==='dark')){t=s.theme;try{localStorage.setItem('book-theme',t)}catch(e){}}}catch(e){}}if(t==='light'||t==='dark')d.setAttribute('data-theme',t)})();</script>
```

Readable form of the same code (for comments and review, never pasted twice):

```html
<script>
(function () {
  var root = document.documentElement;
  var theme = null;
  var match = /[?&]theme=(light|dark)(?:&|$)/.exec(location.search);

  // AI pages only: an explicit ?theme= wins, but is only a preview.
  if (root.getAttribute('data-theme-url') === '1' && match) theme = match[1];

  // The one stored setting, read by every page.
  if (theme !== 'light' && theme !== 'dark') {
    try { theme = localStorage.getItem('book-theme'); } catch (e) { /* storage disabled */ }
  }

  // AI pages only: migrate a legacy aieb:v1 theme exactly once.
  if (theme !== 'light' && theme !== 'dark' && root.getAttribute('data-theme-store') === 'aieb') {
    try {
      var state = JSON.parse(localStorage.getItem('aieb:v1') || '{}');
      if (state && (state.theme === 'light' || state.theme === 'dark')) {
        theme = state.theme;
        try { localStorage.setItem('book-theme', theme); } catch (e) { /* storage disabled */ }
      }
    } catch (e) { /* invalid or unavailable legacy state */ }
  }

  // No choice yet: data-theme stays unset and CSS follows the system.
  if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
})();
</script>
```

Per generator:

| Page | `<html>` attributes | Snippet |
|---|---|---|
| Site home, 404, URL to Pixels | none for theme | the minified snippet verbatim |
| Node book pages | none for theme | the minified snippet verbatim (replaces `THEME_BOOT`) |
| AI book pages | `data-theme-url="1" data-theme-store="aieb"` | the minified snippet verbatim (replaces the inline `?theme=` / `aieb:v1` script) |

Retire `data-theme-write="external"`: no page owns a theme write any more. In
`book.js`, drop the theme field from the validated state and remove its
`zi:themechange` persistence and `applyTheme()` — `zi.js` and the snippet are
the only theme owners.

### Codespaces icon (D3)

The AI bar button moves into the menu's "This book" group as the last item. Its
href, `aria-label` and `title` stay exactly as before:

```html
<li><a href="https://codespaces.new/kayumuzzaman/0i?devcontainer_path=.devcontainer/ai-engineering/devcontainer.json"
       aria-label="Open in Codespaces" title="Open in Codespaces">
  <span class="zi-booklinks-ico" data-ico="codespaces" aria-hidden="true"></span>
  <span>Open in Codespaces</span>
</a></li>
```

`data-ico="codespaces"` is a CSS mask over `currentColor` in the same 16px grid
and 1.5 stroke as the other icon keys; it is visible at every width (the NAV4
rule hiding it at ≥720px is gone). Unknown icon keys still render as a square,
so always use a known key.

### Checks

Run `NODE_PATH=<node_modules> ZI_PORT=<8600-8609> node scripts/check-shell.cjs`.
It asserts no `.zi-side`/`.zi-shell`, a centred main and text column at 1280 and
1440, the separator spacing and tab, part defaults, one current booklink, the
theme icon, Codespaces, focus behaviour, back-to-top clearance, no sideways
scroll at 360/390/768/1280/1440/1600, and no console errors. It writes 16
screenshots to `$ZI_SHELL_OUT` (default: a `zi-check-shell` folder in the system temp directory)
(closed and menu-open at 1440 and 390, light and dark, for both fixtures).

NAV6 adds two checks over a built `public/` site (§Theme and the I4 home-format
rule): a cross-book theme matrix — toggle on each of the site home, 404, AI
home and chapter, the three Node homes and chapters, and URL to Pixels, then
load every other page and require the same `data-theme`, including the stale
`aieb:v1.theme=dark` + `book-theme=light` case and `?theme=` on AI — and a
"book homes look the same" DOM-order check over the SD, SQL, BtL and AI homes.
They report `FAIL` clearly until generators adopt the snippet and the shared
home markup in phase B. `ZI_PORT=<8600-8609> node scripts/check-shell.cjs
--fixtures-only` skips those built-site checks so the fixture suite can pass on
its own.

## 1. Files SHELL owns

| File | What it provides |
|---|---|
| `shared/components.css` | `.zi-shell`, `.zi-side*`, `.zi-main`, `.zi-chead`, `.zi-title-row`, `.zi-chip` (one design, `.is-book` accent), `.zi-letterbar` (one glossary bar), `.zi-listen`, `.zi-onpage`, `.zi-topic-*`, `.zi-sources`, `.zi-pager*`, `.zi-foot-top/-brand/-tagline/-facts`, floating `button.zi-totop`. The old NAV3 footer-link styling for `.zi-totop` was removed. |
| `shared/zi.js` | Injects and wires one floating back-to-top on every page that loads it; sets exactly one current item **per `.zi-booklinks` group**; keeps the menu's one scroll row with an opaque position strip; reveals the current chapter when the menu opens; swaps the theme button to the target theme's icon. It does **not** open, close or remember `details.zi-side-part` state. Theme storage is just `book-theme` (§"Theme"); the drawer and search-label ownership are unchanged. |
| `shared/SHELL.md` | This contract. |
| `scripts/fixtures/shell.html`, `shell-home.html`, `check-shell.cjs` | Live fixtures and their Playwright check/screenshot tool. |

The bar, drawer shell, five-book list, `.zi-booklinks` icon component, tokens,
base layer and print rules are **unchanged**. Load them in the same order as
today, and keep `shared/zi.js` with `defer`:

```html
<link rel="stylesheet" href="{SHARED}fonts.css">
<link rel="stylesheet" href="{SHARED}tokens.css">
<link rel="stylesheet" href="{SHARED}base.css">
<link rel="stylesheet" href="{SHARED}components.css">
<script src="{SHARED}zi.js" defer></script>
<script src="{SHARED}search/palette.js" defer></script>  <!-- where the page has search -->
```

Set `data-zi-book="<book id>"` on `<html>` (the five ids in `tokens.css`).
`--bar-h` defaults to `56px`, the shared bar's min-height; a book with a
different bar height sets `--bar-h` on `.zi-shell`.

## 2. Page skeleton

```html
<body>
<a class="zi-skip" href="#main">Skip to content</a>

<!-- unchanged bar: hamburger, 0i, short book name, ⌘K search, actions -->
<header class="zi-bar" data-zi-bar> … </header>

<!-- unchanged drawer: five books, then the SAME head / This book / Contents
     lists as the sidebar, emitted from one shared template (see §3) -->
<nav class="zi-drawer" id="zi-drawer" aria-label="Site menu" hidden> … </nav>

<div class="zi-shell">
  <aside class="zi-side" id="zi-side" aria-label="Book contents"> … §3 … </aside>
  <main class="zi-main" id="main" tabindex="-1"> … §4–§6 … </main>
</div>

<footer class="zi-foot"> … §7 … </footer>
</body>
```

Source order is bar → drawer → `.zi-shell` → footer. `id="main"` is the skip
target; zi.js focuses it after a back-to-top click and adds `tabindex="-1"` if
a generator omitted it. Do **not** emit a back-to-top control: zi.js injects
`button.zi-totop` at the end of `<body>` on every page that loads it.

### Delete from every generated page

- the footer link `<a class="zi-totop" href="#top">Back to top ↑</a>` (PLAN-4
  §8: "Every page: footer 'Back to top' link");
- `id="top"` on the header or `<body>` (PLAN-4 §3: "Replaces the `#top`
  anchor" / O1), and re-point any `href="#top"` or `index.html#top` link at the
  real Overview page (`index.html`);
- page-local back-to-top scripts/listeners — zi.js is the only owner.

`zi.js` removes a legacy `a.zi-totop[href="#top"]` at startup so an unconverted
page never shows two controls, but generators must stop emitting it. The
floating style is scoped to `button.zi-totop`; the print rule in `base.css`
already hides it.

## 3. Sidebar (`.zi-side`)

One sticky, full-height sidebar — head at the top, one scrollable list row,
and an opaque "You are on" strip pinned at the bottom. `.zi-side` is a flex
column: `.zi-side-head` and `.zi-side-pos` are `flex:none`, and
`.zi-side-scroll` (`flex:1; overflow:auto`) is the **only** scroll area. No
chapter link may render through the position strip in either theme. Generators
may emit `.zi-side-scroll` themselves; `zi.js` adds it around the book links
and contents on already-generated pages when it is missing.

Below 1100px the sidebar is `display:none` and the **same** head, This book and
Contents markup is emitted inside the existing `#zi-drawer` from the same
template partial — never a collapsed chapters-only `<details>` group. zi.js
gives the drawer the same fixed-head / one-scrolling-list structure
(`.zi-side-scroll`, `zi-side-structured`) on every page; on chapter pages it
copies the sidebar's `.zi-side-pos` into the drawer so the opaque position
strip is pinned there too. Non-chapter drawers have no strip.
Each copy is a separate `.zi-booklinks` group; generators do not move DOM
between the two places.

```html
<aside class="zi-side" id="zi-side" aria-label="Book contents">
  <div class="zi-side-head">
    <b class="zi-side-name">AI Engineering</b>
    <span class="zi-side-count">43 chapters</span>
  </div>

  <nav class="zi-booklinks" aria-label="This book">
    <p class="zi-booklinks-label">This book</p>
    <ul>
      <li><a href="index.html"><span class="zi-booklinks-ico" data-ico="overview" aria-hidden="true"></span><span>Overview</span></a></li>
      <li><a href="index.html#contents"><span class="zi-booklinks-ico" data-ico="contents" aria-hidden="true"></span><span>Contents</span></a></li>
      <li><a href="index.html#how-to-use"><span class="zi-booklinks-ico" data-ico="howto" aria-hidden="true"></span><span>How to read this book</span></a></li>
      <li><a href="run-the-code.html"><span class="zi-booklinks-ico" data-ico="run" aria-hidden="true"></span><span>Run the code</span></a></li>
      <li><a href="appendix/b-glossary.html"><span class="zi-booklinks-ico" data-ico="glossary" aria-hidden="true"></span><span>Glossary</span></a></li>
      <li><a href="map.html"><span class="zi-booklinks-ico" data-ico="map" aria-hidden="true"></span><span>Map</span></a></li>
      <li><a href="capstone.html"><span class="zi-booklinks-ico" data-ico="capstone" aria-hidden="true"></span><span>Capstone</span></a></li>
    </ul>
  </nav>

  <nav class="zi-side-toc" aria-label="Contents">
    <h2 class="zi-side-toc-label">Contents</h2>
    <details class="zi-side-part" data-part="0" open>
      <summary><span class="zi-side-part-name">Part 0 · Orientation</span><span class="zi-side-part-meta">Part 0 · 3 chapters</span></summary>
      <ol>
        <li><a href="chapters/01-what-an-ai-engineer-does.html">1 · What an AI engineer does</a></li>
        <li><a href="chapters/02-your-workbench.html" aria-current="page">2 · Your workbench</a></li>
        <li><a href="chapters/03-coding-agents-in-depth.html">3 · Coding agents in depth</a></li>
      </ol>
    </details>
    <!-- one <details class="zi-side-part" data-part="…" open> per part,
         every chapter listed, never a truncated tree -->
  </nav>

  <p class="zi-side-pos">You are on <b>2</b> / 43</p>
</aside>
```

- **Order:** book name + count → This book → Contents → position. Per CONTRACTS
  §3, "This book" is Overview · Contents · How to read this book · Run the code
  (AI only) · Glossary · Map or Practice · Capstone (AI only) · Sources (URL to
  Pixels only). URL to Pixels omits How to read.
- **Part rows:** name on line 1, numeral and `n chapters` on a small line 2
  (O7). `data-part` is the stable key used by sessionStorage. Emit `open` for
  the current part and any part previously open; the initial state from the
  generator is the default, and a stored session state wins.
- **Chapter links:** emit `aria-current="page"` on the current chapter. zi.js
  also falls back to matching `location.pathname` and scrolls that link to the
  centre of `.zi-side` on load, without scrolling the window.
- **`.zi-side-pos`:** chapter pages only. Omit it entirely on home, glossary,
  map, run-the-code and 404 pages (O2). Text is `You are on <b>n</b> / N`.
- Use the short book name (CONTRACTS §3), never the full title, in the sidebar.

## 4. Main column and chapter head

```html
<main class="zi-main" id="main" tabindex="-1">
  <header class="zi-chead">
    <p class="zi-crumbs">From Zero to AI Engineer / Part 0 · Orientation / Chapter 2 of 43</p>
    <div class="zi-title-row">
      <h1>Your workbench</h1>
      <!-- books with audio: -->
      <button class="zi-listen" type="button" aria-pressed="false"
              aria-label="Listen to this chapter"
              title="Uses your browser's voice when available; code and interactive controls are not narrated.">
        <svg data-zi-listen-play viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8v4h3l4 3V5L6 8H3z"/><path d="M13 7a4 4 0 0 1 0 6M15 5a7 7 0 0 1 0 10"/></svg>
        <svg data-zi-listen-pause viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="currentColor"><rect x="5" y="4" width="3.5" height="12" rx="1"/><rect x="11.5" y="4" width="3.5" height="12" rx="1"/></svg>
        <span class="zi-listen-label">Listen</span>
      </button>
    </div>
    <p class="zi-lede">Set up Node, Python, Git, Docker and a small budget, then write the script that tells you what is still missing.</p>
    <div class="zi-chips">
      <span class="zi-chip">Core</span>
      <span class="zi-chip">Reading: about 1 h</span>
      <span class="zi-chip">3 h total</span>
      <span class="zi-chip">3 figures</span>
      <span class="zi-chip">1 lab</span>
    </div>
    <!-- §5: compact On this page -->
  </header>
  … authored sections …
  <!-- §6: sources + pager -->
</main>
```

- Books with no audio emit `<div class="zi-title-row"><h1>…</h1></div>` and no
  `.zi-listen`. The glossary never has one (R11).
- `.zi-main` centres a 46rem text measure in the space right of the sidebar;
  a child with `.zi-wide` may use 56rem for a figure, table or calculator.
  There is no right column and no live readout (D4).
- `.zi-crumbs` is the breadcrumb eyebrow. `.zi-chips` holds short factual
  chips; a long breakdown goes in a `title` tooltip, not a wrapped chip (O11).
- **One chip design for every book.** `.zi-chip` is defined only in
  `shared/components.css`: `font: 600 var(--t-tag)/1.3 var(--f-ui)` (**11.5px**),
  `padding: .2rem .6rem` (**3.2px 9.6px**), `border-radius: var(--r-tag)`
  (**999px**), `1px solid var(--ink)`, `min-height: 25px`, `--tag-sand` fill.
  `.zi-chip.is-book` is the accent variant (`--book` / `--book-ink` /
  `--book-ink` border). Links and buttons keep their 44px touch height. Books
  delete their local `.zi-chip` size/shape overrides; no other chip scale exists.

### Glossary letter bar (O8)

One shared component, emitted by every book that has a glossary. It works from
the markup alone — books delete their local letter-bar CSS.

```html
<nav class="zi-letterbar" aria-label="Glossary index">
  <a href="#g-a">A</a><a href="#g-b">B</a><a href="#g-c">C</a>
  <span class="is-empty" aria-hidden="true">D</span>
  <a href="#g-e" aria-current="page">E</a><a href="#g-s">S</a>
  <a href="#sources" class="zi-letterbar-wide">Sources</a>
</nav>
```

A single wrapping flex row with a 4px gap; each key is min 32×32px on desktop
and 44×44px at ≤640px, 8px radius, 1px `var(--rule)` border. Hover, focus and
`aria-current="page"` use the book accent; letters with no terms are a muted
`<span class="is-empty" aria-hidden="true">`. `Sources` is the one wider key
(`.zi-letterbar-wide`). `check-shell.cjs` compares the computed styles on both
fixtures so the two books cannot drift apart again.

**Content rule:** emit keys `0–9` only when terms actually start with a digit,
then `A–Z`, then `Sources` only when the page has a `#sources` section. Use the
same component and sizes in every book; do not add a second letter-bar style.
- **Listen:** quiet round control beside the first line of the `h1`, 40px on
  desktop and 44px on phones, icon-only below 600px. The book's own playback
  script keeps `aria-pressed` (`true` while playing), swaps the two SVGs via
  `[data-zi-listen-play]` / `[data-zi-listen-pause]`, and sets
  `--listen-progress` as a **percentage** (for example `42%`) on the button for
  the thin ring. The D7 note is in `title` and in "How to read this book".
  zi.js does not own audio, so it never competes with `book.js`.

## 5. Compact On this page (`.zi-onpage`)

```html
<nav class="zi-onpage" aria-label="On this page">
  <h2>On this page</h2>
  <ol>
    <li><a href="#why">Why it matters</a></li>
    <li><a href="#mental-model">The mental model</a></li>
    <li><a href="#tools">2.1 The tools</a></li>
    <li><a href="#lab">Lab</a></li>
    <li><a href="#sources">Sources</a></li>
  </ol>
  <!-- AI chapters only: -->
  <div class="zi-topic-chips" aria-label="In this chapter: roadmap topics">
    <span class="zi-topic-group"><span class="zi-topic-label">AI Agents</span><a class="zi-topic-chip" href="#topic-ai-agents-1">Git and Terminal Usage</a></span>
    <span class="zi-topic-group"><span class="zi-topic-label">MLOps</span><a class="zi-topic-chip" href="#topic-mlops-1">Docker</a><a class="zi-topic-chip" href="#topic-mlops-2">Git</a></span>
  </div>
</nav>
```

Two columns on desktop at every width (the ≥1400px three-column step was dropped in NAV4 review round 3: inside the 46rem column it made longer labels wrap and broke the uniform pitch), one on phones; 4px row gap on
desktop (12px on phones), 12px vertical padding, small heading, 24px minimum
row height. That gives a 28–32px row pitch on desktop and 36px on phones for one-line labels; a label that wraps keeps its natural two-line height with the same 4px gap (never truncated).
`base.css` gives `li + li` a top margin, so `.zi-onpage li + li { margin-top:0 }`
in the shared CSS is required — without it the pitch grows to ~44px. Keep
every authored link (R14): roadmap links become `.zi-topic-chip` anchors
grouped under a `.zi-topic-label`, flowing in one block. Node books move their
right-column labels into this same box rather than dropping them.

Everything directly inside `.zi-main` uses the same 46rem width and therefore
one left edge (`.zi-wide` children use 56rem, centred). Do not give the chapter
head a separate `max-width`: the older `.zi-chead { max-width: 66ch }` rule is
why an unconverted head starts further right than the section text.

## 6. Sources and pager

```html
<section id="sources" class="zi-sources">
  <h2>Sources</h2>
  <p>Each source shows the date it was last checked.</p>
  <ol>
    <li><a href="https://example.invalid/source">A source</a>: what it supports. Checked <time datetime="2026-11-18">18 Nov 2026</time>.</li>
  </ol>
</section>

<nav class="zi-pager" aria-label="Chapter navigation">
  <a class="zi-pager-card" href="01-previous.html" rel="prev"><span>Previous</span><b>1 · The previous chapter</b></a>
  <a class="zi-pager-card" href="03-next.html" rel="next"><span>Next</span><b>3 · The next chapter</b></a>
</nav>
```

`.zi-sources` uses normal 1.55 line height and 6px between items (O6). The two
`.zi-pager-card` elements are identical cards in every book, with a small
"Previous" / "Next" label above the title (O10); keep `rel="prev"` / `rel="next"`.

## 7. Footer

```html
<footer class="zi-foot">
  <div class="zi-foot-top">
    <p class="zi-foot-brand">0i / AI Engineering · November 2026 edition</p>
    <p class="zi-foot-tagline">Every claim cited, every version stamped.</p>
  </div>
  <p class="zi-foot-facts">Facts last checked 18 Nov 2026 · <a href="sources.html">Sources and acknowledgements</a> · © 2026 Zero Index</p>
</footer>
```

One brand line, one tagline, then one facts line. No link chips, no
"Back to top" anchor. The short name is used here (D5).

## 8. Classes, data attributes and JS dependencies

| Name | Used on | JS depends on it? |
|---|---|---|
| `.zi-shell` | page grid wrapper | no CSS var fallback `--bar-h: 56px` |
| `--bar-h` | set on `.zi-shell` if the bar is taller than 56px | sticky offset for `.zi-side` |
| `.zi-side`, `.zi-side-head`, `.zi-side-name`, `.zi-side-count` | sidebar | flex column; head and position strip are fixed rows, current link is centred in the scroll row |
| `.zi-side-scroll`, `.zi-drawer.zi-side-structured` | generated explicitly or added by zi.js around the book links + contents | **yes** — the only scroll area; keeps `.zi-side-pos` from being overlapped |
| `.zi-booklinks` (existing component) | sidebar and drawer copies | **yes** — one `aria-current="page"` link set per group |
| `.zi-booklinks-ico[data-ico]` | icons inside those links | **yes** — `overview`, `contents`, `howto`, `run` (alias `code`, terminal `>_`), `glossary`, `map`, `practice`, `capstone`, `sources` identify the item; unknown values never become current (and would render as a solid square, so always use a known key) |
| `.zi-side-toc`, `.zi-side-toc-label` | contents wrapper | current chapter lookup is scoped here |
| `details.zi-side-part[data-part][open]` | one per part | **yes** — `data-part` (or, if absent, the summary text) is the sessionStorage key `zi:shell:parts:<book id>` |
| `.zi-side-part-name`, `.zi-side-part-meta` | part row line 1 / line 2 | no |
| `.zi-side-pos` | chapter pages only, in sidebar and drawer copies (zi.js copies it into the drawer) | opaque `flex:none` footer row; must not intersect any list item; only chapter pages auto-scroll their list (nearest, not centred) |
| `.zi-main`, `#main`, `.zi-wide` | content column / skip & focus target / 56rem children | **yes** — `#main` receives focus after back-to-top |
| `.zi-chead`, `.zi-crumbs`, `.zi-title-row`, `.zi-lede`, `.zi-chips`, `.zi-chip`, `.zi-chip.is-book` | chapter head | no |
| `.zi-letterbar`, `.zi-letterbar-wide`, `.zi-letterbar .is-empty` | glossary index | no — CSS only; `aria-current="page"` marks the active letter |
| `.zi-listen`, `[data-zi-listen-play]`, `[data-zi-listen-pause]`, `--listen-progress`, `title` | Listen control | no — the book's playback script owns `aria-pressed` and progress |
| `.zi-onpage`, `.zi-topic-chips`, `.zi-topic-group`, `.zi-topic-label`, `.zi-topic-chip` | compact contents | no |
| `.zi-sources` | sources section | no |
| `.zi-pager`, `.zi-pager-card[rel="prev"|"next"]` | end cards | no |
| `.zi-foot-top`, `.zi-foot-brand`, `.zi-foot-tagline`, `.zi-foot-facts` | footer | no |
| `button.zi-totop` | injected by zi.js | **yes** — shown after one viewport; click scrolls to top and focuses `#main` |
| `data-theme-url="1"` | `<html>` on AI pages | **yes** — the shared `<head>` snippet then accepts `?theme=light\|dark` as a preview override (§Theme) |
| `data-theme-store="aieb"` | `<html>` on AI pages | **yes** — the shared snippet migrates a legacy `aieb:v1.theme` into `book-theme` once, only when `book-theme` is empty (§Theme) |

### One-highlight rule (zi.js)

The page key (`baseKey`) is taken from the **raw last path segment**, with a
trailing slash treated as `index.html` (`… || 'index.html'`): normalising the
path first would strip `index.html` and hide the Overview key on a book home.
`keyFromFile()` also maps `about.html` to `howto`, so a book's "How to read
this book" page highlights that item on its own. `check-shell.cjs` tests both
behaviours (`shell-home.html` and the built `system-design/about.html`).

Per `.zi-booklinks` group, in precedence order:

1. a link whose resolved path is the current page and whose hash equals the
   current URL hash (or any same-site link whose hash equals the current URL
   hash — the "unless the hash matches" case in CONTRACTS §4);
2. a link whose path is the current page and whose item key is that page
   (`map.html`, glossary, practice, capstone, run-the-code, …) — not used for
   the Overview link, so a hash always wins on a book home;
3. an `IntersectionObserver` on `#contents`, `#how-to-use` / `#howto`,
   `#stages`, `#rail` (URL to Pixels) and `#sources` when those sections exist
   on this page. The reading lines are 25% and then 35% of the viewport: the
   first line that a section crosses wins, so a section at the top of the
   screen stays current and a section filling the middle (scrollY can be
   small) is found on the second line. At the very top no section crosses
   either line and Overview stays current;
4. otherwise Overview on a book home, or no item at all on a chapter page.

A chapter is not itself a "This book" target: on chapter pages **no**
`.zi-booklinks` item is current (the chapter is marked with `aria-current` in
`.zi-side-toc` instead). Only pages that are themselves a "This book" target
— book home and its `#contents` / `#how-to-use`, glossary, map, practice,
capstone, run-the-code, sources — may highlight one item. A link to another
page's hash is never current on a different page's plain load. `aria-current`
is removed from every other link in the group. Because the drawer and sidebar
repeat one template, both groups show the same single current item — "exactly
one" is per group, not per document, and zero is correct on chapter pages.

### Back-to-top (zi.js)

- `button.zi-totop` with `aria-label="Back to top"` and only an arrow SVG,
  44px round, fixed 16px from the edges (or the safe area), below the bar and
  drawer scrim.
- Hidden (`visibility:hidden`, `tabindex=-1`, `aria-hidden=true`) until
  `scrollY > innerHeight`; then `.is-visible`, focusable and announced.
- Click calls `window.scrollTo({top:0, behavior:'auto'})` under reduced motion
  and `'smooth'` otherwise, then focuses `#main` (or the first `h1`) with
  `preventScroll`. Emits `zi:backtotop`.
- The footer reserves the button's 44px box plus a gap: extra inline-end
  padding at ≥721px and extra bottom padding on phones, so no brand line,
  tagline, facts line or other last line ever sits under the button.

## 9. Check your output

Run `NODE_PATH=<node_modules> ZI_PORT=<8600-8609> node scripts/check-shell.cjs`
(SHELL's port range only). It writes 16 screenshots to `$ZI_SHELL_OUT` and
checks the highlight, back-to-top (including the click and focus), sideways
scroll at 360/390/768/1280/1440/1600 and console errors. Add `--fixtures-only`
to skip the NAV6 built-site theme and home checks while generators are still
landing phase B. `make site` from the repo root must also pass after generators
adopt this markup.
