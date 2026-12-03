# Drafting brief: chapter 106, `course-when-services-fail` (When a service stops answering), steps 17–22

## 1. Role

You are drafting one chapter and its code for the System Design Fieldbook. Read these files first.

Your working directory is `projects/system-design/` inside a git worktree made for you. Every path
below is relative to it. You work alone and nobody answers questions while you work: where this
brief leaves a choice open, make the choice that fits the model chapter, and list it in your
final report as a deviation with its reason.

## 2. Files to read first

1. `docs/superpowers/specs/2026-12-04-course-track-design.md`: the spec. Read §2 (goals and
   anti-goals), §5.2 (the shape of one step), §5.3 (code layout), §5.4 (simulation rules), §5.5
   (the shop and its data) and the rows of §6 for steps 17–22.
2. This brief's §3 (your task from the plan, in full) and §4 (your rows of the video map).
3. `docs/course/video-map.md`: the whole of §3 "Module 4" is copied below; the file has the rest.
4. `docs/course/mapping.md`: how the video's shop maps to ours (products, services, events,
   failure switches).
5. `src/chapters/course-one-application.html`: **the model chapter.** Copy its structure, markup,
   tone and the length of its steps (about 800 words per step). Read all of it.
6. `code/103-course-one-application/`: **the model code.** Read every file: the five kernel files
   (`random.ts`, `sim.ts`, `contract.ts`, `world.ts`, `shop.ts`), the step files `s01`–`s04`,
   `order-core.ts` and `test103.ts`. Your folder follows the same layout.
7. `code/check.sh` and `code/tsconfig.json`: how the code is checked.

## 3. Your task (the plan's Task 12, copied in full)

Create `code/106-course-when-services-fail/` and `src/chapters/course-when-services-fail.html`. The chapter is already listed in
`src/outline.json`; do not edit that file.

**Task 12: 106 `course-when-services-fail`, steps 17–22**

