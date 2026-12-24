# Checklist — empty folder to merged book

Copy this file into the task notes and tick each box. Every step names the
check that closes it. Run commands from the repository root unless a `cd` is
shown. Record the last lines of each check in DONE.

## A. Study and decide

- [ ] Read `shared/SHELL.md` end to end, starting with the authoritative
      "NAV5 — shell v3" section, and both fixtures
      (`scripts/fixtures/shell.html`, `shell-home.html`).
      Check: you can point at `#zi-drawer`, `.zi-menu-sep`, `.zi-side-head`,
      `.zi-side-mark`, `.zi-booklinks`, `.zi-side-toc`, the `details.zi-side-part`
      with only the current part `open`, `.zi-side-overview`, `.zi-side-pos`,
      the two `data-zi-theme-icon` SVGs, `.zi-chead`, `.zi-onpage`, `.zi-sources`,
      `.zi-pager`, `.zi-foot` and `button.zi-totop` in a built page, and confirm
      there is **no** `.zi-shell` or `.zi-side`.
- [ ] Read the NAV5 task bundle (`CONTRACTS.md` §3–§4, `PLAN-5.md` §2/§4/§6)
      and `packages/book-kit/README.md`. The bundle is supplied with the build
      task; it is not a file in this repository.
- [ ] Fix the four names: id, short name, full title, accent. Check: each is a
      real value, not a placeholder; the accent passes
      `node scripts/contrast.mjs`.
- [ ] Decide which "This book" items are optional for this book
      (Run the code / Map / Practice / Capstone / Sources). Check: the list in
      §2.2 of `SKILL.md` and the actual `BOOK_LINKS` in the kit agree.

## B. Scaffold and write

- [ ] `cp -R templates/book projects/<id>` and follow
      `templates/book/README.md` steps 2–7. Check: every file listed in
      `reference/registration.md` §1 exists.
- [ ] Set `book.config.json` (`kit.book`, `kit.shortTitle`, `title`,
      `storePrefix`, `factsChecked`, `siteUrl`) and `project.json` (`slug`,
      `book`, `order`). Check: `node -e "JSON.parse(require('fs').readFileSync('projects/<id>/book.config.json'))"` and the same for `project.json`.
- [ ] Write `src/outline.json` with every part and chapter and an `about`
      appendix. Check: `cd projects/<id> && node build.mjs --strict` prints
      "All internal links and anchors resolve."
- [ ] Write each chapter source with a `<!--meta … -->` head, dated `<h2>`s,
      `<dfn>` terms, a playable or still figure with `<figcaption>`, and
      `<section class="sources">`. Check: strict build and
      `node scripts/count-steps.mjs .baseline/html public`.
- [ ] Add richer glossary entries in `src/glossary/<slug>.json` and replace
      the system-map SVG, `about.html` and `practice.html`. Check: the built
      `glossary.html` contains each term's sentence; the home page shows the map.
- [ ] If the book has code: every block is synced or captioned as a fragment,
      and setup lives in one guide. Check: `make -C projects/ai-engineering sync-check`,
      `make -C projects/ai-engineering test-tools`,
      `make -C projects/ai-engineering test-solutions`,
      and no duplicated setup sentence in the pages.

## C. Register

Work down `reference/registration.md` §2–§13 and tick each file as edited:

- [ ] §2 `scripts/build-site.mjs` — `BOOK_TITLES`, `BOOK_ICONS`.
- [ ] §3 `scripts/build-search-index.mjs` — `BOOKS`, `CRUMB_ALIASES`,
      `buildNode`/`extractSteps`, `groups`, `stepGroups`, `partSources`,
      `chapterStats`.
- [ ] §4 `shared/search/palette.js` — `BOOK_IDS`, `SHORT`, `QUICK_LINKS`,
      load order, "five books" strings.
- [ ] §5 `shared/tokens.css` (light + dark accent) and `scripts/contrast.mjs`.
- [ ] §6 `home/index.html` — search strings, drawer label and row, shelf heading.
      The shelf cards are generated; do not hand-add one.
- [ ] §7 `home/404.html` — search strings, drawer row, "Five books" labels,
      `.nh-404-links` row.
