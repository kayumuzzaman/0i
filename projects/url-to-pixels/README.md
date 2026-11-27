# Browser Request Visualization

## What it is

One page that visualizes what happens when you type `google.com` and press <kbd>Enter</kbd> — from keypress to pixels.

**Live:** https://kayumuzzaman.github.io/0i/url-to-pixels/

A single self-contained `index.html` (plus this README). No build, no dependencies — just open it.

24 stages across 6 stops: Keys → OS → Browser decides → Network → Server → Browser draws. Plain-words summary per stage, with diagrams and verifiable details.

Visualization inspired by [alex/what-happens-when](https://github.com/alex/what-happens-when) — the classic deep-dive on the same question. This is a visual retelling with updated info (last checked Oct 2026), not a fork.

## Read it

Open `index.html` in a browser, or serve the folder locally:

```bash
open index.html
# or
python3 -m http.server 8000
# → http://localhost:8000
```

## Build

No build step: `index.html` is the published page.

## Test

No automated tests; step through all 24 stages in the browser to check the page.

## Layout

A single self-contained `index.html`; there are no folders to rearrange.

## Writing guide

No writing guide: this is a single-page project.

## License

No `LICENSE` file in this project yet.
