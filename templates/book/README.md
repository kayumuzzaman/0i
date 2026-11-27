# Example Book — book-kit template

A minimal Zero Index book that builds with `node build.mjs --strict` and renders
in shell v3 (menu-only navigation, no left panel). It is a scaffold, not a registered
book: `scripts/build-site.mjs`
only discovers projects under `projects/`, so this folder is never built into
`public/`.

## Build it here

```sh
cd templates/book
node build.mjs --strict
```

The build writes `dist/` (and a generated `FIGURES.md`). Both are ignored by
Git. Open `dist/index.html` after copying the repo's `shared/` folder next to
`dist/` — a standalone build does that copy for you, so `dist/shared/` is
already there.

## Copy and rename

1. `cp -R templates/book projects/<book-id>` (run from the repo root).
2. In `projects/<book-id>/book.config.json`, set `title` (full title),
   `kit.shortTitle` (short navigation name), `kit.book` (the id),
   `kit.storePrefix` (two letters), `subtitle`, `description`, `intro`,
   `mapTitle`, `mapBlurb`, `author` and `factsChecked`. Add `siteUrl` when the
   production address is known.
3. In `project.json`, set `slug`, `title`, `subtitle`, `description`, `book`
   and `order`. `kind` stays `node-book`, `build` stays `node build.mjs`,
   `test` stays `node build.mjs --strict` and `publish` stays `dist`.
4. In `src/outline.json`, replace the one part and the one chapter with the
   real outline. `appendices` must keep an `about` entry (the "How to read"
   page); a `practice` entry is optional.
5. Write one `src/chapters/<slug>.html` per chapter. Keep the `<!--meta … -->`
   header: `description`, `lede` and `checked` feed the chapter head. See
   `.claude/skills/new-book/SKILL.md` for the writing rules.
6. Replace `src/pages/system-map.svg` and the text in `about.html` and
   `practice.html`.
7. Register the book everywhere listed in
   `.claude/skills/new-book/reference/registration.md`, then run the checks in
   `.claude/skills/new-book/reference/checklist.md`.

## What the kit generates

| Source | Output |
|---|---|
| `book.config.json`, `src/outline.json` | `dist/index.html` (home with `#contents` and the map) |
| `src/chapters/<slug>.html` | `dist/<slug>.html` (chapter, shell v3 head, sources, pager) |
| `src/pages/about.html` | `dist/about.html` ("How to read this book") |
| `src/pages/practice.html` | `dist/practice.html` |
| `src/glossary/*.json` | richer entries in `dist/glossary.html` |
| `src/pages/system-map.svg` | the map on the home page |
| `figures.plan.json` (optional) | the figure-status report in `FIGURES.md` |

The kit emits the exact shell v3 markup from the "NAV5 — shell v3" section of
`shared/SHELL.md`: one bar (with both theme icons and no book-specific
classes or buttons), the ☰ drawer holding the five books, a `.zi-menu-sep`,
`.zi-side-head` / `.zi-side-mark`, `.zi-booklinks`, `.zi-side-toc` (only the
current part `open`, with `.zi-side-overview` rows) and `.zi-side-pos`, then
`.zi-main` and `.zi-foot`. There is no `.zi-shell` and no `.zi-side` left panel.
The chapter head uses the `·` eyebrow, chips in section / level / time / checked
/ counts order with count chips linking to their targets, an On this page box
without count links, and figures, tables and calculators at the 46 rem text
width. Do not hand-write those pieces or add a back-to-top link: `shared/zi.js`
injects the floating button on every page that loads it.

The sample TypeScript block is `data-kind="illustrative"` on purpose. In a real
book, replace it with code synced from a tested file, or caption it as a
fragment that points to one. See PLAN-4 §5.
