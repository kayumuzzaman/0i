# SQL and NoSQL

## What it is

Formerly titled *Rows and Documents*.

Source and build for a multi-page HTML e-book that teaches SQL and NoSQL, from the first query to the data model, on one fictional online shop (Jhuri). PostgreSQL for the SQL half; MongoDB, Redis and DynamoDB for the NoSQL half. No frameworks and no external requests. It uses the build system and design of [The System Design Fieldbook](https://github.com/kayumuzzaman/0i/tree/main/projects/system-design) and [Behind the Login](https://github.com/kayumuzzaman/0i/tree/main/projects/authentication-and-security).

Everything the other two books have (search palette, glossary, a saved reading position (footer and home continue card), an "On this page" timeline, playable figures, quick checks, predictions, exercises, a Practice page, dark and light themes, a phone layout), plus:

- **Queries you can run.** Every runnable SQL block shows the result PostgreSQL returned when the book was built. **Run** and **Edit** execute it again in the reader's browser, on PostgreSQL 18 compiled to WebAssembly ([PGlite](https://pglite.dev/), vendored in `src/assets/vendor/pglite`, about 5 MB compressed, loaded on the first Run only). With scripts off, in print, or opened from disk, the static results remain.
- **Row-flow figures.** Playable figures that show rows being read, matched, rejected and sent to a result, written in a short text form (`x-rows`).
- **Real sessions** for MongoDB, Redis and DynamoDB, recorded on the engines, since those cannot run in a page.

## Read it

- Live: https://kayumuzzaman.github.io/0i/sql-and-nosql/.
- From disk: open `dist/index.html` — the static results remain visible with scripts off.
- Locally over HTTP: `npx serve dist` (the Run buttons need http, not file://).

## Build

Requires Node 18+. No install step.

```sh
node build.mjs              # build into dist/ + check links
node tools/sql.mjs "SELECT name FROM customers LIMIT 3"   # try a query on the sample data
node tools/results.mjs --all                              # re-run every runnable block and save the results
node tools/drills.mjs                                     # every practice question: empty fails, answer passes, mistakes caught
```

Published as part of Zero Index (see the root README). Saved query results are committed in `src/results/`, so the build needs no database.

## Test

```sh
node build.mjs --strict     # also fail on unconverted figures
python3 tools/smoke.py dist <slug> [...]   # optional Playwright browser checks, including every Run button
python3 tools/prose.py <slug>              # style report for one chapter
```

## Layout

```
book.config.json          title, author, site URL, home-page text, "kit" options (see ../../packages/book-kit/README.md)
build.mjs                 three-line wrapper around ../../packages/book-kit/build.mjs
src/outline.json          parts and chapters in order (the table of contents)
src/chapters/<slug>.html  one HTML fragment per chapter
src/results/<slug>.json   what each runnable SQL block returned (written by tools/results.mjs, never by hand)
src/glossary/<slug>.json  plain-language glossary detail for terms a chapter defines
src/data/                 the Jhuri shop: shop.sql (PostgreSQL), big.sql (large tables for the index chapter),
                          shop.json and mongo-seed.js (the same data for the NoSQL chapters)
src/pages/                about page, practice page, the clickable map on the home page
src/assets/               btl.js (quizzes, exercises, decision trees, practice; shared with Behind the Login);
                          rd.css, sqlbox.js and sqlbox-worker.js (this book: result tables, Run and Edit,
                          PostgreSQL in a worker, row-flow styles); fonts;
                          book.css / book.js / figures.js come from the shared kit
src/assets/vendor/pglite/ PostgreSQL compiled to WebAssembly (Apache 2.0), gzip-compressed
src/assets/widgets/       one calculator script per chapter that has one
AUTHORING.md              the chapter format and authoring standard: read before writing
DATA.md                   every row of the sample data, the cases it contains, and which chapter defines which term
tools/                    make_seed.py (regenerates src/data from one Python file), pg.mjs, results.mjs, sql.mjs,
                          drills.mjs (checks the practice questions), smoke.py, shot.py, prose.py
run/                      for the page "Run the shop yourself": redis-seed.txt, load-dynamodb.mjs, and a
                          package.json with the Node drivers (not needed to build the book)
dist/                     generated output (git-ignored)
```

A chapter is published when `src/chapters/<slug>.html` exists for a slug in `outline.json`. To turn the Run buttons off for the whole book, remove `sqlbox.js` from the `scripts` list in `book.config.json`; every result stays.

### Changing the sample data

Edit the lists in `tools/make_seed.py`, run it, then `node tools/results.mjs --all` and rebuild. Read the changed results: prose that quotes a number does not update itself.

### What it shares with the other books

`book.css`, `book.js`, `figures.js` and the page templates come from `../../packages/book-kit/`, which the Fieldbook and Behind the Login use too, so a fix there reaches all three. `btl.js` is a copy of the one in Behind the Login, with another storage key. Copy a fix from one to the other by hand. This book stores its reader state under `rd-` keys so that the three books do not overwrite each other on the same site.

## Writing guide

See [AUTHORING.md](AUTHORING.md) for the chapter format and authoring standard.

## License

Fonts (Atkinson Hyperlegible and JetBrains Mono) are SIL OFL 1.1; see `shared/fonts/LICENSES.txt` at the repository root. PGlite is Apache 2.0 and PostgreSQL is under the PostgreSQL License; see `src/assets/vendor/pglite/LICENSE`. The book's text, diagrams and code are © 2026 Kayumuzzaman Robin under CC BY 4.0; see `LICENSE` and the about page.
