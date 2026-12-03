# Drafting brief: chapter 104, `course-reaching-services` (How services are reached and how they talk), steps 5–10

## 1. Role

You are drafting one chapter and its code for the System Design Fieldbook. Read these files first.

Your working directory is `projects/system-design/` inside a git worktree made for you. Every path
below is relative to it. You work alone and nobody answers questions while you work: where this
brief leaves a choice open, make the choice that fits the model chapter, and list it in your
final report as a deviation with its reason.

## 2. Files to read first

1. `docs/superpowers/specs/2026-12-04-course-track-design.md`: the spec. Read §2 (goals and
   anti-goals), §5.2 (the shape of one step), §5.3 (code layout), §5.4 (simulation rules), §5.5
   (the shop and its data) and the rows of §6 for steps 5–10.
2. This brief's §3 (your task from the plan, in full) and §4 (your rows of the video map).
3. `docs/course/video-map.md`: the whole of §3 "Module 2" is copied below; the file has the rest.
4. `docs/course/mapping.md`: how the video's shop maps to ours (products, services, events,
   failure switches).
5. `src/chapters/course-one-application.html`: **the model chapter.** Copy its structure, markup,
   tone and the length of its steps (about 800 words per step). Read all of it.
6. `code/103-course-one-application/`: **the model code.** Read every file: the five kernel files
   (`random.ts`, `sim.ts`, `contract.ts`, `world.ts`, `shop.ts`), the step files `s01`–`s04`,
   `order-core.ts` and `test103.ts`. Your folder follows the same layout.
7. `code/check.sh` and `code/tsconfig.json`: how the code is checked.

## 3. Your task (the plan's Task 10, copied in full)

Create `code/104-course-reaching-services/` and `src/chapters/course-reaching-services.html`. The chapter is already listed in
`src/outline.json`; do not edit that file.

**Task 10: 104 `course-reaching-services`, steps 5–10**

| File | Exports | Break (simple version) | Fix (pattern) |
|---|---|---|---|
| `s05-gateway.ts` | `GatewayRequest { path: string; headers: Record<string,string> }`, `GatewayResponse { status: number; headers: Record<string,string>; body: string }`; `createGateway(routes: { prefix: string; service: (req: GatewayRequest) => Promise<GatewayResponse> }[], auth: { authenticate(token?: string): CustomerId \| null; authorize(c: CustomerId, req): boolean })`; `servicesCheckingAuthThemselves()` | recommendations forgot its own check, so a request with no token gets 200 | through the gateway: no token → 401; c01 reading c02's order → 403; c01 reading its own → 200; with 2 gateway copies and one stopped, 100% of requests are still served |
| `s06-aggregation-bff.ts` | `accountPageFromApp(sim, svcs)` (three calls from the phone over a slow link); `accountPageAggregated(sim, svcs, limitMs)`; `webBff`, `mobileBff` | the account page (recent orders, saved card, "customers also bought"); latencies orders 120, card 80, recommendations 1800, plus a 300 ms phone round trip per call → the app's page takes 2900 ms in sequence | aggregated with a 300 ms limit → returns at 300 ms with `recommendations: []`; `mobileBff` body bytes < `webBff` body bytes |
| `s07-token-bucket.ts` | `class FixedWindow(limit, windowMs) { allow(nowMs): boolean }`; `class TokenBucket(capacity, refillPerSec) { take(nowMs): { ok: true } \| { ok: false; retryAfterMs: number } }`; `hotClient(limiter: "none" \| "fixed" \| "bucket" \| "bucket-per-copy" \| "bucket-shared", seed)` | the limit is 100/min per user; none: the hot client at 3,000/min with 10 normal clients at 60/min against a 1,200/min product service → normal clients' success < 60%; fixed window: 200 admitted in about 2 s across one boundary | bucket of 20 refilling 100/min: normal clients 100%; burst ≤ 20; long-run rate ≈ 100/min (±2%); the 101st request in a minute gets a rejection with `retryAfterMs > 0` (429 + `Retry-After`); 5 gateway copies with their own buckets admit ≈ 5× the limit, a shared bucket admits ≈ 1× |
| `s08-sync-chain.ts` | `placeOrderSyncChain(sim, deps)` calling inventory → email → shipping and waiting for each | email `unavailable: 1` → the order fails; latency = the sum of the three | (the fix comes in s09) |
| `s09-pubsub.ts` | `placeOrderPublish(sim, broker, deps)`; subscribers for email, warehouse, loyalty | — | email down → the order is still `"received"`; adding a 4th subscriber leaves the order code's publish count at 1; right after placing, the warehouse has not reserved yet (state `"received"`, never `"reserved"`), which is the eventual-consistency line the chapter quotes |
| `s10-call-or-event.ts` | `decide(q: { needAnswerToContinue: boolean; couldWaitAnHour: boolean; failureShouldFailCaller: boolean; manyReactors: boolean }): "call" \| "event"`; `SHOP_DEPENDENCIES` | — | price, stock and card hold → `"call"`; email, packing and loyalty points → `"event"` |

