# Course track: the video's 28 steps on one shop — design

- Date: 2026-12-04
- Status: draft, waiting for approval
- Source brief: [`VIDEO_STUDY_BRIEF.md`](../../../VIDEO_STUDY_BRIEF.md) (same project folder)
- Video: "System Design Architecture Patterns Full Course in 2 Hours", Cloud X Berry,
  <https://www.youtube.com/watch?v=TnoW2ZrzUWI> (2:05:39)

## 1. Intent

The owner wants to understand completely what this video teaches, by working through it
hands-on, in the video's own order. The video follows one shop as it grows from a single
application into a set of services. Every pattern arrives the same way: the problem, the simple
fix, how the simple fix breaks, the pattern, and what the pattern costs.

The System Design Fieldbook already explains all of these patterns, but by topic and not as one
story. The new track adds the story: a problem-first, runnable walk through the 28 steps on one
shop. It links to the existing chapters instead of repeating them.

**Done means:** the owner can read the track in order and run each step's code. For each of the
28 steps they can then point to the file and test where it happens in the shop, say why it was
needed, and say what it costs.

## 2. Goals, non-goals, anti-goals

Goals
- All 28 steps, in the video's order, each in this order: **situation → simple version → how and
  when it breaks → the pattern → what it costs → when not to use it → where it is in our shop →
  video timestamp → fieldbook chapter link**.
- Each step's "break" and "fix" can be run: a test shows the simple version failing in the way
  the video describes, then shows the pattern fixing it.
- A final walkthrough sends one order through every pattern, using the shop's own data.
- It fits the fieldbook's existing build, conventions, style and checks.

Non-goals
- Rewriting the topic chapters. When a step needs depth, it links to them.
- Real infrastructure (Postgres, Kafka, Redis, Docker). Everything runs inside one Node process.
- An outside "real app". There is none (owner's answer). The shop we build is the project.

Anti-goals: things that make this a failure even if it builds
- A list of pattern names and definitions. That is the exact style the video argues against.
- A pattern with no stated cost, or no "when not to use it".
- Steps that cannot be traced to the video moment they come from.
- Copying the video's transcript or wording into the repo (see §5.7).
- Using the name "CXB Shop" or Cloud X Berry's branding in our shop.

## 3. Decisions already made by the owner

| Question | Answer |
|---|---|
| Where the track lives | A **new last part of the fieldbook** (Part XIII), after "Systems for AI applications", so no existing chapter is renumbered |
| How runnable | **TypeScript with tests**, the same as the existing `code/` |
| Real data | **No outside app.** The shop will be renamed, and we plan everything ourselves |
| Model for parallel drafting | **OpenCode HY4 Flash**, `opencode/hy4-flash-free#high` |
| Code layout | **Approach A** (below) |
| Deleting folders | Not now. An itemized proposal comes at the end and is not carried out |
| Review before drafting | **The owner reviews chapter 103** before HY4 Flash drafts 104–107 (§5.9) |

## 4. Approaches considered

**A. One self-contained folder per chapter (chosen).** Folders `code/103-…` to `code/108-…` each
run on their own. A small shared kernel is copied into each folder. Each folder picks up the shop
where the previous one stopped, and `108` is the complete shop.
- Cost: the kernel exists six times, so a fix to it touches six folders. A drift check limits
  this (§5.3).
- Why it was chosen: it keeps the rule that no `code/` folder imports another (true today).
  Parallel drafting runs also never touch the same files.

**B. One shared shop folder that the chapters quote from.**
- Gain: no duplication, and the whole shop is in one place.
- Cost: it breaks the one-folder-per-chapter convention, and parallel runs would edit the same
  files and conflict. Not chosen.

**C. Each folder imports the previous one.**
- Gain: no duplication.
- Cost: it would be the first import between chapter folders, and a change in 103 would silently
  change what 104–108 test. Dropped.

## 5. Design

### 5.1 Book structure

Add a new part at the end of `src/outline.json`'s `parts` array (Part XIII; `ROMAN` in the kit goes
up to XV):

