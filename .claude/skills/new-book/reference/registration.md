# Register a book — every file to touch

Worked example: a sixth book with id `example-book`, short name `Example Book`,
full title `Example Book`, 1 chapter, `kind: "node-book"`, `order: 6`. Replace
those four values with the real ones. `scripts/build-site.mjs` discovers the
project from `projects/*/project.json`, but every list below is hard-coded, so
none of it happens automatically. Do **not** register `templates/book/` itself.

Short names are fixed in `CONTRACTS.md` §3; use the new book's short name in
every navigation list. The full title belongs only on the book's own home page
and as the shelf-card subtitle.

## 1. New project files (copy from `templates/book/`)

| File | Action |
|---|---|
| `projects/<id>/build.mjs` | Copy unchanged — the three-line wrapper around `packages/book-kit/build.mjs`. |
| `projects/<id>/book.config.json` | Set `title` (full), `subtitle`, `description`, `intro`, `mapTitle`, `mapBlurb`, `author`, `factsChecked`, `siteUrl`, and `kit.{book,shortTitle,storePrefix}`. |
| `projects/<id>/project.json` | See snippet below. |
| `projects/<id>/src/outline.json` | Parts → chapters, plus an `about` appendix (required) and optional `practice`. |
| `projects/<id>/src/chapters/*.html` | One source per chapter. |
| `projects/<id>/src/pages/{about,practice}.html`, `system-map.svg` | How-to, practice stub, home map. |
| `projects/<id>/src/glossary/*.json` | Optional richer glossary entries. |
| `projects/<id>/figures.plan.json` | Optional; declare `play` / `values` / `still` for each figure. |

`project.json`:

```json
{
  "slug": "example-book",
  "title": "Example Book",
  "subtitle": "One line on what the book is for",
  "description": "One sentence used by the shelf card and search.",
  "kind": "node-book",
  "book": "example-book",
  "build": "node build.mjs",
  "test": "node build.mjs --strict",
  "publish": "dist",
  "order": 6
}
```

`chapterInfo()` in `scripts/build-site.mjs` counts a node-book's chapters from
`src/outline.json`; `shelfCount()` in `scripts/build-search-index.mjs` counts
them from the built `assets/search-index.js`. Nothing is invented.

## 2. Site build — `scripts/build-site.mjs`

Add one row to each map (both are near the top of the file). The icon must be
original line art in a `0 0 66 52` viewBox.

```js
const BOOK_TITLES = {
  // … five existing rows …
  'example-book': { short: 'Example Book', full: 'Example Book' },
};

const BOOK_ICONS = {
  // … five existing rows …
  'example-book': '<circle cx="33" cy="26" r="10"/><path d="M33 16v20M23 26h20"/>',
};
```

No other edit: discovery, shelf cards, hero counts, `home-continue-data.js`,
root `robots.txt` and the sitemap index are generated from `project.json`. The
sitemap index includes every node-book automatically; the per-book
`sitemap.xml` comes from the kit when `siteUrl` is set.

## 3. Search catalog — `scripts/build-search-index.mjs`

```js
const BOOKS = [
  // … five existing rows …
  { id: 'example-book', name: 'Example Book', short: 'Example Book',
    home: 'example-book/index.html', shelfCount: shelfCount('example-book') },
];

const CRUMB_ALIASES = {
  // … five existing rows …
  'example-book': ['Example Book'],
};
```

Then add the build calls and register the records in every map:

```js
const nodeExample = buildNode('example-book');
const stepExample = extractSteps('example-book');

const groups = {
  // …
  'example-book': nodeExample.records,
};
const stepGroups = {
  // …
  'example-book': stepExample.records,
};
const partSources = {
  // …
  'example-book': nodeExample.parts,
};
const chapterStats = { ...stepSd.chapterStats, ...stepSql.chapterStats,
  ...stepAuth.chapterStats, ...stepAi.chapterStats, ...stepExample.chapterStats };
```

The catalog, per-book JSON/JS twins, alias pass, crumb pass and size report all
iterate `BOOKS`, so no further edits are needed there. `REMOVED_PAGES` must
never contain a live page of the new book.

## 4. Search palette — `shared/search/palette.js`

```js
const BOOK_IDS = ['ai-engineering', 'system-design', 'sql-and-nosql',
  'authentication-and-security', 'url-to-pixels', 'example-book'];

const SHORT = {
  // …
  'example-book': 'Example Book',
};
```

Add a quick link in the `QUICK_LINKS` list with `books: ['example-book']`, add the id
to the no-current-book load order (near `BOOK_ID` in `loadAll`), and change the
three "five books" strings — the file comment on line 2, `<h2 id="zis-title">`
on line 712 and the placeholder on line 836 — to "six books" when the shelf
reaches six. `BOOK_IDS` is also used to fetch step files on line 399, so the new
book's `<id>-steps.json` must exist in `public/search-index/`.

## 5. Accent and contrast — `shared/tokens.css`, `scripts/contrast.mjs`

