# Drafting brief: chapter 107, `course-data-across-services` (Data across many services), steps 23–27

## 1. Role

You are drafting one chapter and its code for the System Design Fieldbook. Read these files first.

Your working directory is `projects/system-design/` inside a git worktree made for you. Every path
below is relative to it. You work alone and nobody answers questions while you work: where this
brief leaves a choice open, make the choice that fits the model chapter, and list it in your
final report as a deviation with its reason.

## 2. Files to read first

1. `docs/superpowers/specs/2026-12-04-course-track-design.md`: the spec. Read §2 (goals and
   anti-goals), §5.2 (the shape of one step), §5.3 (code layout), §5.4 (simulation rules), §5.5
   (the shop and its data) and the rows of §6 for steps 23–27.
2. This brief's §3 (your task from the plan, in full) and §4 (your rows of the video map).
3. `docs/course/video-map.md`: the whole of §3 "Module 5" is copied below; the file has the rest.
4. `docs/course/mapping.md`: how the video's shop maps to ours (products, services, events,
   failure switches).
5. `src/chapters/course-one-application.html`: **the model chapter.** Copy its structure, markup,
   tone and the length of its steps (about 800 words per step). Read all of it.
6. `code/103-course-one-application/`: **the model code.** Read every file: the five kernel files
   (`random.ts`, `sim.ts`, `contract.ts`, `world.ts`, `shop.ts`), the step files `s01`–`s04`,
   `order-core.ts` and `test103.ts`. Your folder follows the same layout.
7. `code/check.sh` and `code/tsconfig.json`: how the code is checked.

## 3. Your task (the plan's Task 13, copied in full)

Create `code/107-course-data-across-services/` and `src/chapters/course-data-across-services.html`. The chapter is already listed in
`src/outline.json`; do not edit that file.

**Task 13: 107 `course-data-across-services`, steps 23–27** (uses `node:sqlite`; each service
in the saga has its own `:memory:` database)

| File | Exports | Break | Fix |
|---|---|---|---|
| `s23-cache-aside.ts` | `class CacheAside(db, ttlMs) { getProduct(id) }`, key `product:<id>`; `hitRate()` | no cache: 10,000 page views → 10,000 database reads; caching a per-customer response under a shared key → c02 sees c01's data; cached stock says 3 while the database says 0 | cache-aside → database reads ≤ 12, hit rate printed; the key includes the customer (or the response is not cached) → no leak; checkout reads stock from the database |
| `s24-invalidation.ts` | `updatePrice(db, cache, id, cents, mode: "update-cache" \| "delete-key")`; `stampede(mode: "none" \| "coalesce", readers: 500)`; `expiryHistogram(ttlMs, jitter: boolean)` | p07 goes 9000 → 7000 and the cache serves 9000 until the TTL; two admins setting 7000 then 6500 with "update-cache", cache writes landing in the wrong order → cache 7000 with the database at 6500; a nightly import bypassing invalidation → stale for the full TTL; stampede without coalescing → 500 database reads | "delete-key" → the next read is 7000, and the two admins end with the cache refilled at 6500; coalescing → 1 database read; jitter → maximum expiries in one second lower than without; the checkout price reads 7000 from the database |
| `s25-saga.ts` | `runSaga(scenario: "ok" \| "capture-fails" \| "booking-fails", opts: { captureEarly?: boolean })` → `{ history: string[]; finalStatus; stockDelta; captures; refunds }`; `stuckSagas(nowMs, olderThanMs)`. The card hold happened at checkout (step 10). The saga in the video's order is pending → reserve → book delivery → capture → confirmed. | with `captureEarly` (capture before booking) and the booking fails → `captures 1, refunds 1`, both in the history | capture last, the capture fails → history `[pending, reserve, book-delivery, capture-failed, cancel-delivery, release, cancel]`, `stockDelta 0`, `captures 0`; capture last, the booking fails → `captures 0, refunds 0`; "ok" → status `"confirmed"`; a compensation run twice → stock released once; a saga with no progress for 30 min is listed by `stuckSagas`; the order status names the current step |
| `s26-choreo-orch.ts` | `runChoreography(scenario)`; `runOrchestration(scenario)`; `flowLocations(): { choreography: number; orchestration: number }`; `findCycles(subscriptions): string[][]` | choreography uses the video's events (`OrderPlaced` → `StockReserved` → `ShipmentBooked` → `PaymentCaptured`, and `PaymentFailed` on failure); `flowLocations().choreography === 4`; a miswired subscription graph → `findCycles` not empty | both styles reach the same final state for "ok" and "capture-fails"; `flowLocations().orchestration === 1` |
| `s27-cqrs.ts` | `myOrdersFanOut(services, customer)` → `{ rows, calls }`; `project(db, e: ShopEvent)` keeping `order_summary`; `myOrdersReadModel(db, customer)`; `rebuild(db, events)`; `foldOrder(events): OrderStatus` | fan-out for 5 orders → `calls === 15`; right after placing, the read model lacks the new order | read model → 1 query; merging the app's own response shows it (read your own writes); `rebuild` gives rows equal to before; the read model lives in the same database as the write tables (CQRS without a second database); `foldOrder` equals the stored status |

