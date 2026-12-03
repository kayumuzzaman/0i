# Drafting brief: chapter 105, `course-messages-arrive` (Making messages arrive safely), steps 11–16

## 1. Role

You are drafting one chapter and its code for the System Design Fieldbook. Read these files first.

Your working directory is `projects/system-design/` inside a git worktree made for you. Every path
below is relative to it. You work alone and nobody answers questions while you work: where this
brief leaves a choice open, make the choice that fits the model chapter, and list it in your
final report as a deviation with its reason.

## 2. Files to read first

1. `docs/superpowers/specs/2026-12-04-course-track-design.md`: the spec. Read §2 (goals and
   anti-goals), §5.2 (the shape of one step), §5.3 (code layout), §5.4 (simulation rules), §5.5
   (the shop and its data) and the rows of §6 for steps 11–16.
2. This brief's §3 (your task from the plan, in full) and §4 (your rows of the video map).
3. `docs/course/video-map.md`: the whole of §3 "Module 3" is copied below; the file has the rest.
4. `docs/course/mapping.md`: how the video's shop maps to ours (products, services, events,
   failure switches).
5. `src/chapters/course-one-application.html`: **the model chapter.** Copy its structure, markup,
   tone and the length of its steps (about 800 words per step). Read all of it.
6. `code/103-course-one-application/`: **the model code.** Read every file: the five kernel files
   (`random.ts`, `sim.ts`, `contract.ts`, `world.ts`, `shop.ts`), the step files `s01`–`s04`,
   `order-core.ts` and `test103.ts`. Your folder follows the same layout.
7. `code/check.sh` and `code/tsconfig.json`: how the code is checked.

## 3. Your task (the plan's Task 11, copied in full)

Create `code/105-course-messages-arrive/` and `src/chapters/course-messages-arrive.html`. The chapter is already listed in
`src/outline.json`; do not edit that file.

**Task 11: 105 `course-messages-arrive`, steps 11–16** (uses `node:sqlite`)

| File | Exports | Break | Fix |
|---|---|---|---|
| `s11-dual-write.ts` | `placeOrderDualWrite(db, broker, req, order: "db-first" \| "publish-first" \| "memory-retry", crashAt?: "between")` | db-first + crash → order row 1, events 0; publish-first + crash → event 1, order row 0 (an email for an unsaved order); memory-retry + crash → events 0 | (the fix comes in s12) |
| `s12-outbox.ts` | `placeOrderWithOutbox(db, req, ctx)`; `relay(db, broker, batchSize)`; `oldestUnsentAgeMs(db, nowMs)`; `deletePublishedBefore(db, ms)` | — | crash after commit → after `relay`, events 1; crash inside the transaction → order 0 and outbox 0; crash after publish, before marking sent → the event is published 2 times (the at-least-once cost); relay stopped for 60 s → `oldestUnsentAgeMs` ≥ 60000 |
| `s13-load-leveling.ts` | `sale(mode: "direct" \| "queue", seed)` → `{ rejected, processed, peakDepth, drainedAtMs }` | direct: 10,000 orders over 5 min against 1,000 reservations/min → `rejected` ≈ 5,000 (print it) | queue: `rejected` 0, `processed` 10,000, `drainedAtMs` ≈ 600000, `peakDepth` printed; a consumer down for 2 min does not change the producer's accepted count |
| `s14-competing-consumers.ts` | `class WorkQueue { send(m, groupKey?); receive(visibilityMs); ack(id) }`; `drain(workers, opts)` | 1 worker → drain time T1; a worker crashing mid-message without an ack loses nothing; 5 workers given `OrderPlaced` then `OrderCanceled` for the same order → the release runs before the reserve in some orders (inversions > 0); a slow worker past its visibility timeout → a duplicate is processed | 5 workers → drain time < T1 / 4; grouping by `groupKey` = order → 0 inversions; autoscaling by depth never goes over `maxWorkers` |
| `s15-idempotency.ts` | `placeOrderIdempotent(db, core, req, key)`; `consumeOnce(db, consumer, event, handler)`; `consumeCheckThenInsert(...)` | a lost reply plus a client retry without a key → 2 orders and `PaymentCompany.charges` 2; check-then-insert with two interleaved deliveries → handled 2 times | with a key → 1 order, 1 charge, and the same response body returned; a retry while in progress → `"still-processing"`; a failed result is not stored, so a retry succeeds; keys older than 24 h are removed; the UNIQUE(consumer, event) row → handled 1 time |
| `s16-dlq.ts` | `consumeWithDlq(queue, handler, { maxDeliveries: 5 })`; `replay(dlq, queue, opts)`; `DLQ_RETENTION_DAYS`, `PROCESSED_ID_RETENTION_DAYS` | a poison message (unknown product `p99`) with unlimited redelivery → the messages behind it are delayed, with delay printed | after 5 deliveries it is moved to the DLQ with its error and attempt count, and the others are processed; an error marked non-retryable (the broken product ID) goes to the DLQ on the first failure, while a timeout is retried; `dlqDepth > 0` raises an alert; after fixing the data, replay processes it; `PROCESSED_ID_RETENTION_DAYS > DLQ_RETENTION_DAYS`; replaying when a newer event for the same order was already processed is flagged, not applied |