```css
:root[data-book="example-book"] { --book: #e2d9f5; --book-ink: #3d2d63; }
:root:not([data-theme="light"])[data-book="example-book"] { --book: #3c3352; --book-ink: #ece5f8; }
:root[data-theme="dark"][data-book="example-book"] { --book: #3c3352; --book-ink: #ece5f8; }
```

Pick real values for the new book and verify with `node scripts/contrast.mjs`.
Add `'example-book'` to the `BOOKS` array at the top of that script so the
check covers the new accent.

## 6. Home shelf and ☰ menu — `home/index.html`

The shelf cards themselves are generated from `project.json` via the
`<!-- PROJECT_CARDS -->` marker; do not add a card by hand. Edit:

- the two "Search all five books…" / "Search all five books" strings → "six";
- `<p class="zi-drawer-label">Five books</p>` → "Six books";
- the `<ul class="zi-drawer-books">` list, adding:

```html
<li><a href="example-book/index.html" data-book="example-book"><span class="zi-mark" aria-hidden="true">0i</span><span><b>Example Book</b><small>1 chapter</small></span></a></li>
```

- the shelf heading `Five books, one way in.` → `Six books, one way in.`.

## 7. 404 — `home/404.html`

- Two search strings and the drawer label → "six books" as above;
- "The five books are still here." → "The six books are still here.";
- `<h2 class="zi-label">Five books</h2>` → "Six books";
- add the drawer `<li>` (root-absolute: `href="/0i/example-book/index.html"`);
- add to `.nh-404-links`:
  `<li><a href="/0i/example-book/index.html">Example Book</a> · <a href="/0i/example-book/index.html#contents">Contents</a></li>`.

Do not reintroduce a bare "/" Home card.

## 8. Book-kit — `packages/book-kit/build.mjs`

```js
const SHORT_NAMES = {
  // …
  'example-book': 'Example Book',
};

const DRAWER_BOOKS = [
  // … five existing rows …
  ['example-book', 'Example Book', '1 chapter'],
];

const BOOK_LINKS = [
  // Overview, Contents, How to read, Glossary …
];
// Add only the optional entries the new book actually has:
// if (BOOK_SLUG === 'example-book') BOOK_LINKS.push(['map', 'Map', 'hld-maps.html']);
// if (BOOK_SLUG === 'example-book') BOOK_LINKS.push(['practice', 'Practice', 'practice.html']);
// if (BOOK_SLUG === 'example-book') BOOK_LINKS.push(['run', 'Run the code', 'run-the-code.html']);
```

Also change `<p class="zi-drawer-label">Five books</p>` in `siteDrawer()` to
"Six books" and the file comment on line 816 ("The five books moved from …") to
"the six books". The kit emits the drawer (shell v3's only navigation panel;
there is no left panel) from these arrays, so a rebuild updates all three Node
books.

## 9. AI book — `projects/ai-engineering/tools/bookkit/render.py`

The AI header and drawer are generated; never edit the `<!-- sync:header -->`
region in the pages themselves.

```py
_PROJECTS = (("ai-engineering", "AI Engineering", "43 chapters · 8 projects"),
             ("system-design", "System Design", "108 chapters"),
             ("sql-and-nosql", "SQL and NoSQL", "17 chapters"),
             ("authentication-and-security", "Behind the Login", "40 chapters"),
             ("url-to-pixels", "URL to Pixels", "24 stages"),
             ("example-book", "Example Book", "1 chapter"))
```

Change `<p class="zi-drawer-label">Five books</p>` in `_header()` to "Six
books" and the comment on line 31 ("The drawer's five books") to "six books".
Then update `projects/ai-engineering/tools/tests/test_render.py`
(`test_header_drawer_has_five_books_and_booklinks`): the label list and the
`data-book` order must include `example-book`. Run `make -C
projects/ai-engineering sync` to rewrite the pages — the roughly 60 AI pages
carry this markup inside `<!-- sync:header -->`, so never edit them by hand —
and `make -C projects/ai-engineering sync-check` to prove there is no drift.

## 10. URL to Pixels — `projects/url-to-pixels/index.html`

Its drawer is hand-written. Change the "Five books" label, add the `<li>` from
§6 with `href="example-book/index.html"` (sibling path from `projects/`), and
update the search strings in its bar. Keep "This book" out of its menu (R22/R23);
the ☰ menu is the only navigation panel.

## 11. Fixtures (keep the shell checks green)

`scripts/fixtures/shell.html`, `scripts/fixtures/shell-home.html`,
`scripts/fixtures/{search,bar,bar-ai,bar-home}.html` all contain the five-book
drawer. Update their labels and rows when the count changes, or the fixture
screenshots will disagree with the site. `scripts/fixtures/bar.html:36` also
has prose ("the round-2 drawer: five books with counts only").

## 12. Screens, CI and gates

- `scripts/screens.list`: add `<id> <id>/index.html`, `<id>/glossary.html`, one
  chapter and one special page. `scripts/screens.mjs`, `a11y.mjs` and
  `offline.mjs` read this list.
- `.github/workflows/zero-index.yml`: rename "Build the three books" and add a
  step `working-directory: projects/<id>`, `run: node build.mjs --strict`.