Your code folder holds:
- the five kernel files, copied unchanged from `code/103-course-one-application/`
- `order-core.ts` if you need it, copied unchanged
- one `sNN-*.ts` file per step, named as in the table, exporting what the table lists
- `test107.ts`: runs every step, asserts each "Break" and each "Fix" in the table, and prints the
  numbers the chapter quotes, one per line, each line starting with the step id (`s23 `, `s24 `, …).
  It ends by printing `ok`, like `test103.ts`.

The plan's shared procedure for Tasks 10–13 follows. Steps 1, 2 and 5 are done by the reviewer, not
by you; step 3 is the review your work must pass.

### Tasks 10–13: Chapters 104–107, drafted by HY4 Flash then reviewed by Claude

These four tasks run in parallel. Each follows the same procedure; only the step list differs.

**Procedure (run for N = 104, 105, 106, 107):**

- [ ] **Step 1: Create the worktree**

```bash
cd /Users/kayumuzzaman/Projects/0i && git worktree add _worktrees/course-N -b course-N course-track
```

- [ ] **Step 2: Dispatch the drafter** in the background, with its log in the scratchpad:

```bash
cd _worktrees/course-N/projects/system-design && opencode run -m 'opencode/hy4-flash-free#high' --auto --title course-N -f docs/course/briefs/brief-N.md "Follow the attached brief exactly." > "$SCRATCH/course-N.log" 2>&1
```

  If the run stops early because of a rate limit or a cut-off, **stop and ask the owner.**

- [ ] **Step 3: Review gate, in the worktree.** Claude subagents may run these checks in parallel.
  1. `cd code && npm ci && sh check.sh N`: PASS.
  2. Two runs of `test N` give the same stdout (`diff`), and the stray-file check prints nothing.
  3. **Kernel drift (Review Focus 4):**
     `shasum code/103-course-one-application/{random,sim,contract,world,shop}.ts code/N-*/{random,sim,contract,world,shop}.ts`.
     Each pair of hashes is equal.
  4. Every step section is in the eight-part order, links to its video time and its fieldbook
     chapters, and states its costs and when not to use it (spec §2 anti-goals).
  5. Every quoted number is in the test output.
  6. `python3 tools/prose.py <slug>` is clean, and there is no duplicate `<dfn>`.
  7. Add the figure ids to `figures.plan.json` **on `course-track`** (the drafter must not touch
     it), then `node build.mjs --strict`.
- [ ] **Step 4: Fix or redo.** Fix what the gate found. If more than half of a chapter's steps
  fail item 4, tell the owner and write that chapter in this session instead.
- [ ] **Step 5: Commit and merge**

```bash
cd _worktrees/course-N && git add -A projects/system-design/src/chapters projects/system-design/code && git commit -m "Course N: <title>"
cd /Users/kayumuzzaman/Projects/0i && git merge --no-ff course-N && git worktree remove _worktrees/course-N
```

**Task 10: 104 `course-reaching-services`, steps 5–10**