Your code folder holds:
- the five kernel files, copied unchanged from `code/103-course-one-application/`
- `order-core.ts` if you need it, copied unchanged
- one `sNN-*.ts` file per step, named as in the table, exporting what the table lists
- `test105.ts`: runs every step, asserts each "Break" and each "Fix" in the table, and prints the
  numbers the chapter quotes, one per line, each line starting with the step id (`s11 `, `s12 `, …).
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
| Module 3 opening | 47:34 | 48:31 | Messages must survive crashes | `course-messages-arrive` (opening) |
| 11 Dual-write problem | 48:31 | 52:03 | Writing to the database and the broker as two steps can leave them disagreeing; swapping steps, retrying in memory and two-phase commit all fail | `course-messages-arrive#step-11-dual-write` |
| 12 Transactional outbox | 52:03 | 55:47 | Save the event as a row in the same transaction, and let a relay (polling or log tailing) publish it; at least once, so duplicates | `course-messages-arrive#step-12-outbox` |
| 13 Queue-based load leveling | 55:47 | 59:12 | A sale sends 10,000 orders in 5 minutes to a service that does 1,000 a minute; a queue spreads the spike out | `course-messages-arrive#step-13-load-leveling` |
| 14 Competing consumers | 59:12 | 1:03:09 | Several workers on one queue, each message to one worker, hidden while in progress, acknowledged when done; order, duplicates and poison messages follow | `course-messages-arrive#step-14-competing-consumers` |
| 15 Idempotency and keys | 1:03:09 | 1:07:15 | A retried request must not create a second order; keys for APIs, processed-ID rows with a unique constraint for consumers | `course-messages-arrive#step-15-idempotency` |
| 16 Poison messages and DLQ | 1:07:15 | 1:11:00 | Cap deliveries and move the message, with its error, to a dead-letter queue that a person reads, fixes and replays | `course-messages-arrive#step-16-dead-letter-queues` |
| Module 3 recap | 1:11:00 | 1:13:14 | Summary of steps 11–16 | `course-messages-arrive#costs` |

Video map §3, "Module 3" (facts and numbers from the video, in our words; use them):

**Module 3**
- **Step 11:**
  - The fixes that fail:
    - **Swapping the steps:** stock is reserved and an email sent for an order that does not
      exist.
    - **Retrying in memory:** the retry is lost when the process crashes.
    - **Two-phase commit:** many brokers lack it, it is slow, and it holds locks.
  - Look for two writes in a row to two systems in every design.
- **Step 12:**
  - The outbox is a table in the order database.
  - The relay works by polling every second or so, or by tailing the log: Postgres's write-ahead
    log, read by change data capture with a tool such as Debezium.
  - The guarantee: if the order commits, its event is published eventually.
  - A crash between publishing and marking the row as sent means the event is published twice.
  - Clean up old rows, and alert on the age of the oldest unsent row, not on whether the relay
    process is up.
- **Step 13:**
  - A normal day is a few hundred orders a minute. The sale brings **10,000 orders in 5 minutes
    (2,000 a minute)**, and **inventory does about 1,000 a minute**.
  - The queue grows to about 5,000 and then drains.
  - The producer no longer needs the consumer to be up.
  - The screen says "order received".
  - The broker must keep messages on disk or on more than one machine.
  - Watch queue depth: a queue cannot fix a consumer that is always too slow.
