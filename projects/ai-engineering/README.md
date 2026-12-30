# From Zero to AI Engineer

## What it is

A book for developers who want to become AI engineers. It needs no build step to read, and every code example comes in TypeScript and Python.

Status: all 43 chapters, 9 projects, the capstone and the appendices are written.

## Read it

- Live: https://kayumuzzaman.github.io/0i/ai-engineering/.
- From disk: open `index.html` in a browser.
- Locally over HTTP: `make serve`, then open http://localhost:8000/ai-engineering/ (run it from a folder named `ai-engineering`). The server serves the folder above the repo and binds to 127.0.0.1 only, so other machines on your network cannot reach it.

### Do the hands-on work

Setup lives in one place: [Run the code](https://kayumuzzaman.github.io/0i/ai-engineering/run-the-code.html) in the built site (source: `projects/ai-engineering/run-the-code.html`). It covers the tools and pinned versions, Codespaces, a local fork, install for both languages, keys and offline mode, every runner command, the local database, how the tests judge your work and troubleshooting. Chapter 2 teaches why the workbench is arranged this way; the guide answers "how do I run this?" so the instructions are not repeated here.

## Build

No build step: the HTML pages are the published files. Run `make sync` after editing any `<!-- sync:... -->` region so the shared header, sidebar and footer are regenerated.

## Test

Run `make check sync test` before every commit. Python tooling lives in `tools/` and runs with `uv`; Node is pinned in `.nvmrc` and Python in `.python-version`.

## Layout

`index.html`, `map.html`, `run-the-code.html` and `capstone.html` are the top-level pages; `chapters/`, `parts/`, `appendix/` and `projects/` hold the book. `assets/css/`, `assets/js/` and `assets/js/playgrounds/` hold the styles, reader JS and playgrounds; `data/` holds the book metadata and facts; `code/ts` and `code/py` hold the lab solutions; `tools/` holds the Python book kit and tests; `docs/code-check/` holds the inventory of the book's code blocks and the results of running them. These folders are not moved by the site redesign, and nothing under `code/` or `tools/` is renamed.

## Writing guide

Every chapter follows the same shape (see "How to read this book" on the book home); setup and commands are in [Run the code](run-the-code.html).

## License

No `LICENSE` file in this project yet.
