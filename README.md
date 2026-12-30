# Zero Index

One GitHub Pages site that publishes five free, illustrated projects at
<https://kayumuzzaman.github.io/0i/>:

The table is derived from the `project.json` file in each project, sorted by its
`order` field. Those files are also what `scripts/build-site.mjs` uses to build the
site and generate the home-page cards.

| Order | Path | Title | Subtitle | Kind |
|---|---|---|---|---|
| 1 | [`ai-engineering/`](projects/ai-engineering/) | From Zero to AI Engineer | A book for developers who want to become AI engineers | static-book |
| 2 | [`system-design/`](projects/system-design/) | The System Design Fieldbook | High-level and low-level design, explained from first principles | node-book |
| 3 | [`sql-and-nosql/`](projects/sql-and-nosql/) | SQL and NoSQL | From the first query to the data model | node-book |
| 4 | [`authentication-and-security/`](projects/authentication-and-security/) | Behind the Login | An engineer's story of tokens, authentication, authorization and secure systems | node-book |
| 5 | [`url-to-pixels/`](projects/url-to-pixels/) | What Happens When | A visual walk from a URL to pixels on the screen | page |

SQL and NoSQL was formerly titled *Rows and Documents*.

## Local commands

- `make site` — build every project into `public/` and check every link and canonical URL.
- `make serve` — serve `public/` at <http://127.0.0.1:8000/0i/> (localhost only).
- `make test` — run each project's own checks (book builds, AI Engineering tooling, TypeScript and Python lab suites).

`public/` is generated and git-ignored; never edit it by hand.

## Deployment

GitHub runs two workflows from `.github/workflows/`:

- `zero-index.yml` builds and checks the site on every pull request and every push
  to `main`, and deploys to GitHub Pages after a push to `main` when all its checks
  pass. On a pull request, the AI Engineering jobs run only when something they test
  has changed. When `LABS_PUSH_TOKEN` is set, a push to `main` that passes the AI
  Engineering jobs also mirrors `projects/ai-engineering` to
  `kayumuzzaman/ai-engineering-labs`.
- `run-untested.yml` runs the book code that needs a database, a container, a small
  local model or a retraining. It starts on pull requests that change such code and
  every Monday, and it never stops a deploy.

Chapter 3's `agent-review.yml` remains under `projects/ai-engineering/.github/`
as lab material; GitHub does not run nested workflows.

## Hands-on labs

Every chapter has a lab at `/labs/<book>/<chapter>.html`: a few tasks that run and check
themselves in the reader's browser (TypeScript in a worker, SQL in PostgreSQL compiled to
WebAssembly). Progress is kept in that browser only.

- `labs/<book>/<chapter>.lab.md` is the source. `labs/AUTHORING.md` explains the format.
- `shared/lab/` is the engine, with its vendored editor, type stripper and Three.js.
- `scripts/labs.mjs` builds the pages as part of `make site`.
- `make check-labs` proves each lab: the starter fails, the solution passes, every listed
  mistake is caught, and no chapter is without a lab. CI runs it before a deploy.

## AI Engineering labs in your own editor

Readers can either fork `kayumuzzaman/ai-engineering-labs` (recommended) or open a
Codespace directly from this repository using
`.devcontainer/ai-engineering/devcontainer.json`.