| File | Exports | Break (simple version) | Fix (pattern) |
|---|---|---|---|
| `s05-gateway.ts` | `GatewayRequest { path: string; headers: Record<string,string> }`, `GatewayResponse { status: number; headers: Record<string,string>; body: string }`; `createGateway(routes: { prefix: string; service: (req: GatewayRequest) => Promise<GatewayResponse> }[], auth: { authenticate(token?: string): CustomerId \| null; authorize(c: CustomerId, req): boolean })`; `servicesCheckingAuthThemselves()` | recommendations forgot its own check, so a request with no token gets 200 | through the gateway: no token → 401; c01 reading c02's order → 403; c01 reading its own → 200; with 2 gateway copies and one stopped, 100% of requests are still served |
| `s06-aggregation-bff.ts` | `accountPageFromApp(sim, svcs)` (three calls from the phone over a slow link); `accountPageAggregated(sim, svcs, limitMs)`; `webBff`, `mobileBff` | the account page (recent orders, saved card, "customers also bought"); latencies orders 120, card 80, recommendations 1800, plus a 300 ms phone round trip per call → the app's page takes 2900 ms in sequence | aggregated with a 300 ms limit → returns at 300 ms with `recommendations: []`; `mobileBff` body bytes < `webBff` body bytes |
| `s07-token-bucket.ts` | `class FixedWindow(limit, windowMs) { allow(nowMs): boolean }`; `class TokenBucket(capacity, refillPerSec) { take(nowMs): { ok: true } \| { ok: false; retryAfterMs: number } }`; `hotClient(limiter: "none" \| "fixed" \| "bucket" \| "bucket-per-copy" \| "bucket-shared", seed)` | the limit is 100/min per user; none: the hot client at 3,000/min with 10 normal clients at 60/min against a 1,200/min product service → normal clients' success < 60%; fixed window: 200 admitted in about 2 s across one boundary | bucket of 20 refilling 100/min: normal clients 100%; burst ≤ 20; long-run rate ≈ 100/min (±2%); the 101st request in a minute gets a rejection with `retryAfterMs > 0` (429 + `Retry-After`); 5 gateway copies with their own buckets admit ≈ 5× the limit, a shared bucket admits ≈ 1× |

## 4. Your rows of the video map

| Step | Start | End | In one line (our words) | Our section |
|---|---|---|---|---|
| Module 5 opening | 1:38:07 | 1:39:10 | Data now lives in many services | `course-data-across-services` (opening) |
| 23 Cache-aside | 1:39:10 | 1:42:39 | The product page repeats the same query; check the cache first, fill it on a miss, watch the hit rate, and never cache what must be exact | `course-data-across-services#step-23-cache-aside` |
| 24 Invalidation, TTL, stampedes | 1:42:39 | 1:46:42 | The price drops 90 → 70 but the copy stays; update then delete, a TTL as the backstop, and protection against stampedes | `course-data-across-services#step-24-invalidation` |
| 25 Saga | 1:46:42 | 1:50:39 | One order spans four databases; a saga of local transactions with compensations recorded as new steps, the hardest step last | `course-data-across-services#step-25-saga` |
| 26 Choreography vs orchestration | 1:50:39 | 1:54:25 | Services react to events, or one orchestrator sends commands; start with events and add an orchestrator when the flow gets hard to follow | `course-data-across-services#step-26-choreography-orchestration` |
| 27 CQRS and event sourcing | 1:54:25 | 1:58:20 | "My orders" needs three services in another shape; a read model kept by a projection; neither a second database nor event sourcing is required | `course-data-across-services#step-27-cqrs` |
| Module 5 recap | 2:02:20 | 2:04:35 | Summary of steps 23–27 | `course-data-across-services#costs` |

Video map §3, "Module 5" (facts and numbers from the video, in our words; use them):

**Module 5**
- **Step 23:**
  - Running shoes on sale, with thousands of identical product-page queries.
  - A bigger database is the costly fix.
  - Redis is the common cache.
  - The key is "product" plus the shoe's ID.
  - Miss, read, store; hit, return. Watch the hit rate.
  - Good for names, photos and descriptions. Not for stock or the checkout price.
  - The cache is one more system, and the database must survive it going down.
  - Never store one user's private data under a key others can read.