```
id:    "course"
title: "One shop, step by step"            (working title)
blurb: "The patterns of the earlier parts, met in the order a growing shop needs them: problem first, then the pattern, then its cost."
```

| No. | Slug | Title (working) | Video steps | Video range |
|---|---|---|---|---|
| 103 | `course-one-application` | Inside one application | intro + 1–4 | 0:00–21:26 |
| 104 | `course-reaching-services` | How services are reached and how they talk | 5–10 | 21:26–47:34 |
| 105 | `course-messages-arrive` | Making messages arrive safely | 11–16 | 47:34–1:13:14 |
| 106 | `course-when-services-fail` | When a service stops answering | 17–22 | 1:13:14–1:38:07 |
| 107 | `course-data-across-services` | Data across many services | 23–27 | 1:38:07–1:58:20 |
| 108 | `course-one-order` | One order through every pattern | 28 + recap | 1:58:20–2:05:39 |

Two changes from the video, both intentional:
1. The four-minute intro becomes the opening of chapter 103 instead of a chapter of its own.
2. Step 28 and the recap are part of the video's Module 5, but here they get their own chapter.
   The walkthrough ties the whole track together and needs its own code folder.

Every chapter is a normal fragment in `src/chapters/<slug>.html` with a `<!--meta {...}-->` header
(`description`, `lede`, `updated`), the same as the existing chapters.

### 5.2 The shape of one step (the template every step follows)

Each step is an `<h2 id="step-NN-short-name">` section, with these parts in this order. Use short
labeled paragraphs or `<h3>`s, whichever reads better; the order is the rule.

1. **The situation.** What is happening in the shop now, in its own data: names, numbers, tables.
2. **The simple version.** The obvious fix, with a short code excerpt.
3. **How it breaks.** The concrete failure, quoted from the test output ("In the test, …").
4. **The pattern.** What it is and how it works here, with a code excerpt and a figure when a
   picture helps.
5. **What it costs.** Every cost the video names, plus any the code shows.
6. **When not to use it.**
7. **Where it lives in the shop.** File, function and test name, for example
   `code/105-…/s12-outbox.ts`, `relay()`, test "order commits → event eventually published".
8. **Video and further reading.** The timestamp as a link
   (`https://www.youtube.com/watch?v=TnoW2ZrzUWI&t=<seconds>s`) and `<x-ref>` links to the
   fieldbook chapters that cover it in depth (§6).

Each chapter ends with a short "what this module cost us" summary. It also ends with the run command
for its folder (`sh code/check.sh 105`).

### 5.3 Code layout (approach A)

```
code/
  103-course-one-application/
  104-course-reaching-services/
  105-course-messages-arrive/
  106-course-when-services-fail/
  107-course-data-across-services/
  108-course-one-order/
```

Inside each folder:
- **Kernel files**, copied byte for byte into every course folder:
  - `shop.ts`: the shop name constant and the seed data (§5.5)
  - `random.ts`: the seeded generator the book already uses
  - `sim.ts`: virtual time and a simulated network call that can add latency, drop requests,
    lose replies, fail or be slow, all seeded
  - `contract.ts`: the shop's shared vocabulary, fixed before any drafting starts. It holds:
    - the id types
    - every event type, with its exact name and fields (§5.5)
    - the row types of each service's tables
    - the port interfaces of each service: catalog, inventory, orders, payment, shipping,
      notifications, recommendations, loyalty
    - the payment company's request shape, including its idempotency key
  - `world.ts`: the simulated outside world the shop runs on, with seeded fault controls:
    - the payment company stub, which honors idempotency keys
    - the warehouse
    - the email sender
    - the recommendations service
    - a minimal in-memory broker (topics, subscribe, deliver)
  - each kernel file's first line says it is a course kernel file and must stay identical
- **Where the line between kernel and step files falls.** The kernel is the ground the shop
  stands on. It never contains a pattern being taught. Each pattern's code lives in its step file.
  For example, the broker in `world.ts` only delivers messages. Acknowledgements, visibility
  timeouts and redelivery belong to `s14`, and the dead-letter queue to `s16`. The payment
  company stub accepts idempotency keys, but the client-side key handling is in `s15` and `s18`.
