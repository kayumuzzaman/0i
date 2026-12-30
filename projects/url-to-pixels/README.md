# Browser Request Visualization

## What it is

One page that visualizes what happens when you type `google.com` and press <kbd>Enter</kbd> — from keypress to pixels.

**Live:** https://kayumuzzaman.github.io/0i/url-to-pixels/

One page, `index.html`, with its own figures and scripts inside. It uses the site's shared fonts, colors, header and search from `projects/shared/`, and it has no build step.

24 stages across 6 stops: Keys → OS → Browser decides → Network → Server → Browser draws. Plain-words summary per stage, with diagrams and verifiable details.

Visualization inspired by [alex/what-happens-when](https://github.com/alex/what-happens-when) — the classic deep-dive on the same question. This is a visual retelling with updated info (last checked December 2026), not a fork.

## Read it

Open `index.html` in a browser, or serve the `projects` folder, so that the shared files are found too:

```bash
cd projects
python3 -m http.server 8000
# → http://localhost:8000/url-to-pixels/
```

## Build

No build step: `index.html` is the published page.

## Test

`scripts/pixels-check.mjs` opens the built page in Chromium at two widths, steps through all 24 stages, presses every tab and fails on a console error or a page that scrolls sideways. GitHub runs it. From the repository root:

```bash
node scripts/build-site.mjs && node scripts/pixels-check.mjs
```

It needs the Playwright install of `projects/ai-engineering/tools/site-tests`.

## Layout

`index.html` holds the whole page; `project.json` describes the book to the home page. Shared files live in `projects/shared/`.

## Writing guide

No writing guide: this is a single-page project.

## License

No `LICENSE` file in this project yet.