- **Step 14:**
  - **Five inventory workers** handle about 5,000 a minute.
  - The queue hides a taken message (visibility timeout or lock) until it is acknowledged. A
    crash makes it reappear.
  - Unlike pub/sub, each message goes to one worker of the group.
  - Autoscale by queue depth with a maximum, because 50 workers could overload the inventory
    database.
  - The ordering example: `OrderCanceled` overtakes `OrderPlaced`, so the release runs before
    the reserve. The fix is a key per order (partitions, message groups or sessions), at some
    loss of speed.
  - Duplicates also come from a slow worker whose hidden time runs out.
- **Step 15:**
  - The phone loses signal and the app retries.
  - The `Idempotency-Key` header holds one key per intended action.
  - Store the key and its result, answer "still processing" while the first attempt runs, store
    only final results, and delete keys after about a day.
  - For consumers, keep a processed-event-ID table written in the same transaction as the work.
    A unique constraint beats the race when two workers check at once. Some key-value stores
    have "set if missing".
  - "Set status to shipped" is naturally idempotent; "take two pairs out of stock" is not.
  - "Exactly once" inside a broker does not cover your database or emails.
  - Send your own idempotency key to the payment company.
- **Step 16:**
  - An old mobile app sends a broken product ID.
  - Without a cap, workers waste time on it and same-order messages wait behind it.
  - Dropping the message silently loses a real order.
  - Cap deliveries at about 5, then move the message to the DLQ with its error and attempt count.
  - A broken ID can go to the DLQ on the **first** failure, while a timeout deserves retries.
  - The DLQ is an inbox for a person:
    - fix the data, then replay
    - fix the bug, then replay everything it broke
    - discard only with a written reason
  - Keep processed IDs longer than the DLQ keeps messages, check ordering before a replay, and
    give the DLQ a longer retention than the main queue.
  - A DLQ depth going from 0 to 1 raises an alert to the on-call engineer. Put the DLQ depth on
    the dashboard next to the main queue.


Video map §4, the differences from the original brief that touch your chapter:

| # | Brief said | Video says | What we did |
|---|---|---|---|
| 6 | Step 14 workers not counted | 5 workers; the ordering example is `OrderCanceled` overtaking `OrderPlaced` | 105 uses 5 workers and that example |
| 7 | Step 16 caps deliveries | Non-retryable errors (broken ID) go to the DLQ on the first failure | 105 adds that case |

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

- You may create or edit only `src/chapters/course-messages-arrive.html` and `code/105-course-messages-arrive/`.
- Copy the five kernel files from `code/103-course-one-application/` unchanged; never edit them.
  If a kernel file seems to lack something, build it in your own step file instead, and say so in
  your report.
- You may copy `order-core.ts` unchanged.
- Do not edit `figures.plan.json`, `src/outline.json`, `code/check.sh`, `code/package.json`, any
  other chapter, or anything under `docs/`. Do not add dependencies.
- Do not run any git command that changes the repository (no commit, branch, checkout, stash,
  reset or clean). The reviewer commits your work.
- Use the section ids from the "Our section" column in §4 exactly, for example
  `<h2 id="step-11-dual-write">`. After the steps, add the sections
  `costs` (the module recap, linking to the recap's video time), `check` (five `<details>`
  questions with answers) and `sources` (an `<ol>` of the video and the papers or docs you cite),
  as in the model chapter.
- The chapter opens like the model: the `<!--meta ... -->` header with `description`, `lede` and
  `"updated": "2026-12-04"`; an opening paragraph that credits the video (Cloud X Berry) with a
  link; and the run block:

  ```html
  <pre data-lang="sh" data-title="Run the tests for this chapter">cd projects/system-design/code
  sh check.sh 105</pre>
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
- "In the test, …" sentences quote only numbers that `test105.ts` prints, word for word.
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
cd code && npm ci && sh check.sh 105
cd .. && node build.mjs
python3 tools/prose.py course-messages-arrive
```

`node build.mjs` may print a warning about figures missing from `figures.plan.json`: that one is
expected, because the reviewer adds your figure ids. Any other problem it prints is yours to fix.
Also run `node code/105-course-messages-arrive/test105.ts` twice from `projects/system-design/` and check the two
outputs are identical, and check that no `.db`, `.sqlite` or `.log` file was left behind.

## 7. Final report

End with a report in this format:

1. **Figures:** each figure id and its kind (`play`, `values` or `still`).
2. **Test output:** the full output of `node code/105-course-messages-arrive/test105.ts`.
3. **Prose check:** the full output of `python3 tools/prose.py course-messages-arrive`.
4. **Deviations:** every place you departed from this brief or the plan, with the reason.