- **One file per step**: `sNN-<short-name>.ts`, for example `s12-outbox.ts`. Each step file exports
  the simple version and the pattern version side by side, so the chapter can show both.
- **`test10N.ts`**: for each step, one assertion that the simple version fails in the way the
  video says, and one that the pattern fixes it. The numbers quoted in the chapter are what this
  prints.
- **`figures.ts`**: only when the chapter has charts. It prints the JSON the chart is drawn from,
  the convention for every folder from chapter 71 on.
- **Continuity between folders.** Chapters 104–107 are drafted in parallel (§5.9), so none of them
  can copy from another. The story stays continuous in two ways:
  - **Through the kernel.** Every folder uses the same events, tables, ports and outside world from
    `contract.ts` and `world.ts`.
  - **Through chapter 103's order core.** Each of 104–107 may copy that hexagonal core.

  The prose tells one story: "the order service from chapter 103 now…". When a step depends on an
  earlier module's pattern, its folder holds a minimal, clearly labeled version of that pattern and
  points to the chapter that teaches it. For example, 106's retry in step 18 sends the same
  idempotency key, and the chapter refers back to step 15. Only `108` copies step files from every
  folder, wired into one complete shop.
- **Drift check:** `test108.ts` compares the kernel files across 103–108 and fails if any copy
  differs. That keeps the cost of approach A visible and cheap to fix.

Rules the existing `code/` already enforces, and the new code follows:
- Node 24, run with `node file.ts`.
- "Erasable" TypeScript only: no `enum`, no parameter properties, `import type`, and `.ts`
  extensions in imports.
- `strict` type-check through `npx tsc -p .`.
- No new dependencies.

**Fix that comes with this work:** `code/check.sh` uses the glob `[0-9][0-9]-*/test*.ts`, which
silently skips every folder with a three-digit number. Today the tests for chapters 100–102 never
run, and 103–108 would not run either. Change it to match two- and three-digit folders, and
confirm 100–102 still pass once they run.

### 5.4 Simulation rules

- **Repeatable.** Every run gives the same output, from a fixed seed and virtual time. Nothing
  sleeps in real time, so the full course suite runs in seconds.
- **Real transactions where they matter.** Use Node's built-in `node:sqlite` for the steps whose
  point is a transaction:
  - dual write and outbox, saving the order and the event row in one transaction (steps 11–12)
  - the processed-event-ID unique constraint (step 15)
  - the order's own database in the saga (step 25)
  - the read-model table (step 27)

  `node:sqlite` prints an "experimental" warning on Node 24; the existing chapters 64 and 67
  already accept that.
- **Crashes are injected deliberately.** The dual-write test kills the process "between" the two
  writes by throwing at a named point, so the failure is the same every run.
- **Concurrency is simulated on a virtual-time scheduler.** That covers the 200-thread pool, the
  bulkheads and the competing consumers. No real threads.

### 5.5 The shop and its data

- **Name:** a working placeholder, kept in one constant in `shop.ts`. The prose mostly says "the
  shop", so renaming means changing the constant and a few lines of introduction. **The owner
  will pick the final name**, and the track must not be published until they do.
- **What it sells:** shoes, the same as the video, so the video's numbers carry over unchanged.
- **Seed data** in `shop.ts`, small enough to read in one screen:
  - about 12 products, with id, name, sizes, price in cents and stock per size
  - a few customers, with one card each for the payment stub
  - a warehouse
  - loyalty points
- **Services, as modules in 103 and as separately simulated services from 104 on:**
  catalog (products, price), inventory (stock, reservation), orders, payment (a client for the
  outside "payment company" stub), shipping/warehouse, notifications (email), recommendations,
  loyalty.
- **Events:** `OrderPlaced`, `StockReserved`, `PaymentAuthorized`, `PaymentCaptured`,
  `OrderShipped`, `OrderCanceled`, `RefundIssued`, plus the saga's failure events. Claude fixes the
  final list in `contract.ts` before drafting starts. After that, changing a name means changing
  the kernel in every folder, and the drift check enforces that.
