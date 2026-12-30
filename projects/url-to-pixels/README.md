# Browser Request Visualization

## What it is

One page that visualizes what happens when you type `google.com` and press <kbd>Enter</kbd> — from keypress to pixels.

**Live:** https://kayumuzzaman.github.io/0i/url-to-pixels/

One `index.html` with no build step of its own. It loads its fonts, colours, menu and search from `shared/` at the repository root.

24 stages across 6 stops: Keys → OS → Browser decides → Network → Server → Browser draws. Plain-words summary per stage, with diagrams and verifiable details.

Visualization inspired by [alex/what-happens-when](https://github.com/alex/what-happens-when) — the classic deep-dive on the same question. This is a visual retelling with updated information, not a fork. The page's footer says when its facts were last checked.

## Read it

Read it at the live address, or build the whole site from the repository root:

```sh
make site
make serve   # http://127.0.0.1:8000/0i/url-to-pixels/
```

The page needs the site around it: opened from this folder alone, it has no styles, menu or search.

## Build

No build step: `make site` copies `index.html` as it is.

## Test

`node scripts/pixels-check.mjs`, from the repository root after `make site`, opens all 24 stages in Chromium at a desktop and a phone width. It uses the Playwright install of the AI Engineering site tests. GitHub runs it on every pull request.

## Layout

`index.html` is the page. `project.json` holds its title and its place on the site's home page.

## Writing guide

No writing guide: this is a single-page project.

## License

No `LICENSE` file in this project yet.
