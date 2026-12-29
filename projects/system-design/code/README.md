# Code for the book

Every TypeScript listing in the low-level design chapters (Parts IX and X) is an excerpt of a file in
this folder. In the high-level case studies (Part XI) and the chapters on AI systems (Part XII) the code
is small, seeded simulations and models that make each chapter's numbers checkable. The course track
(Part XIII, chapters 103 to 108) follows one shoe shop through the patterns of a video course, with
the same kind of seeded simulation. Every result those chapters quote ("in a test, …", "in the simulation, …")
is the output of the `test*.ts` file beside it, or of the `figures.ts` file that prints the data its
figures are drawn from.

Parts I to VIII have code here for four chapters so far, where a chapter reports what its own listing did
in a test: `32-probabilistic-structures` (the Bloom filter's false positives, the missing mixing step and
the count-min sketch), `42-resilience-patterns` (the circuit breaker, the token bucket and the boundary
burst), `48-observability` (merged histograms and head sampling) and `54-cryptography-in-practice` (the
signed request). Their listings in the chapters are these files. Other results in those parts are not
here yet, and some cannot be: the load test of chapter 49 and the point-in-time restore of chapter 50 ran
on a PostgreSQL 16 server, and the passkey check of chapter 51 and the markup test of chapter 55 ran in a
browser.

```
npm install      # typescript and @types/node, nothing else
npm test         # type-check everything, then run every chapter's tests
sh check.sh 60   # type-check everything, run chapter 60 only
```

Needs Node 22.18 or later. Node 24 is recommended. The files are run directly with `node file.ts`: Node
removes the type annotations and runs what is left. That works because the code keeps to
"erasable" TypeScript, which `tsconfig.json` enforces with `erasableSyntaxOnly`:

- no `enum` (string-literal unions instead)
- no constructor parameter properties (fields are declared, then assigned in the constructor)
- no runtime `namespace`
- `import type` for types, and imports written with the `.ts` extension

Notes on particular chapters:

- `60-structural-patterns/mem.ts` is a measurement, not a test. Run it with
  `node --expose-gc 60-structural-patterns/mem.ts`. Its numbers depend on the Node version and the machine.
- `62-concurrency-in-code` starts worker threads and prints timings. The timings in the chapter are
  from a two-core machine and will differ on yours. The plain shared counter gives a different wrong
  total on every run, which is the point of that test.
- `64-application-architecture` uses Node's built-in `node:sqlite` module, which needs Node 22.13 or
  later and prints an "experimental" warning on Node 22 and 24. `node 64-application-architecture/main.ts`
  starts the example server on port 8080 and creates `orders.db` in the current folder.
- `67-lld-parking-lot` also uses `node:sqlite`, for the atomic claim of a spot.
- Some files print data instead of testing, and the chapters' figures are drawn from their output:
  `67-lld-parking-lot/fees.ts`, `68-lld-elevator/trace.ts`, `70-lld-lru-cache/trace.ts`, `71-lld-rate-limiter/figures.ts`, `72-lld-splitwise/figures.ts`,
  and `68-lld-elevator/test68.ts --json`.
- `70-lld-lru-cache/bench.ts` and `70-lld-lru-cache/mapfront.ts` are measurements. Run them with `node`. The
  times in the chapter are from one run on a two-core machine and will differ on yours.
- `71-lld-rate-limiter/memory.ts` measures bytes per client for each algorithm. Run it with
  `node --expose-gc 71-lld-rate-limiter/memory.ts`.
- Every folder from chapter 71 to 102, and chapter 108, has a `figures.ts` that prints the JSON its
  figures are drawn from, for example `node 77-hld-url-shortener/figures.ts`. Chapter 95 is an exception:
  its figures use the output of `test95.ts` and `measure.ts`. Chapters 103 to 107 have no `figures.ts`;
  their figures use numbers that their tests print.
- Part XII uses a stand-in model, a small deterministic program, never a network call, so its results
  are the same on every run.
- Some files are measurements of real software, not tests, and are not run by `npm test`. They need a
  server running on your machine, take its address as arguments, print JSON, and give different
  numbers on different machines; the chapters quote one run:
  `92-hld-leaderboard/redis.ts` (a Redis server), `92-hld-leaderboard/postgres.ts`,
  `93-hld-ticket-booking/hotrow.ts` and `95-hld-digital-wallet/transfer.ts` (PostgreSQL with `psql`
  and `pgbench`). The header comment of each file gives the command.
- Other timings are measured in Node alone and also differ between machines:
  `95-hld-digital-wallet/measure.ts`, `98-hld-metrics-and-logging/logbench.ts` and the `bench.ts` files.
- The `.mmd` files in `58-uml-diagrams` are the Mermaid sources shown in that chapter.
- `npm test` runs none of the files in the three items above. The repository's
  `.github/workflows/run-untested.yml` check runs them on GitHub's `ubuntu-latest` runner: every
  `figures.ts`, the measurement files that need only Node, and the four server scripts against
  PostgreSQL 18.7 and Redis 8.12.2 containers, with the runner's own `pgbench`. It checks that each
  file runs, that the server scripts print valid JSON and that no committed file changes. It does not
  compare the numbers with the chapters, which quote one run on another machine.

## Course track (103 to 108)

Each of the six folders `103-course-one-application` to `108-course-one-order` stands alone: it can be
read, copied and run without the others. To keep that true, the folders copy their shared code instead
of importing it from a neighboring folder.

- **The kernel rule.** Five files are the course's kernel: `random.ts` (the seeded random numbers),
  `sim.ts` (virtual time and a simulated network), `contract.ts` (the shop's types and events),
  `world.ts` (the payment company, warehouse, email sender, recommendation service and broker) and
  `shop.ts` (the 12 shoes, five customers and the numbers taken from the video). They are byte-identical
  in all six folders, and the first line of each says so. Change one only by changing all six.
- **The drift check.** `108-course-one-order/test108.ts` reads the five kernel files in every folder
  from 103 to 108 and fails, naming the folder, if any copy differs. It does the same for `order-core.ts`
  in every folder that has one (103, 104, 105, 107 and 108; 106 has none), and it checks that the 18 files
  chapter 108 copies from 103 to 107 are unchanged, so `npm test` catches drift on every run.
- **`node:sqlite`.** Folders 103, 105, 107 and 108 use Node's built-in SQLite, always in memory
  (`new DatabaseSync(":memory:")`), so no test writes a file. Older Node versions may print an
  "experimental" warning for it.
- **Run them** with `sh check.sh 103` and so on for one chapter, or `npm test` for everything. Chapter
  108's `figures.ts` prints the steps its two figures are drawn from: `node 108-course-one-order/figures.ts`.