- `scripts/site.config.json`: no change — it holds only the production baseUrl.
- `scripts/build-site.mjs` `AI_ALLOWED_DIRS` and the labs URL: no change for a
  Node book.

## 13. Checkers and tests that hard-code five books

The dry run found that the gates themselves count the shelf. All of these must
be updated for a sixth book; none of them are edited by this skill. Line numbers
are from the integrated `nav4` tree.

| File : line | Current hard-coded value | Exact edit |
|---|---|---|
| `scripts/search-check.mjs:29` | `const BOOK_IDS = ['ai-engineering', 'system-design', 'sql-and-nosql', 'authentication-and-security', 'url-to-pixels'];` | Append `'example-book'` to `BOOK_IDS`. Leave line 30 alone: `NODE_IDS = BOOK_IDS.filter((b) => b !== 'ai-engineering' && b !== 'url-to-pixels')` picks up the new node book automatically. `allRecords()` (line 60), the legacy check (line 104) and the size report (lines 619/621) iterate these arrays, so no other edit is needed here. |
| `scripts/topbar.mjs:37–38,148` | `const BOOK_SLUGS = ['ai-engineering', 'system-design', 'sql-and-nosql', 'authentication-and-security', 'url-to-pixels'];` and `if (slugs.length !== 5 \|\| BOOK_SLUGS.some((slug) => !slugs.includes(slug)))` | Append `'example-book'` to `BOOK_SLUGS` and change `slugs.length !== 5` to `slugs.length !== BOOK_SLUGS.length`. Also update the comment on line 135 ("name the five books"). `scripts/topbar.mjs` has a hard-coded Playwright path and is skipped in NAV4 worktrees (`CONTRACTS.md` §7), but it still needs this edit for real CI. |
| `projects/ai-engineering/tools/site-tests/tests/behaviour.spec.ts:47` | ``expect(hrefs, `${path}: five books`).toHaveLength(5);`` | Change the message to `${path}: six books` and `toHaveLength(5)` to `toHaveLength(6)`. The same loop resolves every drawer href under `public/`, so the new book's `index.html` must have been built first. |
| `projects/ai-engineering/tools/site-tests/tests/layout.spec.ts:63–74` | Test name `"the site drawer has five books and focus handling"` and `await expect(drawer.locator(".zi-drawer-books a[data-book]")).toHaveCount(5);` | Change the test name to "six books" and the drawer count to 6. Leave `await expect(drawer.locator(".zi-booklinks a")).toHaveCount(7);` unchanged — AI's own "This book" list is not growing. |
| `projects/ai-engineering/tools/tests/test_pagecheck.py:112,115–116` | `assert len(hrefs) == 5` and the comment "the other four escape into sibling slugs" | Change to `assert len(hrefs) == 6` and "the other five escape into sibling slugs". The loop below already accepts any sibling-project href, so no further edit. |
| `projects/system-design/tools/check.py:276–280,288` | `'the drawer has five book links on every page'` with `all(len(hrefs) == 5 …)`; `'the five book rows show counts only, not kind words'` with `metas == ['43 chapters · 8 projects', '108 chapters', '17 chapters', '40 chapters', '24 stages']`; regex `r'Paths\|Search all five books\|Switch theme\|Notes and highlights'` | Change both labels to "six", `len(hrefs) == 6`, append `'1 chapter'` to `metas` **in the same order as the drawer rows**, and change the regex to `Search all six books`. |
| `projects/system-design/tools/check.py:494–496` | `'phone: the drawer has five books and the book-local links'` with `await pg.locator('#zi-drawer .zi-drawer-books a').count() == 5` | Change the label to "six books" and the drawer count to 6. Leave `await pg.locator('#zi-drawer .zi-booklinks a').count() == 5` unchanged — System Design's "This book" list is not growing. |

**Re-grep used to find these** (run after the edits, from the repo root; the
book ids are written out so a future book id cannot be missed):

```sh
grep -rnE "BOOK_IDS|BOOK_SLUGS|toHaveLength\\(5\\)|count\\(\\) == 5|len\\(hrefs\\) == 5|five books|Five books" \
  scripts projects packages shared home docs .github \
  --include=*.mjs --include=*.js --include=*.ts --include=*.py --include=*.html --include=*.yml \
  | grep -v node_modules
grep -rnE "'ai-engineering'.*'system-design'.*'sql-and-nosql'" \
  . --include=*.mjs --include=*.js --include=*.ts --include=*.py --include=*.html \
  --exclude-dir=node_modules --exclude-dir=public --exclude-dir=dist --exclude-dir=.git
```

Every remaining `== 5` in `projects/ai-engineering/code/**` belongs to a code
exercise or test fixture (for example `test_checkpoints.py`, `retrieval.test.ts`)
and has nothing to do with the book shelf. Do not change those.

## Quick verification

```sh
make site
node scripts/search-check.mjs
node scripts/contrast.mjs
make -C projects/ai-engineering sync-check
make -C projects/ai-engineering test-tools
```

Then walk `reference/checklist.md` to the end.