- **The video's numbers to reproduce:**

| Number | Steps |
|---|---|
| 3,000 requests a minute from one client | 7 |
| 10,000 orders in 5 minutes against 1,000 reservations a minute | 13 |
| A 30-second payment call against 200 threads | 17 |
| 1.8-second recommendation calls under a 2-second timeout | 20 |
| A price changed from 90 to 70 | 24 |
| One click turning into 27 calls when every layer retries | 18 |

  Where a test cannot hit a number exactly (for example a percentage), the chapter quotes what the
  test printed. It never quotes the video's number as if we had measured it.

### 5.6 Reference documents (not published)

All in `projects/system-design/docs/course/`. The site build only copies an explicit allow-list
and never copies `docs/`.

- **`video-map.md`, the timestamp map.** One row per step and sub-point: start and end time, a
  one-line summary in our own words, and the matching section id in our chapters. Also the
  chapter list from the video description. It is extracted from the video in the first build step
  (§5.9).
- **`mapping.md`, video to our shop.** It contains:
  - the video's terms for the shop (shoes, CXB Shop's services, its events, its screens) next to
    our names, with our file paths
  - the 28-step index: step, timestamp, our chapter section, our step file and test, the run
    command, and the existing fieldbook chapters
  - the seed-data summary

### 5.7 The transcript

The transcript is the video creator's copyrighted text, and this repo is published. So:
- No verbatim transcript is saved in the repo.
- The timestamp map uses our own one-line summaries.
- Working notes from the transcript stay outside the repo, in the session scratchpad.
- The chapters quote the video rarely, and only short phrases (under 15 words) in quotation marks
  with attribution.
- Each chapter credits the video in its opening paragraph, with a link to it.

### 5.8 Book integration details

- **`src/outline.json`:** add the new part (§5.1).
- **`figures.plan.json`:** add an entry for every new figure id (`play`, `values` or `still`).
  The project's own test, `node build.mjs --strict`, fails otherwise.
- **Glossary:** the build fails if a term is defined twice with `<dfn>`. Terms already defined
  elsewhere must link to their definition with `<x-ref to="slug#id">` instead. Examples: timeout,
  circuit breaker, outbox, idempotency key, saga, CQRS. Use a new `<dfn>` only for terms no
  chapter defines yet. The builder checks this with a grep.
- **Figures:** hand-drawn inline SVG, like the existing chapters, with `<title>` and `<desc>`.
  Playable step figures use the `<ol class="steps">` markup. `tools/fg.py`, `svg.py`, `steps.py`
  and `tips.py` help. (They refer to a `DESIGN.md` that is no longer in the repo; follow the
  existing chapters instead.)
- **Prose:** `python3 tools/prose.py <slug>` must pass for each new chapter. It checks dashes,
  quotes, banned words and caption length.
- **System map** (`src/pages/system-map.svg`): no new region. The track is a route through the
  existing parts, not a new area of the map.
- **Optional:** add one line about Part XIII to the about page.

### 5.9 How the work is split, and the tools

- **Branch:** all work happens on a feature branch, `course-track`, never on `main`. Nothing is
  pushed or merged into `main` without the owner saying so.
- **Claude (this session) does, in order:**
  1. extracts the timestamp map from the video, using the built-in browser's transcript panel,
     and **checks the brief's step list and times against the video**.
     - **Small differences:** the video wins, the map uses its times, the change is listed in the
       next report, and work goes on. This covers times off by seconds and the same steps under
       slightly different names.
     - **Structural differences:** work **stops and the owner is asked** before anything else is
       built. This covers a different number of steps, a different order or module boundaries,
       or different headline numbers in §5.5.
  2. writes `mapping.md` and every kernel file, including the full `contract.ts` and `world.ts`.
     The kernel is complete before any drafting starts.
  3. builds chapter 103 and its code completely. It is the reference that every later chapter
     copies in shape.
  4. fixes the `check.sh` glob.
  5. owns the shared files: `outline.json`, `figures.plan.json`, `code/README.md`.