Your code folder holds:
- the five kernel files, copied unchanged from `code/103-course-one-application/`
- `order-core.ts` if you need it, copied unchanged
- one `sNN-*.ts` file per step, named as in the table, exporting what the table lists
- `test104.ts`: runs every step, asserts each "Break" and each "Fix" in the table, and prints the
  numbers the chapter quotes, one per line, each line starting with the step id (`s05 `, `s06 `, …).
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
| Module 2 opening | 21:26 | 22:33 | Services now; how requests get in and how services talk | `course-reaching-services` (opening) |
| 5 API gateway | 22:33 | 26:32 | Apps that know every service's address break when the inside changes; one entry point routes, authenticates and logs, but holds no business rules | `course-reaching-services#step-05-gateway` |
| 6 Aggregation and BFF | 26:32 | 30:18 | One page needs three services; the gateway gathers them in parallel with a time limit; a backend per client only when needs really differ | `course-reaching-services#step-06-aggregation-bff` |
| 7 Rate limiting, token bucket | 30:18 | 34:06 | One client at 3,000 a minute starves everyone; a per-client limit with 429 and Retry-After; a fixed window lets double through at the boundary, a token bucket does not | `course-reaching-services#step-07-rate-limiting` |
| 8 Sync calls vs events | 34:06 | 37:53 | Calling each service in turn and waiting couples everything; an email outage should not lose a sale | `course-reaching-services#step-08-sync-vs-events` |
| 9 Publish/subscribe | 37:53 | 41:38 | Publish `OrderPlaced` to a topic and let subscribers react; loose coupling and fan-out, but late data, duplicates, and events that never leave | `course-reaching-services#step-09-pubsub` |
| 10 Call or event | 41:38 | 45:19 | Ask whether the caller needs the answer to go on; three more tests: could it wait an hour, should its failure fail the caller, will others react | `course-reaching-services#step-10-call-or-event` |
| Module 2 recap | 45:19 | 47:34 | Summary of steps 5–10 | `course-reaching-services#costs` |

Video map §3, "Module 2" (facts and numbers from the video, in our words; use them):

**Module 2**
- **Step 5:**
  - The order team moves order history into a new service. Every app must change, and old
    mobile versions keep calling the old address for months.
  - The gateway routes `/products…` to the product service and `/orders…` to the order service.
  - It handles authentication with a signed token, plus logging and metrics. That is "gateway
    offloading".
  - Authorization (can this customer see this order?) stays in the service that owns the data.
  - Services also check the token, or accept traffic only from the gateway.
  - Run several gateway copies.
- **Step 6:**
  - The page is the **account page**: recent orders (order service), the saved card (payment
    service) and "customers also bought" (recommendation service).
  - On a weak phone signal, three calls are slow, each can fail, and the joining code exists twice.
  - The gateway calls all three at once with a time limit, and leaves the picks out if they are
    late.
  - BFF: one backend for web and one for mobile. Authentication stays at the gateway, and there
    are no business rules in a BFF.
  - Add a BFF only when the clients' needs have really split. GraphQL may make BFFs unnecessary.
- **Step 7:**
  - One client sends 3,000 requests a minute (a price-copying script or a stuck old app).
  - **The limit is 100 requests a minute per user.** The 100th request passes and the 101st gets
    a 429 with Retry-After.
  - A counter that resets each minute admits 200 in about 2 seconds across the boundary.
  - **The token bucket holds 20 tokens and refills 100 a minute.**
  - Limits can vary by visitor, logged-in customer, partner API key, and costly endpoints such
    as search or login.
  - **With 5 gateway copies counting separately, a client can get up to 5 times the limit.** Use
    a fast shared store, and accept a slightly inexact count.
