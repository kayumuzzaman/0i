# The System Design Fieldbook

## What it is

Source and build for a multi-page HTML e-book on high-level and low-level system design. Zero dependencies, no frameworks, no external requests.

Search palette (Ctrl K or /), glossary, a saved reading position (the footer and the home page's continue card take you back to where you stopped), an "On this page" reading timeline, step-by-step playable figures, charts with values, calculators, highlights and notes (kept in the reader's browser only), self-check questions, dark-first and light themes, and a phone layout with bottom reading bar.

## Read it

- Live: https://kayumuzzaman.github.io/0i/system-design/.
- From disk: open `dist/index.html` after a build.
- Locally over HTTP: `npx serve dist`, then open the address it prints.

## Build

Requires Node 18+. No install step.

```sh
node build.mjs              # build into dist/ + check links
npx serve dist              # preview locally
```

## Test

```sh
node build.mjs --strict     # also fail on unconverted figures
python3 tools/check.py      # optional Playwright browser checks
```

## Layout

```
book.config.json      title, author, site URL, "kit" options (see ../../packages/book-kit/README.md)
build.mjs             three-line wrapper around ../../packages/book-kit/build.mjs
src/outline.json      parts and chapters in order (the table of contents)
src/chapters/<slug>.html  one HTML fragment per chapter
src/pages/            about page + clickable system-map SVG
src/assets/           calculators.js (this book only), book-extra.css (ditto), fonts
                      book.css / book.js / figures.js / notes.js come from the shared kit
FIGURES.md            generated figure-status report (written by the build, git-ignored)
figures.plan.json     per-figure kind: play, values, or still
tools/                browser checks, drawing sync, figure/prose helpers
code/                 TypeScript behind Parts IX–XII (see code/README.md)
dist/                 generated output (git-ignored)
```

A chapter is published when `src/chapters/<slug>.html` exists for a slug in `outline.json`; numbering follows `outline.json` order. Chapter files are HTML fragments with a `<!--meta {...}-->` header; the build adds all chrome (topbar, contents, rail, footer, search index, glossary). Custom tags (`x-ref`, figures, code blocks, callouts, calculators) and the diagram vocabulary are documented in the chapter skeleton described in this section.

## Writing guide

The chapter format is described under **Layout** above; figure kinds are set per figure in `figures.plan.json`, and `node build.mjs` writes a figure-status report to `FIGURES.md`.

## License

Fonts (Atkinson Hyperlegible and JetBrains Mono) are SIL OFL 1.1 — see `shared/fonts/LICENSES.txt` at the repository root. The book's text, diagrams and code are © 2026 Kayumuzzaman Robin under CC BY 4.0 — see `LICENSE` and the about page.