- **Step 24:**
  - The price is **$90**, and the sale price is **$70**.
  - Update the database, then delete the key.
  - Do not write the new value into the cache. **Two admins set 70 and then 65**, and the cache
    writes can land in the wrong order (cache 70, database 65).
  - Deleting first lets a reader put 90 back.
  - Even the safe order leaves a rare slow-reader race, and the delete itself can fail, so a
    TTL is the backstop.
  - Descriptions keep a TTL of hours; fast-changing data gets a short TTL or no cache.
  - Missed invalidation paths: the main app, an admin tool, a nightly import.
  - Stampede (thundering herd) defenses:
    - request coalescing with a short self-expiring lock, optionally serving the old copy
      briefly
    - early refresh of hot keys
    - **TTL jitter:** 10,000 products loaded at once with a 1 h TTL; add a random amount, for
      example 62 or 64 minutes
- **Step 25:**
  - Four services: order, inventory, shipping, payment.
  - Two-phase commit (XA) holds locks, a stuck coordinator blocks the others, and many cloud
    databases and brokers lack it.
  - The saga, in the video's order:
    1. order saved as **pending**
    2. inventory reserves
    3. shipping **books a delivery**
    4. payment **captures** the money that was held at checkout
    5. the order is **confirmed**
  - **The failure example: the capture fails** (the hold expired or the card is declined). The
    compensations: shipping cancels the delivery, inventory releases the pair, and the order is
    marked canceled.
  - A compensation is a new, recorded step. The capture and the refund both stay in the payment
    history.
  - Write each compensation with its step, and test it.
  - Put the hardest step to reverse last: refunds are slow, cost fees and are visible to the
    customer.
  - Compensations must be idempotent and retryable, with a person as the last resort.
  - Half-done work is visible: another customer sees the last pair reserved, then back again.
- **Step 26:**
  - The choreography events: `OrderPlaced` → `StockReserved` → `ShipmentBooked` →
    `PaymentCaptured` → order confirmed.
  - On failure, `PaymentFailed` → shipping cancels → inventory releases → order canceled.
  - Choreography strengths: no extra component, loose coupling.
  - Choreography costs: the flow is spread over four services' subscriptions, a new step changes
    several services, and loops are possible.
  - Orchestration: commands, the state saved at each step so it survives a crash, the flow in
    one place, and one more component to keep up. The rules stay in the services.
  - Short flows suit choreography; long or tricky ones suit orchestration.
  - The status shows the current step. Each step has a timeout, and an alert fires for sagas
    stuck in one state.
  - Events still go through the outbox, and handlers stay idempotent.
- **Step 27:**
  - "My orders" shows product names, payment status and parcel status from the order, product
    and shipping services.
  - The gateway's aggregation works while traffic is light.
  - The write model's shape is wrong for this screen.
  - The projection listens to `OrderPlaced` (which already carries product names),
    `PaymentCaptured` and "parcel shipped", and keeps one record per order.
  - CQRS does not need two databases: a table or a view in the same database works.
  - Event sourcing (storing changes as events and replaying them) is optional.
  - Read your own writes: show the new order from the app's own response.
  - Rebuild the read model by replaying events, or from the write side.
  - Use CQRS only for the one expensive screen.
- **Step 28 order:**
  - Before the tap: a modular monolith, with orders later split out, and a hexagonal core.
  - The tap reaches the gateway: token, rate limit, route, correlation ID.
  - Synchronous calls: the card hold, the price, the stock.
  - The order is saved as pending, with the outbox row in the same transaction, and a relay
    publishes it.
  - Lost signal: the retry carries the same idempotency key.
  - On a sale day: queues, competing inventory workers, idempotent handlers, and a DLQ for a
    broken message.
  - The payment call: 2 s timeout, backoff with jitter, idempotency key, breaker, its own
    bulkhead, and recommendations dropped from the confirmation page when down.
  - The saga by choreography: reserve, book delivery, capture, with compensations had the
    capture failed.
  - The product page used cache-aside with a jittered TTL and coalescing. The checkout price was
    read fresh.
  - "My orders" reads a projection.
  - The correlation ID ties every log line together.
  - The close: a small shop with one team needs few of these; each arrived because of a real
    problem.
- **Course recap:** look at a design and ask what happens when a call is slow or a message
  arrives twice. Find one call without a timeout or one handler without an idempotency check,
  and fix that first. Ask what problem a new pattern solves before asking how it works.


Video map §4, the differences from the original brief that touch your chapter:

| # | Brief said | Video says | What we did |
|---|---|---|---|
| 11 | Step 24 "price changes 90→70" | Dollars; the race example is two admins setting 70 and then 65 | Our currency is USD; 107 uses 7000 then 6500 for the race |
| 12 | Step 25 "capture money last" | The hold happens at checkout; the saga is reserve → **book delivery** → **capture**; the failure example is **the capture fails** | 107 and 108 use the "capture-fails" scenario; events include `ShipmentBooked` |

## 5. Rules

### 5.1 The plan's Global Constraints, copied in full

## Global Constraints

**TypeScript and tests**
- Node 24; run files with `node file.ts`; erasable TypeScript only:
  - no `enum`
  - no constructor parameter properties
  - `import type` for types
  - `.ts` extensions in imports
- `npx tsc -p .` (strict, from `code/`) must pass. No new dependencies.
- No `code/` folder imports another folder. Course folders copy files instead.
- The kernel files are byte-identical in every course folder: `random.ts`, `sim.ts`,
  `contract.ts`, `world.ts`, `shop.ts`. Line 1 of each:
  `// Course kernel file: keep identical in code/103-… to code/108-… (checked by test108.ts).`
- Repeatable: every random number comes from `Sim.random` or `seeded()`, time is virtual, nothing
  sleeps in real time, and every SQLite database is `new DatabaseSync(":memory:")`.
- Every number a chapter quotes ("In the test, …") is printed by that folder's `test10N.ts` (or
  `figures.ts`), on a line that starts with the step id, for example `s07 `.

**Chapter shape and markup**
- Chapter slugs:
  - `course-one-application`
  - `course-reaching-services`
  - `course-messages-arrive`
  - `course-when-services-fail`
  - `course-data-across-services`
  - `course-one-order`
- Code folders: `code/103-course-one-application/` … `code/108-course-one-order/`.
- Each step is `<h2 id="step-NN-short-name">`, and its parts come in this order:
  1. situation
  2. simple version
  3. how it breaks
  4. the pattern
  5. what it costs
  6. when not to use it
  7. where it lives in the shop
  8. video timestamp and further reading
- Video links: `https://www.youtube.com/watch?v=TnoW2ZrzUWI&t=<seconds>s`. Each chapter's opening
  paragraph credits the video (Cloud X Berry) with a link.
- Links into existing chapters use `<x-ref to="slug#id"></x-ref>` or `<x-ch to="slug"></x-ch>`.
  Never `<dfn>` a term another chapter already defines. Check with
  `grep -o '<dfn>[^<]*</dfn>' src/chapters/*.html`. The build fails on duplicate terms.
- Every new figure id needs an entry in `figures.plan.json` (`"play"`, `"values"` or `"still"`).
- `python3 tools/prose.py <slug>` must print no problems. It flags:
  - dashes (`—`, `–`, ` - `)
  - straight quotes in prose
  - "just", "very", "really", "actually", "crucial", "robust", "in order to"
  - British spellings, including "cancellation" and "catalogue"
  - step captions outside 6–40 words
  - `data-msg` parts over 28 characters

**Content rules**
- No verbatim transcript in the repo. Quotes from the video are under 15 words, in quotation
  marks, with attribution.
- Never use "CXB Shop" or Cloud X Berry branding for our shop. The shop's name exists only as
  `SHOP_NAME = "SHOP_NAME_TBD"` in `shop.ts` and the same token where prose needs the name. The
  prose otherwise says "the shop".

**Branches and files**
- Work on branch `course-track`. Never commit to `main`, never push. Drafting worktrees live in
  `<repo root>/_worktrees/course-10N` (already git-ignored), on branches `course-10N`.
- Drafters (HY4 Flash) may touch only `src/chapters/<their slug>.html` and `code/10N-<slug>/`.
  The kernel copies in their folder are read-only.

### 5.2 Rules for this draft

- You may create or edit only `src/chapters/course-data-across-services.html` and `code/107-course-data-across-services/`.
- Copy the five kernel files from `code/103-course-one-application/` unchanged; never edit them.
  If a kernel file seems to lack something, build it in your own step file instead, and say so in
  your report.
- You may copy `order-core.ts` unchanged.
- Do not edit `figures.plan.json`, `src/outline.json`, `code/check.sh`, `code/package.json`, any
  other chapter, or anything under `docs/`. Do not add dependencies.