- [ ] §8 `packages/book-kit/build.mjs` — `SHORT_NAMES`, `DRAWER_BOOKS`,
      optional `BOOK_LINKS`, drawer label.
- [ ] §9 `projects/ai-engineering/tools/bookkit/render.py` `_PROJECTS` and
      drawer label; `tools/tests/test_render.py` expectations; then
      `make -C projects/ai-engineering sync`.
- [ ] §10 `projects/url-to-pixels/index.html` — drawer label, row, search string.
- [ ] §11 shell fixtures — drawer labels and rows.
- [ ] §12 `scripts/screens.list` rows and `.github/workflows/zero-index.yml`
      build step.
- [ ] §13 the checkers and tests that count the shelf: `scripts/search-check.mjs`
      `BOOK_IDS`, `scripts/topbar.mjs` `BOOK_SLUGS` + length, AI site tests
      `behaviour.spec.ts:47` and `layout.spec.ts:63–74`, AI
      `tools/tests/test_pagecheck.py:112`, and `projects/system-design/tools/check.py`
      lines 276–280, 288 and 494–496. Leave each book's own `.zi-booklinks`
      count alone (AI 7, System Design 5). Update the matching code comments
      too (`search-check.mjs` has none; `topbar.mjs:135`, `render.py:31`,
      `build.mjs:816`, `palette.js:2`, `bar.html:36`).
- [ ] Check: run the two re-grep commands in `registration.md` §13. "Five books"
      remains only in fixtures you deliberately left alone; "six books" appears
      everywhere the shelf is counted. Ignore `== 5` inside
      `projects/ai-engineering/code/**` — those are code exercises, not books.

## D. Build and gate

- [ ] `cd projects/<id> && node build.mjs --strict` — zero problems.
- [ ] `make site` — all projects build; `check-site: … no broken links or stale URLs`.
- [ ] `make check-labs` — the book is in `BOOKS` in `scripts/labs.mjs` and every
      chapter has a lab that passes.
- [ ] `node scripts/search-check.mjs` — PASS lines for catalog and URLs.
- [ ] `node scripts/a11y.mjs` (set `ZI_PORT` if busy) — no serious/critical
      violations at 1280 and 390 in both themes.
- [ ] `node scripts/anchors.mjs` — in-page links land below the sticky bar.
- [ ] `node scripts/contrast.mjs` — the new accent passes both themes.
- [ ] `node scripts/offline.mjs` — zero off-origin requests.
- [ ] `node scripts/count-steps.mjs .baseline/html public` — step totals unchanged.
- [ ] `node scripts/figure-scale.mjs <refDir> <newDir>` — every figure fits the
      46 rem text column (edges equal to the prose), its SVG labels are ≥12 px at
      1280 or Enlarge is available, and there is no 390 px sideways scroll.
- [ ] Text check: `node scripts/snapshot.mjs <before>`,
      `node scripts/snapshot.mjs <after>`,
      `node scripts/compare-html.mjs <before> <after>`. Every removal is on the
      allow list with a reason; nothing else disappeared.
- [ ] Code tests (books with code): `make test`,
      `cd projects/ai-engineering/code/ts && pnpm test`,
      `cd projects/ai-engineering/code/py && uv run pytest`.
- [ ] Screenshots: add the new pages to `scripts/screens.list` and run
      `node scripts/screens.mjs <outDir>`. Look at 1280 and 390 in light and
      dark; confirm no sideways scroll and no console errors.
- [ ] Side-by-side: open the new book's home, a chapter, the glossary and one
      special page next to `sql-and-nosql`'s equivalent at 1280 and 390 in both
      themes; head, chips, On this page box, menu and footer align, and the main
      column has the same geometry in every book.

## E. Finish

- [ ] No new site page links to a removed path (`search.html`, `paths.html`,
      `notes.html`, `home/search.html`).
- [ ] No content was removed without an exact-text entry in DONE and on the
      removal allow list.
- [ ] No secrets or `.env` staged; `git status` clean after committing in small
      commits.
- [ ] Report every value you invented by mistake as a decision to fix; never
      invent a fact, date, number or source.
- [ ] Do not push, publish or open a PR without the owner's OK.