| File | Exports | Break | Fix |
|---|---|---|---|
| `s17-timeouts.ts` | `checkout(mode: "no-timeout" \| "timeout" \| "deadline", seed)` → `{ orderHistoryServed, checkoutsFailed, threadsBusyAt10s, chargedButTimedOut }` | payment normally 300 ms, now 30,000 ms; 200 threads; 20 checkouts/s plus 10 order-history views/s → `threadsBusyAt10s` 200, and order history fails even though it never calls payment | 2,000 ms timeout → threads are freed and order history is served; a deadline passed downstream makes the callee skip work when the remaining budget is under its cost; `chargedButTimedOut > 0` (a timed-out call may have succeeded) |
| `s18-retries.ts` | `outage(strategy: "immediate" \| "backoff" \| "backoff-jitter", seed)` → `{ peakCallsPerSec }`; `shouldRetry(e): boolean`; `callsPerClick(layers: number, attemptsPerLayer: number, owner: "every-layer" \| "one-layer"): number` | immediate retries peak > backoff-jitter's peak × 3 | `shouldRetry` is true for 503, 429 and timeouts and false for 400 and declines; 429 waits `retryAfterMs`; `callsPerClick(3, 3, "every-layer") === 27` and `"one-layer" === 3`; retries with the same key → `charges === 1`; `PAYMENT_POLICY` (2 s per attempt, 3 attempts, jittered waits up to 1 s then 2 s) has a worst case of 9,000 ms, within the 10,000 ms budget |
| `s19-breaker.ts` | `class CircuitBreaker({ failureRate: 0.5, window: 20, minCalls: 20, openMs: 30000, halfOpenProbes: 3 })`, states `"closed" \| "open" \| "half-open"`; `class BreakerOpen extends Error` | payment down for 10 minutes without a breaker → each checkout spends the full 9 s retry policy, then fails | more than half of the last 20 calls failed → open; open → fails in 0 ms of virtual time; after 30 s: half-open; a successful trial → closed; one failed trial → open again; declined cards never trip it; 2 failures in 3 calls (< minCalls) do not trip it; open throws `BreakerOpen` (so a fallback is needed) |
| `s20-bulkheads.ts` | `page(mode: "shared-pool" \| "bulkheads", seed)` → `{ paymentWaitsP99Ms, recsRejected, breakerState }` | at the 100 checkouts/s evening peak, recommendations at 1,800 ms (< the 2,000 ms timeout) hold about 180 of the shared 200 threads, so payment and inventory wait; `breakerState` stays `"closed"` | a recommendations pool of 20 with `maxWaitMs: 50` → recommendations rejected > 0, and payment's p99 wait stays near its own latency |
| `s21-fallbacks.ts` | `DEPENDENCY_CLASS: Record<"payment" \| "recommendations" \| "stock", "essential" \| "optional" \| "replaceable">`; `productPage(...)`; `fallbackCounts` | — | recommendations down → the page is served with `[]`, `fallbackCounts.recommendations === 1`; stock down → the last good value with `stale: true`; payment down → the order is `"rejected"` and never `"confirmed"` |
| `s22-observability.ts` | `class Telemetry { count(name, labels); log(level, msg, fields & { correlationId }); span(name, correlationId, fn) }`; `SIGNALS`, exactly `["gateway_429_total", "outbox_oldest_unsent_age_ms", "queue_depth", "queue_oldest_message_age_ms", "dlq_depth", "duplicates_rejected_total", "timeouts_total", "first_attempts_total", "retries_total", "breaker_state", "bulkhead_rejections_total", "fallbacks_total"]` (the brief's step 22 list); `ALERTS`, the subset that pages someone (customer-facing or lost work) | without propagation, one order's logs carry several ids (or none) | one order through gateway → outbox → broker → worker: every log line has the same `correlationId`; the trace has spans from ≥ 4 components; `SIGNALS.length === 12`; `ALERTS` includes `outbox_oldest_unsent_age_ms` and `dlq_depth` |

Your code folder holds:
- the five kernel files, copied unchanged from `code/103-course-one-application/`
- `order-core.ts` if you need it, copied unchanged
- one `sNN-*.ts` file per step, named as in the table, exporting what the table lists
- `test106.ts`: runs every step, asserts each "Break" and each "Fix" in the table, and prints the
  numbers the chapter quotes, one per line, each line starting with the step id (`s17 `, `s18 `, …).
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
| Module 4 opening | 1:13:14 | 1:14:10 | What to do when a service answers slowly or not at all | `course-when-services-fail` (opening) |
| 17 Timeouts | 1:14:10 | 1:17:44 | A payment call that takes 30 seconds uses up all 200 threads and stops unrelated pages; limit every call, and know a timed-out call may have worked | `course-when-services-fail#step-17-timeouts` |
| 18 Retries, backoff, jitter | 1:17:44 | 1:21:45 | Immediate retries make a storm; back off, add jitter, cap, retry only safe calls and transient errors, and let one layer own retries | `course-when-services-fail#step-18-retries` |
| 19 Circuit breaker | 1:21:45 | 1:25:13 | Stop calling a service that keeps failing: closed, open, half-open; one per dependency; it still leaves an error to handle | `course-when-services-fail#step-19-circuit-breaker` |
| 20 Bulkheads | 1:25:13 | 1:28:38 | Slow but successful calls fill a shared pool; give each dependency its own limited share | `course-when-services-fail#step-20-bulkheads` |
| 21 Graceful degradation | 1:28:38 | 1:32:06 | Sort dependencies into essential, optional and replaceable, give each a fallback, and never pretend an essential call worked | `course-when-services-fail#step-21-degradation` |
| 22 Observability | 1:32:06 | 1:35:53 | One signal per pattern, alerts only on customer pain and lost work, and one correlation ID through everything | `course-when-services-fail#step-22-observability` |
| Module 4 recap | 1:35:53 | 1:38:07 | Summary of steps 17–22 | `course-when-services-fail#costs` |

Video map §3, "Module 4" (facts and numbers from the video, in our words; use them):

**Module 4**
- **Step 17:**
  - The card hold normally takes about 300 ms, then one afternoon it takes 30 s.
  - The order service has **200 threads**, and **20 checkouts a second** arrive. All 200
    threads are busy after about 10 s.
  - The **order history** page, which never calls payment, then waits too, and the web app
    piles up behind it: a cascading failure.
  - The timeout is 2 s.
  - The connect timeout is well under a second inside a data center. The read timeout often
    measures gaps between pieces of data, so also limit the whole call.
  - Set the timeout a little above the slowest normal answers.
  - A **10 s budget** for the payment step, or a deadline passed downstream.
  - A timed-out hold may still have happened.
- **Step 18:**
  - Retry storm: 1,000 checkouts fail together and retry together.
  - Backoff waits 1, 2, then 4 s.
  - Jitter is a random wait between 0 and the backoff, which spreads the 1,000 calls to about
    one a millisecond.
  - Cap the attempts.
  - Retry timeouts, dropped connections, 503s, and 429s after their Retry-After wait. Never a
    400 or a declined card.
  - With 3 layers making 3 attempts each, one click becomes **27 calls**.
  - **The full policy:** a 2 s timeout per attempt, at most 3 attempts, jittered waits of up to
    1 s and then up to 2 s. The worst case is 9 s, inside the 10 s budget. Every attempt uses the
    same idempotency key.
  - Four review questions: is the call idempotent, which errors are retried, is there backoff
    with jitter, which layer owns the retry.
- **Step 19:**
  - Payment is down for 10 minutes, and every checkout waits 9 s, then fails.
  - The breaker opens when **more than half of the last 20 calls fail**, then fails fast in
    milliseconds.
  - After about **30 s** it goes half-open and lets a few trial calls through. One failed trial
    reopens it.
  - Every retry attempt goes through the breaker, and retries do not run while it is open.
  - One breaker per dependency, a minimum number of calls (at 3 a.m., two failures in three
    calls should not trip it).
  - Timeouts and 503s count as failures; declined cards do not.
  - It suits outside companies.
  - The cost: an instant error that still needs a fallback.
  - Many breakers count only failures, so slow successes slip past them (this leads to step 20).
- **Step 20:**
  - Checkout calls payment, inventory and recommendations (it suggests socks).
  - Recommendations slow to **1.8 s** under the **2 s** timeout, so nothing fails.
  - At the evening peak of **100 checkouts a second**, about 180 of the 200 threads wait on
    recommendations.
  - A timeout limits how long; a bulkhead limits how many.
  - A **recommendations pool of 20** rejects the 21st call at once.
  - The lighter option is a concurrency limit on the request's own thread.
  - Per-dependency connection pools with a short wait limit.
  - Separate worker groups per queue (report jobs versus orders).
  - Size each share to normal busy-hour concurrency plus room. The cost is spare capacity.
- **Step 21:**
  - Without a plan, the customer sees an endless spinner or a stack trace.
  - Essential: payment. Optional: recommendations. Replaceable: stock, shown from a copy saved
    about a minute ago ("usually ships in 2 days").
  - The real reservation still happens at order time.
  - Other fallbacks: a read replica, a plain page, or deferring the work (emails through a queue).
  - When payment is down, say so and keep the cart: "we can't take payments right now; your
    cart is saved".
  - Never fall back to "it worked". Charging later is a business decision, not a hidden fallback.
  - Count every fallback and test each one by turning the service off.
  - Keep a table: service, class, fallback.
- **Step 22:**
  - Metrics, logs, traces.
  - Signals:
    - 429s per client at the gateway
    - the oldest unsent outbox row's age (alert on the age, not on the relay being up)
    - queue depth **and** oldest message age
    - any DLQ growth
    - rejected duplicates (a steady small number is healthy)
    - timeout rate per dependency
    - retries versus first attempts
    - breaker state (the payment breaker opening wakes someone; the recommendations breaker goes
      on a dashboard)
    - bulkhead rejections per pool
    - fallback counts
  - Alert on what customers feel (failed checkouts, slow pages) and on lost work (a stuck
    outbox, a growing DLQ). Dashboard the rest.
  - A correlation ID is created at the gateway and passed through every call, event and message,
    and written on every log line.
  - OpenTelemetry is the common standard.


Video map §4, the differences from the original brief that touch your chapter:

| # | Brief said | Video says | What we did |
|---|---|---|---|
| 8 | Step 17 "200 threads" | 20 checkouts/s, normal 300 ms, the order history page starves, 10 s budget | 106 uses these |
| 9 | Step 19 breaker settings not given | More than half of the last 20 calls, a 30 s open wait, one failed trial reopens | 106 uses these |
| 10 | Step 20 "1.8 s < 2 s" | Plus a 100 checkouts/s peak (about 180 threads) and a recommendations pool of 20 | 106 uses these |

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

- You may create or edit only `src/chapters/course-when-services-fail.html` and `code/106-course-when-services-fail/`.
- Copy the five kernel files from `code/103-course-one-application/` unchanged; never edit them.
  If a kernel file seems to lack something, build it in your own step file instead, and say so in
  your report.
- You may copy `order-core.ts` unchanged.
- Do not edit `figures.plan.json`, `src/outline.json`, `code/check.sh`, `code/package.json`, any
  other chapter, or anything under `docs/`. Do not add dependencies.
- Do not run any git command that changes the repository (no commit, branch, checkout, stash,
  reset or clean). The reviewer commits your work.
- Use the section ids from the "Our section" column in §4 exactly, for example
  `<h2 id="step-17-timeouts">`. After the steps, add the sections
  `costs` (the module recap, linking to the recap's video time), `check` (five `<details>`
  questions with answers) and `sources` (an `<ol>` of the video and the papers or docs you cite),
  as in the model chapter.
- The chapter opens like the model: the `<!--meta ... -->` header with `description`, `lede` and
  `"updated": "2026-12-04"`; an opening paragraph that credits the video (Cloud X Berry) with a
  link; and the run block:

  ```html
  <pre data-lang="sh" data-title="Run the tests for this chapter">cd projects/system-design/code
  sh check.sh 106</pre>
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
- "In the test, …" sentences quote only numbers that `test106.ts` prints, word for word.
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
cd code && npm ci && sh check.sh 106
cd .. && node build.mjs
python3 tools/prose.py course-when-services-fail
```

`node build.mjs` may print a warning about figures missing from `figures.plan.json`: that one is
expected, because the reviewer adds your figure ids. Any other problem it prints is yours to fix.
Also run `node code/106-course-when-services-fail/test106.ts` twice from `projects/system-design/` and check the two
outputs are identical, and check that no `.db`, `.sqlite` or `.log` file was left behind.

## 7. Final report

End with a report in this format:

1. **Figures:** each figure id and its kind (`play`, `values` or `still`).
2. **Test output:** the full output of `node code/106-course-when-services-fail/test106.ts`.
3. **Prose check:** the full output of `python3 tools/prose.py course-when-services-fail`.
4. **Deviations:** every place you departed from this brief or the plan, with the reason.
