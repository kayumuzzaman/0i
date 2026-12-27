# Behind the Login

## What it is

Source and build for a multi-page HTML e-book on tokens, authentication, authorization and secure systems. It follows one fictional product, WorkSphere, through twelve stages. Zero dependencies, no frameworks, no external requests. It uses the build system and design of [The System Design Fieldbook](https://github.com/kayumuzzaman/0i/tree/main/projects/system-design).

Search palette (Ctrl K or /), glossary with plain-language detail, a saved reading position (footer and home continue card), an "On this page" reading timeline, playable protocol diagrams (sequence flows with scenes and state readouts), calculators and in-browser labs (PKCE, JWT, DPoP, CSP), quick checks, predictions, exercises and decision trees, a Practice page that collects missed questions, highlights and notes (kept in the reader's browser only), dark and light themes, and a phone layout with a bottom reading bar.

## Read it

- Live: https://kayumuzzaman.github.io/0i/authentication-and-security/.
- From disk: open `dist/index.html` after a build.
- Locally over HTTP: `npx serve dist`, then open the address it prints.

## Build

Requires Node 18+. No install step.

```sh
node build.mjs              # build into dist/ + check links
npx serve dist              # preview locally
```

Published as part of Zero Index (see the root README).

## Test

```sh
node build.mjs --strict     # also fail on unconverted figures
python3 tools/smoke.py dist <slug> [...]   # optional Playwright browser checks
python3 tools/prose.py <slug>              # style report for one chapter
cd companion && node --test tests/*.test.ts   # the companion project's checkpoints (Node 22.18+)
```

## Layout

```
book.config.json          title, author, site URL, "kit" options (see ../../packages/book-kit/README.md)
build.mjs                 three-line wrapper around ../../packages/book-kit/build.mjs
src/outline.json          parts and chapters in order (the table of contents)
src/chapters/<slug>.html  one HTML fragment per chapter
src/glossary/<slug>.json  plain-language glossary detail for terms a chapter defines
src/pages/                about page, practice page, clickable system-map SVG
src/assets/               btl.js (quizzes, exercises, decision trees, practice); fonts;
                          book.css / book.js / figures.js / notes.js come from the shared kit
src/assets/widgets/       one calculator or lab script per chapter, loaded only there
AUTHORING.md              the chapter format and authoring standard: read before writing
STORY.md                  the WorkSphere story bible: canonical people, IDs, decisions
docs/                     the original brief and the accuracy review reports
tools/                    browser smoke test, screenshots, prose checks
companion/                the companion project: a WorkSphere login app in six checkpoints (Node 22, no dependencies; see its README)
dist/                     generated output (git-ignored)
```

A chapter is published when `src/chapters/<slug>.html` exists for a slug in `outline.json`; numbering follows `outline.json` order. Chapter files are HTML fragments with a `<!--meta {...}-->` header; the build adds all chrome.

### Keeping in step with the Fieldbook

`book.css`, `figures.js`, `notes.js`, the reader core of `book.js` and the page templates in `build.mjs` come from the Fieldbook. A fix to one of those files in either book (for example the Fieldbook's pager-width fix, already included here) should be copied to the other by hand.

## Writing guide

See [AUTHORING.md](AUTHORING.md) for the chapter format and authoring standard.

## License

Fonts (Atkinson Hyperlegible and JetBrains Mono) are SIL OFL 1.1; see `shared/fonts/LICENSES.txt` at the repository root. The book's text, diagrams and code are © 2026 Kayumuzzaman Robin under CC BY 4.0; see `LICENSE` and the about page.