- **Step 8:**
  - The chain: inventory, then notification, then shipping (which books the delivery and tells
    the warehouse).
  - The notification service is down for 10 minutes because its email company is having
    trouble, and orders fail.
  - Next month a loyalty service is added, which means one more call in the order code.
- **Step 9:**
  - Event (a past-tense fact) versus command (a request to one service).
  - The topic is `orders`. The subscribers are inventory, notification and shipping, with
    loyalty added later without touching the order service.
  - The email company takes 5 s per email, and the customer no longer waits for it.
  - Changing an event's fields needs the same care as changing an API.
  - Three new problems:
    - **Timing:** the stock is reserved later, usually under a second but sometimes minutes. The
      screen must say "order received", not "your shoes are reserved".
    - **Duplicates:** an acknowledgement is lost, the event is redelivered, and stock ends up one
      pair short.
    - **Never leaving:** the service crashes between saving and publishing.
- **Step 10:**
  - Price, stock and the card hold are calls. The hold sets money aside and the shop captures
    it later.
  - The email, packing and loyalty points are events.
  - This shop wants a declined card to stop the order. Some shops accept the order and email
    later instead.
  - Each call gets a time limit.
  - The stock check does not hold the shoes, so two people can both see the last pair. Module 5
    deals with that.


Video map §4, the differences from the original brief that touch your chapter:

| # | Brief said | Video says | What we did |
|---|---|---|---|
| 4 | Step 6 "one page needs orders + card + recommendations" | It is the **account page** | 104 uses the account page |
| 5 | Step 7 numbers not given | Limit 100/min, bucket 20, refill 100/min, 5 gateway copies | 104 uses these values (`VIDEO_NUMBERS`) |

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

- You may create or edit only `src/chapters/course-reaching-services.html` and `code/104-course-reaching-services/`.
- Copy the five kernel files from `code/103-course-one-application/` unchanged; never edit them.
  If a kernel file seems to lack something, build it in your own step file instead, and say so in
  your report.
- You may copy `order-core.ts` unchanged.
- Do not edit `figures.plan.json`, `src/outline.json`, `code/check.sh`, `code/package.json`, any
  other chapter, or anything under `docs/`. Do not add dependencies.
- Do not run any git command that changes the repository (no commit, branch, checkout, stash,
  reset or clean). The reviewer commits your work.
- Use the section ids from the "Our section" column in §4 exactly, for example
  `<h2 id="step-05-gateway">`. After the steps, add the sections
  `costs` (the module recap, linking to the recap's video time), `check` (five `<details>`
  questions with answers) and `sources` (an `<ol>` of the video and the papers or docs you cite),
  as in the model chapter.
- The chapter opens like the model: the `<!--meta ... -->` header with `description`, `lede` and
  `"updated": "2026-12-04"`; an opening paragraph that credits the video (Cloud X Berry) with a
  link; and the run block:

  ```html
  <pre data-lang="sh" data-title="Run the tests for this chapter">cd projects/system-design/code
  sh check.sh 104</pre>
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
- "In the test, …" sentences quote only numbers that `test104.ts` prints, word for word.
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
cd code && npm ci && sh check.sh 104
cd .. && node build.mjs
python3 tools/prose.py course-reaching-services
```

`node build.mjs` may print a warning about figures missing from `figures.plan.json`: that one is
expected, because the reviewer adds your figure ids. Any other problem it prints is yours to fix.
Also run `node code/104-course-reaching-services/test104.ts` twice from `projects/system-design/` and check the two
outputs are identical, and check that no `.db`, `.sqlite` or `.log` file was left behind.

## 7. Final report

End with a report in this format:

1. **Figures:** each figure id and its kind (`play`, `values` or `still`).
2. **Test output:** the full output of `node code/104-course-reaching-services/test104.ts`.
3. **Prose check:** the full output of `python3 tools/prose.py course-reaching-services`.
4. **Deviations:** every place you departed from this brief or the plan, with the reason.