- Do not run any git command that changes the repository (no commit, branch, checkout, stash,
  reset or clean). The reviewer commits your work.
- Use the section ids from the "Our section" column in §4 exactly, for example
  `<h2 id="step-23-cache-aside">`. After the steps, add the sections
  `costs` (the module recap, linking to the recap's video time), `check` (five `<details>`
  questions with answers) and `sources` (an `<ol>` of the video and the papers or docs you cite),
  as in the model chapter.
- The chapter opens like the model: the `<!--meta ... -->` header with `description`, `lede` and
  `"updated": "2026-12-04"`; an opening paragraph that credits the video (Cloud X Berry) with a
  link; and the run block:

  ```html
  <pre data-lang="sh" data-title="Run the tests for this chapter">cd projects/system-design/code
  sh check.sh 107</pre>
  ```

- Each step's eight parts are paragraphs with a bold lead-in, as in the model:
  `<p><strong>The situation.</strong> …`, then "The simple version.", "How it breaks.",
  "The pattern.", "What it costs.", "When not to use it.", "Where it lives in the shop." and
  "Video and further reading." The last part links the step's start time
  (`https://www.youtube.com/watch?v=TnoW2ZrzUWI&amp;t=<seconds>s`) and at least one existing
  fieldbook chapter with `<x-ref to="slug#id"></x-ref>` or `<x-ch to="slug"></x-ch>`. Only link
  to slugs and ids that exist: check with `grep -n 'id="<id>"' src/chapters/<slug>.html`.
- Show short code excerpts from your step files in
  `<pre data-lang="ts" data-title="sNN-file.ts: what it shows">`, as the model does. Excerpts must
  match the code.
- "In the test, …" sentences quote only numbers that `test107.ts` prints, word for word.
- Before you write `<dfn>term</dfn>`, check the term is not already defined:
  `grep -o '<dfn>[^<]*</dfn>' src/chapters/*.html`.

### 5.3 Animations (the owner asked for them)

Add **at least two playable figures** to the chapter, on the steps where a sequence is easier to
see than to read (for example: a request passing the gateway's checks; tokens leaving and refilling
a bucket; an event fanning out to subscribers). Build them exactly like `fig-two-doors` and
`fig-lost-reply` in the model chapter:

- `<figure class="fig wide" id="fig-…"><div class="frame"><svg class="dg" viewBox="0 0 720 300" role="img" aria-labelledby="…t …d">`
  with a `<title>` and a `<desc>`, then the drawing.
- Use only the model's classes: `rect class="n"`, `"n sig"`, `"n store"`, `"n ghost"`;
  `text class="tb mid"`, `"ts mid"`, `"ts end"`; `line class="axis"`;
  `path class="e sig"`, `"e store"`, `"e uses"`, `"e fault"`. No inline colors or styles.
- Each frame of the animation is a group `<g data-s="N">` (N from 1), drawn on top of the parts
  that are always shown.
- After `</svg></div>` comes `<ol class="steps">` with one `<li data-msg="…">caption</li>` per
  frame, then a `<figcaption>`. Each caption is 6 to 40 words; each `data-msg` part is at most 28
  characters.
- Figure ids start with `fig-` and are unique across the book (`grep -o 'id="fig-[^"]*"' src/chapters/*.html`).
- Every figure is referred to in the prose next to it.

## 6. Commands to run before finishing

Run each one and fix what it reports until all three are clean:

```sh
cd code && npm ci && sh check.sh 107
cd .. && node build.mjs
python3 tools/prose.py course-data-across-services
```

`node build.mjs` may print a warning about figures missing from `figures.plan.json`: that one is
expected, because the reviewer adds your figure ids. Any other problem it prints is yours to fix.
Also run `node code/107-course-data-across-services/test107.ts` twice from `projects/system-design/` and check the two
outputs are identical, and check that no `.db`, `.sqlite` or `.log` file was left behind.

## 7. Final report

End with a report in this format:

1. **Figures:** each figure id and its kind (`play`, `values` or `still`).
2. **Test output:** the full output of `node code/107-course-data-across-services/test107.ts`.
3. **Prose check:** the full output of `python3 tools/prose.py course-data-across-services`.
4. **Deviations:** every place you departed from this brief or the plan, with the reason.