- **Owner checkpoint (owner's decision): the owner reviews chapter 103 before any drafting is
  sent out.**
  - Claude hands over the built chapter (`dist/course-one-application.html`), its code folder and
    the kernel, with the passing test and build output.
  - Nothing goes to HY4 Flash until the owner approves 103's shape or asks for changes.
  - Changes the owner asks for are made in 103, and the kernel if needed, before dispatch, so they
    reach all four drafts.
- **HY4 Flash drafts chapters 104–107 and their code folders in parallel.**
  - Each runs as `opencode run -m opencode/hy4-flash-free#high --auto` in its own git worktree,
    branched from `course-track`, with a written brief. The brief contains:
    - this design
    - the step rows from `video-map.md`
    - chapter 103 as the example
    - the file list it may touch: its chapter file and its code folder only
  - The brief also contains the kernel files and states that they are read-only for the drafter.
  - Smoke test first: before any dispatch, check that the model and the `#high` variant work.
    **If the smoke test fails, or the free tier cuts runs off, Claude stops and asks the owner**
    before using any other model or writing 104–107 itself. HY4 Flash was the owner's choice.
  - `--auto` lets it run its own commands without asking. That is why each run gets its own
    worktree.
  - The model is hosted on a free tier and receives the files in its brief. All of them are
    meant to be published anyway.
- **Review gate for every draft, before it is merged into `course-track`.** Claude reviews it
  against the step template (§5.2) and the anti-goals, and the draft must pass:
  - its own `test10N.ts`
  - the type-check
  - `prose.py`
  - `node build.mjs --strict`

  Claude subagents can do parts of this review in parallel.
- **Claude writes chapter 108 and `code/108-…` last,** because the walkthrough integrates
  everything.
- **Commits** happen on `course-track` and the worktree branches only. The owner approving this
  design approves committing on those branches.

### 5.10 Verification

Run before reporting anything done:
- `sh code/check.sh`: type-check, plus every test, including 100–102 once the glob is fixed.
- `node build.mjs --strict` in `projects/system-design`.
- `python3 tools/prose.py course-one-application course-reaching-services course-messages-arrive course-when-services-fail course-data-across-services course-one-order`
- `make test` at the repo root, which builds every book.
- Optional: `python3 tools/check.py <slugs>` for browser checks, if Playwright is installed.

### 5.11 Cleanup

At the end, an itemized list of folders and files that look unneeded, each with a reason, for
example the brief itself and stale tool references. **Nothing is deleted, moved or renamed
without the owner approving that specific list.**

## 6. The 28 steps

Times are from the brief. Step 1 of §5.9 checks them against the video.

| # | Step | Video | Ch. | Step file | Existing fieldbook chapters |
|---|---|---|---|---|---|
| — | What happens after "Place Order" | 0:00 | 103 | (intro) | `journey-of-a-request`, `what-is-system-design` |
| 1 | Hexagonal architecture | 5:22 | 103 | `s01-hexagonal.ts` | `application-architecture`, `domain-modeling` |
| 2 | Ports and adapters | 9:01 | 103 | `s02-ports-adapters.ts` | `application-architecture`, `oop-in-typescript` |
| 3 | Modular monolith | 13:04 | 103 | `s03-modular-monolith.ts` | `monoliths-and-microservices` |
| 4 | Modular monolith vs microservices | 16:34 | 103 | `s04-split-a-module.ts` | `monoliths-and-microservices` |
| 5 | API gateway | 22:33 | 104 | `s05-gateway.ts` | `proxies-and-load-balancers`, `authentication`, `authorization` |
| 6 | Aggregation and BFF | 26:32 | 104 | `s06-aggregation-bff.ts` | `proxies-and-load-balancers`, `api-styles` |
| 7 | Rate limiting, token bucket | 30:18 | 104 | `s07-token-bucket.ts` | `lld-rate-limiter`, `hld-rate-limiter` |
| 8 | Synchronous calls vs events | 34:06 | 104 | `s08-sync-chain.ts` | `event-driven-architecture` |
| 9 | Publish/subscribe | 37:53 | 104 | `s09-pubsub.ts` | `message-queues`, `event-driven-architecture` |
| 10 | Choosing a call or an event | 41:38 | 104 | `s10-call-or-event.ts` | `event-driven-architecture` |
| 11 | Dual-write problem | 48:31 | 105 | `s11-dual-write.ts` | `distributed-transactions`, `change-data-capture` |
| 12 | Transactional outbox | 52:03 | 105 | `s12-outbox.ts` | `distributed-transactions`, `change-data-capture` |
| 13 | Queue-based load leveling | 55:47 | 105 | `s13-load-leveling.ts` | `message-queues` |
| 14 | Competing consumers | 59:12 | 105 | `s14-competing-consumers.ts` | `message-queues`, `event-streaming` |
| 15 | Idempotency and keys | 1:03:09 | 105 | `s15-idempotency.ts` | `idempotency-and-delivery`, `hld-payments` |
| 16 | Poison messages and DLQ | 1:07:15 | 105 | `s16-dlq.ts` | `message-queues`, `scheduling-and-workflows` |
| 17 | Timeouts | 1:14:10 | 106 | `s17-timeouts.ts` | `resilience-patterns`, `distributed-fundamentals` |
| 18 | Retries, backoff, jitter | 1:17:44 | 106 | `s18-retries.ts` | `resilience-patterns`, `idempotency-and-delivery` |
| 19 | Circuit breaker | 1:21:45 | 106 | `s19-breaker.ts` | `resilience-patterns` |
| 20 | Bulkheads | 1:25:13 | 106 | `s20-bulkheads.ts` | `resilience-patterns` |
| 21 | Graceful degradation, fallbacks | 1:28:38 | 106 | `s21-fallbacks.ts` | `resilience-patterns` |
| 22 | Observability, correlation IDs | 1:32:06 | 106 | `s22-observability.ts` | `observability` |
| 23 | Cache-aside | 1:39:10 | 107 | `s23-cache-aside.ts` | `caching` |
| 24 | Invalidation, TTL, stampedes | 1:42:39 | 107 | `s24-invalidation.ts` | `caching` |
| 25 | Saga | 1:46:42 | 107 | `s25-saga.ts` | `distributed-transactions` |
| 26 | Choreography vs orchestration | 1:50:39 | 107 | `s26-choreo-orch.ts` | `distributed-transactions`, `scheduling-and-workflows` |
| 27 | CQRS and event sourcing | 1:54:25 | 107 | `s27-cqrs.ts` | `event-driven-architecture` |
| 28 | One order through every pattern + recap | 1:58:20 / 2:02:20 | 108 | `s28-one-order.ts` | all of the above |

## 7. Left to the builder

- Exact chapter and step titles, and the wording of the part blurb.
- The internal API of `sim.ts`, as long as it is repeatable and uses virtual time.
- Which steps get a figure, and of which kind. At least one figure per chapter; the walkthrough
  gets a playable figure of the order's path.
- Exact event names and table columns.
- How long each step's prose runs. Existing chapters are 35–90 KB of source; one step is a few
  screens, not a full chapter.
- Whether step 22's observability uses a tiny in-process tracer or plain structured logs. Either
  works, as long as the correlation ID can be followed through every call, event and message.

## 8. Risks

- **The brief's timestamps or step list may not match the video.** It was written before anyone
  checked against the video. Step 1 of §5.9 checks this: small differences are fixed and
  reported, and structural ones stop the work until the owner answers.
- **The parallel drafts may tell four slightly different stories.** The complete, read-only kernel
  (§5.3) prevents most of this. The review gate checks the rest against `contract.ts`.
- **The transcript panel may be unavailable in the built-in browser.** Fallback: ask the owner
  before installing `yt-dlp`.
- **HY4 Flash drafts may not follow the template or the style rules.** The review gate catches
  this. If a draft needs heavy rework, Claude writes that chapter instead.
- **Enabling the 100–102 tests may turn up existing failures.** If so, report them and fix them
  as part of the `check.sh` change. They are pre-existing, so call them out separately.
- **Publishing:** the fieldbook deploys from `main`. The track stays on `course-track` until the
  owner picks the shop's name and approves the merge.
