# Course Track Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Part XIII to the System Design Fieldbook: six chapters (103–108) and six self-contained
TypeScript folders that walk the video's 28 steps on one shoe shop. Every step follows the same
order: problem first, then the pattern, then what it costs.

**Architecture:**
- **Shared kernel.** A small kernel is copied byte for byte into every course folder:
  - `random.ts` (seeded random numbers)
  - `sim.ts` (virtual time, the simulated network, the thread pool)
  - `contract.ts` (events, table rows, ports)
  - `world.ts` (the outside services the shop calls)
  - `shop.ts` (the shop's name and seed data)
- **Step files and tests.** Each step is one `sNN-*.ts` file that exports its simple version and
  its pattern version. The folder's `test10N.ts` asserts that the simple version breaks and the
  pattern fixes it, and prints the numbers the chapter quotes.
- **Who builds what:**
  - Claude builds the kernel and chapter 103.
  - The owner reviews 103.
  - OpenCode HY4 Flash drafts 104–107 in parallel worktrees.
  - Claude reviews and merges each draft.
  - Claude builds 108, which wires the whole shop together.

**Tech Stack:** Node 24 (`node file.ts`, erasable TypeScript), `node:sqlite`, `node:assert/strict`,
the fieldbook's book-kit (`node build.mjs`), `tools/prose.py`, OpenCode 2.4.0 with
`opencode/hy4-flash-free#high`.

**Spec:** `projects/system-design/docs/superpowers/specs/2026-12-04-course-track-design.md`. Read it
before any task; §5.2 (step shape) and §5.3 (code layout) govern every chapter task.

All paths below are relative to `projects/system-design/` unless they start with `/` or say "repo root".
`$SCRATCH` means the executing session's scratchpad directory, which is outside the repo.

**Stray-file check** (used by every code task):
`git -C /Users/kayumuzzaman/Projects/0i status --porcelain --untracked-files=all | grep -E '\.(db|sqlite|sqlite3|log)$'`
prints nothing.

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

## Review Focus

1. **Same output on every run.** Running `test10N.ts` twice must print identical stdout, because
   the chapter quotes it. This is pinned in Task 3 (the Sim determinism test) and in every code
   task's verification step (the `diff` of two runs).
2. **No stray files.** Running a course test from any folder leaves no file behind, for example a
   `.db`. Pinned by the stray-file check in every code task.
3. **Runaway simulations.** A bug that retries forever (steps 14, 16, 18) must fail fast, not
   hang. Pinned by Task 3's `SimRunaway` test.
4. **Kernel drift.** Kernel copies can drift while 104–107 are drafted, before `test108.ts`
   exists. Pinned by the `shasum` step in every merge task (Tasks 10–13) and by Task 14's
   permanent test.
5. **Quoted numbers going stale.** Prose quotes a number the test no longer prints. Pinned by the
   "every quoted number is in the test output" step in every chapter task.

---

### Task 1: Branch, installed tools, and the `check.sh` glob fix

**Files:**
- Modify: `code/check.sh:8`

- [ ] **Step 1: Create the branch and install the type checker**

```bash
cd /Users/kayumuzzaman/Projects/0i && git switch -c course-track
cd projects/system-design/code && npm ci
```
Expected: branch `course-track` checked out; `node_modules/typescript` present.

- [ ] **Step 2: Show that chapters 100–102 are skipped today**

Run: `cd code && sh check.sh | grep -c "^== node 10[0-2]"`
Expected: `0`

- [ ] **Step 3: Change the glob**

In `code/check.sh`, change `${1:-[0-9][0-9]}-*/test*.ts` to `${1:-[0-9]*}-*/test*.ts`. With an
argument, `sh check.sh 60` and `sh check.sh 103` still select one folder.

- [ ] **Step 4: Run everything**

Run: `cd code && sh check.sh 2>&1 | tail -5; sh check.sh | grep -c "^== node 10[0-2]"`
Expected: `types ok`, every test passes, and the count is `3`.
- If test100, test101 or test102 fail, they were failing before this change. Do not fix them
  here: record the output in `docs/course/preexisting-failures.md` and tell the owner in the next
  report.

- [ ] **Step 5: Commit**

```bash
git add code/check.sh            # plus docs/course/preexisting-failures.md if Step 4 created it
git commit -m "code/check.sh: also run tests in three-digit chapter folders"
```

---

### Task 2: Timestamp map and the check against the video (gate)

**Files:**
- Create: `docs/course/video-map.md`
- Working copy, outside the repo: `$SCRATCH/video-transcript.txt`

- [ ] **Step 1: Extract the transcript**
  1. Open `https://www.youtube.com/watch?v=TnoW2ZrzUWI` in the built-in browser.
  2. Open the description and click "Show transcript".
  3. Read the segments (`ytd-transcript-segment-renderer`: time plus text) with the page
     JavaScript tool, a few hundred at a time.
  4. Write them to the scratchpad file above, one `m:ss<TAB>text` line per segment.
  5. Also copy the description's chapter list into the scratchpad.

  If there is no transcript panel, **stop and ask the owner** whether to install `yt-dlp`.

- [ ] **Step 2: Check the brief against the video**

  Compare the transcript and chapter list with the brief's §2 and the spec's §6 table:
  - **Step count, order and module boundaries:** 28 steps, five modules, intro 0:00–4:27.
  - **Start time of each step.**
  - **Headline numbers:** 3,000 requests a minute; 10,000 orders in 5 minutes; 1,000
    reservations a minute; a 30-second payment call; 200 threads; 1.8 seconds; a 2-second
    timeout; 90 → 70; 27 calls per click.

  Write down every difference.

- [ ] **Step 3: Apply the gate rule (spec §5.9, step 1)**
  - **Small differences** (times off by seconds, renamed steps): use the video's values from here
    on and carry on.
  - **Structural differences** (another step count, order, module boundary or headline number):
    **stop. Report them to the owner and wait.**

- [ ] **Step 4: Write `docs/course/video-map.md`**

  Sections:
  1. **Source:** title, channel, URL, length, and the date checked (2026-12-04).
  2. **Chapter list** from the description, times only, with the titles.
  3. **Step table**, one row per step and per sub-point the brief lists. Columns:
     - Step
     - Start
     - End
     - "In one line (our words)"
     - "Our section", for example `course-messages-arrive#step-12-outbox`
  4. **"Differences from the brief"**, with each difference and what we did.

  No transcript sentences. One-line summaries in our own words only.

- [ ] **Step 5: Commit**

```bash
git add docs/course/video-map.md && git commit -m "Course track: timestamp map of the video, checked against the brief"
```

---

### Task 3: Kernel I: `random.ts` and `sim.ts`

**Files:**
- Create: `code/103-course-one-application/random.ts`, `code/103-course-one-application/sim.ts`
- Test: `code/103-course-one-application/test103.ts` (section `kernel`)

**Interfaces:**
- Produces (`random.ts`): `export function seeded(seed: number): () => number`. This is the
  mulberry32 from `code/94-hld-payments/random.ts` with only its comment line changed.
- Produces (`sim.ts`):
  ```ts
  export class SimRunaway extends Error {}
  export class Sim {
    constructor(seed: number, maxEvents?: number);   // maxEvents default 1_000_000
    readonly random: () => number;                   // seeded(seed)
    now(): number;                                   // virtual ms, starts at 0
    at(timeMs: number, fn: () => void): void;        // equal times run in scheduling order
    after(ms: number, fn: () => void): void;
    sleep(ms: number): Promise<void>;
    run(untilMs?: number): Promise<void>;            // runs events in time order; lets promise chains settle between events; throws SimRunaway past maxEvents
  }
  export interface Link {
    latencyMs: number | ((random: () => number) => number);
    lostRequest?: number;   // probability: handler never runs, promise never settles
    lostReply?: number;     // probability: handler runs, promise never settles
    unavailable?: number;   // probability: rejects with HttpError(503) after latency, handler never runs
  }
  export function call<T>(sim: Sim, link: Link, handler: () => T | Promise<T>): Promise<T>; // handler runs at now+latency; result returned then
  export type Release = () => void;
  export class Pool {               // "threads": a fixed number of slots, FIFO waiters, no wait limit
    constructor(sim: Sim, size: number);
    readonly size: number;
    acquire(): Promise<Release>;
    inUse(): number;
    waiting(): number;
  }
  ```
  `HttpError` comes from `contract.ts` (Task 4). Until Task 4 lands, create `contract.ts` with
  only `export class HttpError extends Error { status: number; retryAfterMs: number | undefined; constructor(status: number, message: string, retryAfterMs?: number) }`.

- [ ] **Step 1: Write the failing kernel tests**

```ts
// test103.ts, section "kernel"
const a = new Sim(7), b = new Sim(7);
assert.deepEqual([a.random(), a.random()], [b.random(), b.random()]);            // same seed, same numbers
const order: string[] = []; const s = new Sim(1);
s.at(20, () => order.push("b")); s.at(10, () => order.push("a")); s.at(20, () => order.push("c"));
await s.run(); assert.deepEqual(order, ["a", "b", "c"]); assert.equal(s.now(), 20);
const t = new Sim(1); let woke = -1; void t.sleep(500).then(() => { woke = t.now(); }); await t.run(); assert.equal(woke, 500);
const r = new Sim(1, 100); const loop = () => r.after(1, loop); loop();
await assert.rejects(r.run(), SimRunaway);                                         // Review Focus 3
const n = new Sim(3); let settled = 0; let ran = 0;
for (let i = 0; i < 1000; i++) call(n, { latencyMs: 10, lostReply: 0.1 }, () => { ran++; }).then(() => settled++);
await n.run(); assert.equal(ran, 1000); assert.ok(settled > 850 && settled < 950); // lost replies never settle
// a call with { latencyMs: 5, unavailable: 1 } rejects with an HttpError whose status is 503, and its handler never runs
const p = new Sim(1); const pool = new Pool(p, 2); await pool.acquire(); await pool.acquire();
void pool.acquire(); assert.equal(pool.inUse(), 2); assert.equal(pool.waiting(), 1);
```
(The lines above state the assertions, not the scaffolding. In the real test, start each `call`,
then `await sim.run()`, then check the results.)

- [ ] **Step 2: Run it to see it fail**

Run: `cd code && node 103-course-one-application/test103.ts`
Expected: FAIL, cannot find `./sim.ts`.

- [ ] **Step 3: Implement `random.ts` and `sim.ts` to the interfaces above**

The event queue is a binary heap on `(time, sequence)`. Between events, `run` awaits
`new Promise((r) => setImmediate(r))` so that resolved promise chains schedule their next timer
before the clock moves.

- [ ] **Step 4: Run the tests until they pass, then type-check**

Run: `cd code && node 103-course-one-application/test103.ts && npx tsc -p .`
Expected: no assertion errors; `tsc` silent.

- [ ] **Step 5: Commit**

```bash
git add code/103-course-one-application && git commit -m "Course kernel: seeded random numbers and a virtual-time simulator"
```

---

### Task 4: Kernel II: `contract.ts`, `shop.ts`, `world.ts`, and `mapping.md`

**Files:**
- Create: `code/103-course-one-application/{contract.ts,shop.ts,world.ts}`
- Create: `docs/course/mapping.md`
- Test: `code/103-course-one-application/test103.ts` (section `kernel`)

**Interfaces (produces; every later task uses these names exactly):**

`contract.ts`
- Ids, branded strings like `type OrderId = string & { readonly __brand: "OrderId" }`:
  `ProductId`, `CustomerId`, `OrderId`, `PaymentId`, `ShipmentId`, `EventId`, `IdempotencyKey`,
  `CorrelationId`.
- `type Cents = number`
- `export class HttpError` (Task 3)
- Rows:
  - `ProductRow { id; name; priceCents; sizes: number[] }`
  - `StockRow { product; size; onHand; reserved }`
  - `OrderStatus = "pending" | "confirmed" | "shipped" | "canceled"`
  - `OrderRow { id; customer; status; totalCents; createdAt }`
  - `OrderLineRow { order; product; size; quantity; unitCents }`
  - `OutboxRow { id: EventId; type; payload: string; createdAt; publishedAt: number | null }`
  - `ProcessedEventRow { consumer: string; event: EventId; processedAt }`
  - `IdempotencyRow { key; status: "in-progress" | "done"; response: string | null; createdAt }`
  - `OrderSummaryRow { order; customer; status; totalCents; itemCount; payment: "none" | "authorized" | "captured" | "refunded"; shipment: "none" | "shipped"; updatedAt }`
- Requests:
  - `LineItem { product; size; quantity; unitCents }`
  - `OrderRequest { customer; items: { product; size; quantity }[] }`
  - `RequestContext { correlationId; idempotencyKey?: IdempotencyKey }`
  - `PlaceOrderResult = { status: "received"; order: OrderId; totalCents } | { status: "rejected"; reason: string }`
- Events: `EventMeta { id: EventId; at: number; correlationId }` and
  `ShopEvent = EventMeta & (...)`. The union is discriminated on `type`, with exactly these
  members:
  - `OrderPlaced {order, customer, items: LineItem[], totalCents}`
  - `StockReserved {order}`
  - `StockReservationFailed {order, reason}`
  - `StockReleased {order}`
  - `PaymentAuthorized {order, payment, amountCents}`
  - `PaymentFailed {order, reason}`
  - `PaymentCaptured {order, payment, amountCents}`
  - `PaymentVoided {order, payment}`
  - `RefundIssued {order, payment, amountCents}`
  - `ShipmentBooked {order, shipment}`
  - `ShipmentCanceled {order, shipment}`
  - `OrderShipped {order, shipment}`: the video's "parcel shipped"
  - `OrderConfirmed {order}`
  - `OrderCanceled {order, reason}`
  - `PriceChanged {product, oldCents, newCents}`
- Ports:
  - `PlaceOrder { placeOrder(req: OrderRequest, ctx: RequestContext): Promise<PlaceOrderResult> }`
  - `OrderRepository { save(order: OrderRow, lines: OrderLineRow[]): Promise<void>; get(id: OrderId): Promise<{ order: OrderRow; lines: OrderLineRow[] } | null> }`
  - `CatalogPort { product(id: ProductId): Promise<ProductRow | null> }`
  - `InventoryPort { available(product: ProductId, size: number): Promise<number>; reserve(order: OrderId, items: LineItem[]): Promise<boolean>; release(order: OrderId): Promise<void> }`
  - `PaymentRequest { order; customer; amountCents; idempotencyKey }`
  - `PaymentResult = { status: "authorized"; payment: PaymentId } | { status: "declined"; reason: string }`
  - `PaymentPort { authorize(r: PaymentRequest): Promise<PaymentResult>; capture(p: PaymentId, key: IdempotencyKey): Promise<void>; voidAuthorization(p: PaymentId, key: IdempotencyKey): Promise<void>; refund(p: PaymentId, amountCents: Cents, key: IdempotencyKey): Promise<void> }`
  - `ShippingPort { bookDelivery(order: OrderId, items: LineItem[], key: IdempotencyKey): Promise<ShipmentId>; cancelDelivery(s: ShipmentId, key: IdempotencyKey): Promise<void> }`
  - `EmailTemplate = "order-received" | "order-confirmed" | "order-shipped" | "order-canceled"`
  - `NotificationPort { send(to: CustomerId, template: EmailTemplate, order: OrderId): Promise<void> }`
  - `RecommendationPort { forCustomer(c: CustomerId): Promise<ProductId[]> }`
  - `LoyaltyPort { addPoints(c: CustomerId, order: OrderId, points: number): Promise<void> }`
  - `Publisher { publish(e: ShopEvent): Promise<void> }`

`shop.ts`
- `SHOP_NAME = "SHOP_NAME_TBD"`
- `CURRENCY = "USD"` (the video prices in dollars)
- `PRODUCTS: readonly ProductRow[]`: 12 shoes, `p01`–`p12`, sizes from 38–46. **`p07` "Trail
  runner" costs 9000** (the 90 → 70 product).
- `STOCK: readonly StockRow[]`: every product × size; stock 0–25, `reserved: 0`. **`p03` size 42
  has `onHand: 3`.**
- `CUSTOMERS: readonly { id: CustomerId; name: string; email: string; card: string }[]`:
  `c01`–`c05`, emails at `example.com`. **`c05`'s card is `"card_declines"`.**
- `VIDEO_NUMBERS`, `as const`:
  ```
  { hotClientPerMinute: 3000, limitPerMinute: 100, bucketSize: 20, gatewayCopies: 5,
    saleOrders: 10000, saleMinutes: 5, reservationsPerMinute: 1000, inventoryWorkers: 5,
    maxDeliveries: 5, normalPaymentMs: 300, slowPaymentMs: 30000, threads: 200,
    checkoutsPerSecond: 20, timeoutMs: 2000, paymentBudgetMs: 10000, retryAttempts: 3,
    breakerWindow: 20, breakerOpenMs: 30000, slowRecommendationsMs: 1800,
    peakCheckoutsPerSecond: 100, recommendationsPool: 20, oldPriceCents: 9000,
    newPriceCents: 7000, secondAdminPriceCents: 6500, productTtlMs: 3600000,
    callsPerClickAllLayersRetry: 27 }
  ```
  These are the values checked against the video in Task 2 (`docs/course/video-map.md` §3).

`world.ts`. Each class takes `(sim: Sim, link: Link = { latencyMs: 20 })`, and every operation
goes through `call(sim, link, …)`.
- `PaymentCompany implements PaymentPort`
  - A repeated `authorize`, `capture`, `voidAuthorization` or `refund` with the same idempotency key returns
    the saved result and does nothing new.
  - `card_declines` is declined.
  - Counters: `charges(order): number`, `captures(order)`, `refunds(order)`.
- `Warehouse implements ShippingPort`: `deliveries(order): number` counts deliveries booked and
  not canceled. With the same key, there is one booking, and canceling twice cancels once.
- `EmailSender implements NotificationPort`: `readonly sent: { to; template; order; at }[]`
- `RecommendationService implements RecommendationPort`
- `Broker`
  - `constructor(sim: Sim, latencyMs = 5)`
  - `publish(topic: string, e: ShopEvent): void`
  - `subscribe(topic: string, handler: (e: ShopEvent) => void | Promise<void>): void`
  - `readonly published: number`
  - It delivers each message once to each subscriber. **No acknowledgements, retries or
    dead-letter queue.** If a handler throws, the error is counted in `handlerErrors` and the
    message is dropped.

- [ ] **Step 1: Write the failing tests**

```ts
// section "kernel", continued
assert.equal(PRODUCTS.length, 12); assert.equal(PRODUCTS.find((p) => p.id === "p07")?.priceCents, 9000);
assert.ok(STOCK.every((r) => r.reserved === 0)); assert.equal(CUSTOMERS.find((c) => c.id === "c05")?.card, "card_declines");
// with a Sim running: the same idempotency key → one charge, the same payment id
const pay = new PaymentCompany(sim); const req = { order: "o1", customer: "c01", amountCents: 9000, idempotencyKey: "k1" };
const [x, y] = [await pay.authorize(req), await pay.authorize(req)];
assert.deepEqual(x, y); assert.equal(pay.charges("o1"), 1);
assert.equal((await pay.authorize({ ...req, customer: "c05", idempotencyKey: "k2", order: "o2" })).status, "declined");
// broker: fan-out to every subscriber; a throwing handler drops only its own copy
const br = new Broker(sim); const seen: string[] = [];
br.subscribe("orders", () => { seen.push("email"); }); br.subscribe("orders", () => { throw new Error("x"); }); br.subscribe("orders", () => { seen.push("warehouse"); });
br.publish("orders", anOrderPlaced); /* run sim */ assert.deepEqual(seen.sort(), ["email", "warehouse"]); assert.equal(br.handlerErrors, 1);
```

- [ ] **Step 2: Run to see it fail**

Run: `cd code && node 103-course-one-application/test103.ts`
Expected: FAIL, missing exports.

- [ ] **Step 3: Implement the three files to the interfaces above**

- [ ] **Step 4: Run the tests and type-check**

Run: `cd code && node 103-course-one-application/test103.ts && npx tsc -p .`
Expected: PASS.

- [ ] **Step 5: Write `docs/course/mapping.md`**

  Sections:
  1. **"Video ↔ our shop"**: the video's shop, products, services, events and screens, each next
     to our name and file (from the interfaces above).
  2. **"The 28 steps"**: the spec's §6 table, with Task 2's corrected times, plus two more
     columns: test section and run command (`cd projects/system-design/code && sh check.sh 10N`).
  3. **"Seed data"**: a short summary of `shop.ts`.
  4. **"Renaming the shop"**: change `SHOP_NAME`, then
     `grep -rn SHOP_NAME_TBD src/chapters code docs`.

- [ ] **Step 6: Commit**

```bash
git add code/103-course-one-application docs/course/mapping.md
git commit -m "Course kernel: contract, seed data and simulated outside world; video-to-shop mapping"
```

---

### Task 5: Chapter 103 code: steps 1–2 (hexagonal, ports and adapters)

**Files:**
- Create in `code/103-course-one-application/`: `order-core.ts`, `s01-hexagonal.ts`,
  `s02-ports-adapters.ts`
- Test: `test103.ts` (sections `s01`, `s02`)

**Interfaces:**
- Consumes: `contract.ts`, `shop.ts` (Task 4).
- Produces (104–107 may copy `order-core.ts` unchanged):
  - **`order-core.ts`**:
    - `class OrderCore implements PlaceOrder`, constructed with
      `{ orders: OrderRepository; catalog: CatalogPort; inventory: InventoryPort; clock: () => number; newOrderId: () => OrderId }`.
    - Rules, which reject with `{ status: "rejected", reason }`:
      - at least 1 item
      - quantity 1–10 per line
      - the size is one the product is offered in
      - enough available stock
    - The total is the sum of quantity × price at the time of ordering.
    - It saves the order with status `"pending"`.
    - **It imports only `./contract.ts`.**
  - **`s01-hexagonal.ts`**:
    - `tangledPlaceOrder(db: DatabaseSync, httpBody: string): { status: number; body: string }`:
      the simple version, with the same rules mixed with SQL and HTTP parsing.
    - `importsOf(file: string): string[]`: reads a file's `import … from "x"` specifiers.
  - **`s02-ports-adapters.ts`**:
    - `InMemoryOrders implements OrderRepository`
    - `SqliteOrders implements OrderRepository` (`constructor(db: DatabaseSync)` creates its own
      tables)
    - `SeedCatalog implements CatalogPort` and `SeedInventory implements InventoryPort`, both from
      `shop.ts`
    - `restAdapter(app: PlaceOrder): (req: { method: string; path: string; headers: Record<string,string>; body: string }) => Promise<{ status: number; body: string }>`
    - `graphqlAdapter(app: PlaceOrder): (query: string, variables: Record<string, unknown>) => Promise<{ data?: unknown; errors?: string[] }>`.
      It accepts only `mutation PlaceOrder($input: OrderInput!)`.

- [ ] **Step 1: Write the failing tests**
  - **s01, break:** `tangledPlaceOrder(new DatabaseSync(":memory:"), '{"customer":"c01","items":[]}')`
    throws `/no such table/`. The empty-order rule cannot even be reached without the database
    schema. Print `s01 tangled: rule unreachable without database`.
  - **s01, fix:** `OrderCore` with `InMemoryOrders`, `SeedCatalog` and `SeedInventory` rejects
    `{items: []}` with the reason "an order needs at least one item".
    `importsOf("order-core.ts")` deep-equals `["./contract.ts"]`, while
    `importsOf("s01-hexagonal.ts")` includes `"node:sqlite"`.
  - **s02:** one repository contract function runs against both `InMemoryOrders` and
    `SqliteOrders(new DatabaseSync(":memory:"))`. It checks that `save` then `get` round-trips,
    and that `get` of an unknown id returns `null`. Both pass.
  - **s02:** the same request through `restAdapter` and `graphqlAdapter` produces an equal
    `totalCents`. REST returns 201; GraphQL returns `data.placeOrder.status === "received"`.
  - **s02, cost:** print `s02 lines: core N, adapters M`, counted from the files. The chapter
    quotes it as the extra code.

- [ ] **Step 2: Run to see it fail.** Run `cd code && node 103-course-one-application/test103.ts`.
  Expected: FAIL.
- [ ] **Step 3: Implement the three files to the interfaces above.**
- [ ] **Step 4: Run until PASS; `npx tsc -p .` silent.**
- [ ] **Step 5: Commit:** `git commit -am "Course 103: hexagonal order core, ports and two kinds of adapter"`
  (add the new files first).

---

### Task 6: Chapter 103 code: steps 3–4 (modular monolith, splitting a module)

**Files:**
- Create in `code/103-course-one-application/`: `s03-modular-monolith.ts`, `s04-split-a-module.ts`
- Test: `test103.ts` (sections `s03`, `s04`)

**Interfaces:**
- **`s03-modular-monolith.ts`**:
  - `type ModuleName = "catalog" | "inventory" | "orders" | "payments" | "shipping" | "notifications"`
  - `interface Module { name: ModuleName; tables: string[]; sql: string[] }`. Table names are
    prefixed with the module name, for example `inventory_stock`.
  - `createBallOfMud(db: DatabaseSync): { placeOrder(req: OrderRequest): Promise<PlaceOrderResult>; modules: Module[] }`.
    Its orders code updates `inventory_stock` directly.
  - `createModularMonolith(db: DatabaseSync, payments: PaymentPort): { placeOrder(…); modules: Module[] }`.
    Modules call each other's functions, and the whole order runs in one `BEGIN … COMMIT`.
  - `checkBorders(modules: Module[]): string[]` returns violations as `"orders → inventory_stock"`.
- **`s04-split-a-module.ts`**:
  - `runSplit(opts: { seed: number; orders: number; link: Link }): Promise<{ saved: number; rejected: number; stuck: number; reservedWithoutOrder: number }>`.
    Inventory becomes a remote service called through `call`, there is still no timeout, and
    orders are saved locally after the reservation reply.
  - `runMonolith(opts: { seed: number; orders: number }): Promise<{ same shape }>`

- [ ] **Step 1: Write the failing tests**
  - **s03, break:** `checkBorders(createBallOfMud(db).modules)` includes
    `"orders → inventory_stock"`.
  - **s03, fix:** `checkBorders(createModularMonolith(db, pay).modules)` deep-equals `[]`.
  - **s03, one transaction:** a `c05` order (the declined card) leaves the sum of `reserved`
    unchanged and adds 0 order rows.
  - **s04, simple:** `runMonolith({seed: 4, orders: 1000})` gives `stuck === 0` and
    `reservedWithoutOrder === 0`.
  - **s04, break:** `runSplit({seed: 4, orders: 1000, link: {latencyMs: 20, lostReply: 0.02, unavailable: 0.01}})`
    gives `stuck > 0`, `reservedWithoutOrder > 0` and `rejected > 0`. Print the three numbers
    as `s04 split: …`.

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement both files.**
- [ ] **Step 4: Verify everything for folder 103:**

```bash
cd code && sh check.sh 103
node 103-course-one-application/test103.ts > "$SCRATCH/a.txt" 2>/dev/null; node 103-course-one-application/test103.ts > "$SCRATCH/b.txt" 2>/dev/null; diff "$SCRATCH/a.txt" "$SCRATCH/b.txt" && echo same
# then the stray-file check from the top of this plan
```
Expected: `types ok`, PASS, `same`, and no stray files.
- [ ] **Step 5: Commit:** `git commit -m "Course 103: modular monolith and what splitting a module costs"`

---

### Task 7: Chapter 103 prose, figures, and outline

**Files:**
- Modify: `src/outline.json`. Add the part after `ai-systems`:
  - `id: "course"`
  - `title: "One shop, step by step"`
  - the blurb from spec §5.1
  - all six chapters with titles and summaries
  - The planned chapters show as "soon" until their files exist.
- Create: `src/chapters/course-one-application.html`
- Modify: `figures.plan.json` (key `course-one-application`)

- [ ] **Step 1: Write the chapter**
  - **The meta header:** `description`, `lede`, and `"updated": "2026-12-04"`.
  - **The opening** credits the video with a link and says how to use the track: read a step, then
    run `sh check.sh 103`.
  - **An intro section, `<h2 id="place-order">`:** what pressing "Place Order" hides, the three
    failure modes, and the definitions of system design and architecture pattern. It links to
    `<x-ch to="journey-of-a-request">` and `<x-ch to="what-is-system-design">`.
  - **Steps 1–4**, each in the eight-part shape from Global Constraints, with code excerpts from
    the step files as `<pre data-lang="ts" data-title="s01-hexagonal.ts: …">`. "How it breaks"
    quotes the `s0N` lines of the test output.
  - **At least one figure.** A playable figure of the order request crossing the adapter → port →
    core → port → adapter is a good fit. It needs `<title>` and `<desc>`, and its steps use
    `<ol class="steps">`.
  - **A closing "What this module cost us" list**, a run-it block, and 3–5 `<details>` self-check
    questions in the same markup as `src/chapters/resilience-patterns.html`.
  - Each step is 500–1,000 words.
- [ ] **Step 2: Add the figure ids to `figures.plan.json`.**
- [ ] **Step 3: Check the prose and terms:**
  - `python3 tools/prose.py course-one-application` prints no problem lines.
  - For each `<dfn>` in the new chapter, `grep -l "<dfn>TERM</dfn>" src/chapters/*.html` lists
    only this chapter.
- [ ] **Step 4: Check that every quoted number is in the test output.** For each number in an
  "In the test" sentence, `grep` the saved test output from Task 6 and find it. (Review Focus 5.)
- [ ] **Step 5: Build:** `node build.mjs --strict`. Expected: exit 0, and chapter 103 appears
  under Part XIII.
- [ ] **Step 6: Commit:** `git commit -m "Course 103: Inside one application"`, including
  `outline.json` and `figures.plan.json`.

---

### Task 8: Owner checkpoint (stop)

- [ ] **Step 1: Hand over to the owner**
  - `dist/course-one-application.html`, opened in the built-in browser.
  - `code/103-course-one-application/`.
  - The output of `sh check.sh 103` and of `node build.mjs --strict`.
  - `docs/course/video-map.md` and `docs/course/mapping.md`.
- [ ] **Step 2: Wait.** Make any changes the owner asks for in 103 and the kernel, re-run Task
  7's checks, and commit. **Do not start Task 9 until the owner approves 103.**

---

### Task 9: HY4 Flash smoke test and drafting briefs

**Files:**
- Create: `docs/course/briefs/brief-104.md` … `brief-107.md`

- [ ] **Step 1: Smoke test**

Run: `opencode run -m 'opencode/hy4-flash-free#high' --title course-smoke "Reply with exactly: OK"`
Expected: output contains `OK`.
If it errors, the variant is rejected, or the model is unavailable: **stop and ask the owner.**
Do not switch models.

- [ ] **Step 2: Write the four briefs.** Each brief contains, in order:
  1. **Role:** "You are drafting one chapter and its code for the System Design Fieldbook. Read
     these files first."
  2. **Files to read first:** the spec path, this plan's task for the chapter (copied in full),
     the chapter's rows of `docs/course/video-map.md`, `src/chapters/course-one-application.html`
     and `code/103-course-one-application/` as the example.
  3. **Rules:**
     - All of this plan's Global Constraints, copied in.
     - "You may create or edit only `src/chapters/<slug>.html` and `code/10N-<slug>/`."
     - "Copy the five kernel files from `code/103-course-one-application/` unchanged; never edit
       them."
     - "You may copy `order-core.ts` unchanged."
  4. **Commands to run before finishing:** `cd code && npm ci && sh check.sh 10N`,
     `node build.mjs`, and `python3 tools/prose.py <slug>`.
  5. **Final report format:**
     - the figure ids and their kinds
     - the full test output
     - the prose.py output
     - any deviation from the plan, with the reason
- [ ] **Step 3: Commit:** `git commit -m "Course track: drafting briefs for chapters 104–107"`

---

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
| `s08-sync-chain.ts` | `placeOrderSyncChain(sim, deps)` calling inventory → email → shipping and waiting for each | email `unavailable: 1` → the order fails; latency = the sum of the three | (the fix comes in s09) |
| `s09-pubsub.ts` | `placeOrderPublish(sim, broker, deps)`; subscribers for email, warehouse, loyalty | — | email down → the order is still `"received"`; adding a 4th subscriber leaves the order code's publish count at 1; right after placing, the warehouse has not reserved yet (state `"received"`, never `"reserved"`), which is the eventual-consistency line the chapter quotes |
| `s10-call-or-event.ts` | `decide(q: { needAnswerToContinue: boolean; couldWaitAnHour: boolean; failureShouldFailCaller: boolean; manyReactors: boolean }): "call" \| "event"`; `SHOP_DEPENDENCIES` | — | price, stock and card hold → `"call"`; email, packing and loyalty points → `"event"` |

**Task 11: 105 `course-messages-arrive`, steps 11–16** (uses `node:sqlite`)

| File | Exports | Break | Fix |
|---|---|---|---|
| `s11-dual-write.ts` | `placeOrderDualWrite(db, broker, req, order: "db-first" \| "publish-first" \| "memory-retry", crashAt?: "between")` | db-first + crash → order row 1, events 0; publish-first + crash → event 1, order row 0 (an email for an unsaved order); memory-retry + crash → events 0 | (the fix comes in s12) |
| `s12-outbox.ts` | `placeOrderWithOutbox(db, req, ctx)`; `relay(db, broker, batchSize)`; `oldestUnsentAgeMs(db, nowMs)`; `deletePublishedBefore(db, ms)` | — | crash after commit → after `relay`, events 1; crash inside the transaction → order 0 and outbox 0; crash after publish, before marking sent → the event is published 2 times (the at-least-once cost); relay stopped for 60 s → `oldestUnsentAgeMs` ≥ 60000 |
| `s13-load-leveling.ts` | `sale(mode: "direct" \| "queue", seed)` → `{ rejected, processed, peakDepth, drainedAtMs }` | direct: 10,000 orders over 5 min against 1,000 reservations/min → `rejected` ≈ 5,000 (print it) | queue: `rejected` 0, `processed` 10,000, `drainedAtMs` ≈ 600000, `peakDepth` printed; a consumer down for 2 min does not change the producer's accepted count |
| `s14-competing-consumers.ts` | `class WorkQueue { send(m, groupKey?); receive(visibilityMs); ack(id) }`; `drain(workers, opts)` | 1 worker → drain time T1; a worker crashing mid-message without an ack loses nothing; 5 workers given `OrderPlaced` then `OrderCanceled` for the same order → the release runs before the reserve in some orders (inversions > 0); a slow worker past its visibility timeout → a duplicate is processed | 5 workers → drain time < T1 / 4; grouping by `groupKey` = order → 0 inversions; autoscaling by depth never goes over `maxWorkers` |
| `s15-idempotency.ts` | `placeOrderIdempotent(db, core, req, key)`; `consumeOnce(db, consumer, event, handler)`; `consumeCheckThenInsert(...)` | a lost reply plus a client retry without a key → 2 orders and `PaymentCompany.charges` 2; check-then-insert with two interleaved deliveries → handled 2 times | with a key → 1 order, 1 charge, and the same response body returned; a retry while in progress → `"still-processing"`; a failed result is not stored, so a retry succeeds; keys older than 24 h are removed; the UNIQUE(consumer, event) row → handled 1 time |
| `s16-dlq.ts` | `consumeWithDlq(queue, handler, { maxDeliveries: 5 })`; `replay(dlq, queue, opts)`; `DLQ_RETENTION_DAYS`, `PROCESSED_ID_RETENTION_DAYS` | a poison message (unknown product `p99`) with unlimited redelivery → the messages behind it are delayed, with delay printed | after 5 deliveries it is moved to the DLQ with its error and attempt count, and the others are processed; an error marked non-retryable (the broken product ID) goes to the DLQ on the first failure, while a timeout is retried; `dlqDepth > 0` raises an alert; after fixing the data, replay processes it; `PROCESSED_ID_RETENTION_DAYS > DLQ_RETENTION_DAYS`; replaying when a newer event for the same order was already processed is flagged, not applied |

**Task 12: 106 `course-when-services-fail`, steps 17–22**

| File | Exports | Break | Fix |
|---|---|---|---|
| `s17-timeouts.ts` | `checkout(mode: "no-timeout" \| "timeout" \| "deadline", seed)` → `{ orderHistoryServed, checkoutsFailed, threadsBusyAt10s, chargedButTimedOut }` | payment normally 300 ms, now 30,000 ms; 200 threads; 20 checkouts/s plus 10 order-history views/s → `threadsBusyAt10s` 200, and order history fails even though it never calls payment | 2,000 ms timeout → threads are freed and order history is served; a deadline passed downstream makes the callee skip work when the remaining budget is under its cost; `chargedButTimedOut > 0` (a timed-out call may have succeeded) |
| `s18-retries.ts` | `outage(strategy: "immediate" \| "backoff" \| "backoff-jitter", seed)` → `{ peakCallsPerSec }`; `shouldRetry(e): boolean`; `callsPerClick(layers: number, attemptsPerLayer: number, owner: "every-layer" \| "one-layer"): number` | immediate retries peak > backoff-jitter's peak × 3 | `shouldRetry` is true for 503, 429 and timeouts and false for 400 and declines; 429 waits `retryAfterMs`; `callsPerClick(3, 3, "every-layer") === 27` and `"one-layer" === 3`; retries with the same key → `charges === 1`; `PAYMENT_POLICY` (2 s per attempt, 3 attempts, jittered waits up to 1 s then 2 s) has a worst case of 9,000 ms, within the 10,000 ms budget |
| `s19-breaker.ts` | `class CircuitBreaker({ failureRate: 0.5, window: 20, minCalls: 20, openMs: 30000, halfOpenProbes: 3 })`, states `"closed" \| "open" \| "half-open"`; `class BreakerOpen extends Error` | payment down for 10 minutes without a breaker → each checkout spends the full 9 s retry policy, then fails | more than half of the last 20 calls failed → open; open → fails in 0 ms of virtual time; after 30 s: half-open; a successful trial → closed; one failed trial → open again; declined cards never trip it; 2 failures in 3 calls (< minCalls) do not trip it; open throws `BreakerOpen` (so a fallback is needed) |
| `s20-bulkheads.ts` | `page(mode: "shared-pool" \| "bulkheads", seed)` → `{ paymentWaitsP99Ms, recsRejected, breakerState }` | at the 100 checkouts/s evening peak, recommendations at 1,800 ms (< the 2,000 ms timeout) hold about 180 of the shared 200 threads, so payment and inventory wait; `breakerState` stays `"closed"` | a recommendations pool of 20 with `maxWaitMs: 50` → recommendations rejected > 0, and payment's p99 wait stays near its own latency |
| `s21-fallbacks.ts` | `DEPENDENCY_CLASS: Record<"payment" \| "recommendations" \| "stock", "essential" \| "optional" \| "replaceable">`; `productPage(...)`; `fallbackCounts` | — | recommendations down → the page is served with `[]`, `fallbackCounts.recommendations === 1`; stock down → the last good value with `stale: true`; payment down → the order is `"rejected"` and never `"confirmed"` |
| `s22-observability.ts` | `class Telemetry { count(name, labels); log(level, msg, fields & { correlationId }); span(name, correlationId, fn) }`; `SIGNALS`, exactly `["gateway_429_total", "outbox_oldest_unsent_age_ms", "queue_depth", "queue_oldest_message_age_ms", "dlq_depth", "duplicates_rejected_total", "timeouts_total", "first_attempts_total", "retries_total", "breaker_state", "bulkhead_rejections_total", "fallbacks_total"]` (the brief's step 22 list); `ALERTS`, the subset that pages someone (customer-facing or lost work) | without propagation, one order's logs carry several ids (or none) | one order through gateway → outbox → broker → worker: every log line has the same `correlationId`; the trace has spans from ≥ 4 components; `SIGNALS.length === 12`; `ALERTS` includes `outbox_oldest_unsent_age_ms` and `dlq_depth` |

**Task 13: 107 `course-data-across-services`, steps 23–27** (uses `node:sqlite`; each service
in the saga has its own `:memory:` database)

| File | Exports | Break | Fix |
|---|---|---|---|
| `s23-cache-aside.ts` | `class CacheAside(db, ttlMs) { getProduct(id) }`, key `product:<id>`; `hitRate()` | no cache: 10,000 page views → 10,000 database reads; caching a per-customer response under a shared key → c02 sees c01's data; cached stock says 3 while the database says 0 | cache-aside → database reads ≤ 12, hit rate printed; the key includes the customer (or the response is not cached) → no leak; checkout reads stock from the database |
| `s24-invalidation.ts` | `updatePrice(db, cache, id, cents, mode: "update-cache" \| "delete-key")`; `stampede(mode: "none" \| "coalesce", readers: 500)`; `expiryHistogram(ttlMs, jitter: boolean)` | p07 goes 9000 → 7000 and the cache serves 9000 until the TTL; two admins setting 7000 then 6500 with "update-cache", cache writes landing in the wrong order → cache 7000 with the database at 6500; a nightly import bypassing invalidation → stale for the full TTL; stampede without coalescing → 500 database reads | "delete-key" → the next read is 7000, and the two admins end with the cache refilled at 6500; coalescing → 1 database read; jitter → maximum expiries in one second lower than without; the checkout price reads 7000 from the database |
| `s25-saga.ts` | `runSaga(scenario: "ok" \| "capture-fails" \| "booking-fails", opts: { captureEarly?: boolean })` → `{ history: string[]; finalStatus; stockDelta; captures; refunds }`; `stuckSagas(nowMs, olderThanMs)`. The card hold happened at checkout (step 10). The saga in the video's order is pending → reserve → book delivery → capture → confirmed. | with `captureEarly` (capture before booking) and the booking fails → `captures 1, refunds 1`, both in the history | capture last, the capture fails → history `[pending, reserve, book-delivery, capture-failed, cancel-delivery, release, cancel]`, `stockDelta 0`, `captures 0`; capture last, the booking fails → `captures 0, refunds 0`; "ok" → status `"confirmed"`; a compensation run twice → stock released once; a saga with no progress for 30 min is listed by `stuckSagas`; the order status names the current step |
| `s26-choreo-orch.ts` | `runChoreography(scenario)`; `runOrchestration(scenario)`; `flowLocations(): { choreography: number; orchestration: number }`; `findCycles(subscriptions): string[][]` | choreography uses the video's events (`OrderPlaced` → `StockReserved` → `ShipmentBooked` → `PaymentCaptured`, and `PaymentFailed` on failure); `flowLocations().choreography === 4`; a miswired subscription graph → `findCycles` not empty | both styles reach the same final state for "ok" and "capture-fails"; `flowLocations().orchestration === 1` |
| `s27-cqrs.ts` | `myOrdersFanOut(services, customer)` → `{ rows, calls }`; `project(db, e: ShopEvent)` keeping `order_summary`; `myOrdersReadModel(db, customer)`; `rebuild(db, events)`; `foldOrder(events): OrderStatus` | fan-out for 5 orders → `calls === 15`; right after placing, the read model lacks the new order | read model → 1 query; merging the app's own response shows it (read your own writes); `rebuild` gives rows equal to before; the read model lives in the same database as the write tables (CQRS without a second database); `foldOrder` equals the stored status |

---

### Task 14: Chapter 108 code: one order through every pattern, plus the drift check

**Files:**
- Create in `code/108-course-one-order/`:
  - the five kernel files, copied
  - `order-core.ts`, copied
  - the step files the walkthrough needs, copied unchanged from 103–107. List them in a comment
    at the top of `s28-one-order.ts`.
  - `s28-one-order.ts`
  - `test108.ts`
  - `figures.ts`

**Interfaces:**
- `runOneOrder(scenario: "ok" | "capture-fails", seed: number): Promise<Walkthrough>`, where
  `Walkthrough = { steps: { at: number; component: string; pattern: string; detail: string }[]; logs: { correlationId: string }[]; final: OrderSummaryRow; signals: Record<string, number> }`.
- The wiring, in the order of spec §6 step 28:
  1. gateway (auth, token bucket, correlation id)
  2. `OrderCore`
  3. synchronous price, stock and card-hold calls, with timeout, retry, breaker and bulkhead
  4. save `pending` plus the outbox row in one transaction
  5. relay → broker → `WorkQueue` → competing idempotent workers → DLQ
  6. the saga by choreography, with compensations
  7. a cache-aside product page with TTL jitter and coalescing
  8. projection to the read model
- `figures.ts` prints `JSON.stringify(walkthrough.steps)` for the playable figure.

- [ ] **Step 1: Write the failing tests**
  - `"ok"` → `final.status === "confirmed"`, `final.payment === "captured"`, and the read model
    has the order.
  - Every `logs[i].correlationId` is equal.
  - `new Set(steps.map((s) => s.pattern)).size >= 20`.
  - `"capture-fails"` → `final.status === "canceled"`, `final.payment !== "captured"`, and the
    customer's last email is `"order-canceled"`.
  - **Drift check (Review Focus 4):** for each kernel file, `readFileSync` of
    `../10N-*/<file>` for N in 103–108 gives equal contents. This is a file read, not an import.
    It fails with the file name and folder that differ.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement `s28-one-order.ts` and `figures.ts`.**
- [ ] **Step 4: Run `sh check.sh`** (all folders), then the determinism `diff` and the
  stray-file check for 108. Expected: PASS, `same`, no stray files.
- [ ] **Step 5: Commit:** `git commit -m "Course 108: one order through every pattern; kernel drift check"`

---

### Task 15: Chapter 108 prose and the course recap

**Files:**
- Create: `src/chapters/course-one-order.html`
- Modify: `figures.plan.json`

- [ ] **Step 1: Write the chapter**
  - **The walkthrough** follows `walkthrough.steps` in order. Each stage names its step, links to
    that step's section (`<x-ref to="course-…#step-NN-…">`), and states the problem it solved and
    the cost it added.
  - **The second scenario**, shipping fails, is told the same way.
  - **One playable figure** of the order's path, drawn from the `figures.ts` output, with kind
    `play`.
  - **The recap:**
    - which patterns a one-team shop would not need
    - why each pattern arrived
    - the closing rule: ask what problem a new pattern solves before asking how it works
  - Self-check questions.
- [ ] **Step 2: Check:** `prose.py` is clean, every quoted number is in the test output, and
  `node build.mjs --strict` passes.
- [ ] **Step 3: Commit:** `git commit -m "Course 108: one order through every pattern"`

---

### Task 16: Finish, full verification, and the cleanup proposal

**Files:**
- Modify: `code/README.md`. Add a "Course track (103–108)" note: the kernel rule, the drift
  check, `node:sqlite` in 105, 107 and 108, and the run commands.
- Optional: one line about Part XIII in `src/pages/about.html`.
- Create: `docs/course/cleanup-proposal.md`

- [ ] **Step 1: Run the full verification**

```bash
cd projects/system-design/code && sh check.sh
cd .. && node build.mjs --strict
python3 tools/prose.py course-one-application course-reaching-services course-messages-arrive course-when-services-fail course-data-across-services course-one-order
cd /Users/kayumuzzaman/Projects/0i && make test
grep -rn "CXB" projects/system-design/src/chapters/course-* projects/system-design/code/10[3-8]-* ; echo "CXB mentions above must be none (or only video attribution)"
grep -rln SHOP_NAME_TBD projects/system-design
```
Expected:
- every command exits 0
- prose.py prints no problem lines
- no "CXB" in our shop's code or prose
- the `SHOP_NAME_TBD` list is exactly the rename surface
- If `tools/check.py` and Playwright are installed, also run
  `python3 tools/check.py course-one-application … course-one-order`.

- [ ] **Step 2: Write `docs/course/cleanup-proposal.md`.** It is an itemized list of each file or
  folder with the reason it looks unneeded, for example `VIDEO_STUDY_BRIEF.md` once it is
  superseded, `_worktrees/` leftovers, and the tools' references to the missing `DESIGN.md`.
  **Do not delete or move anything.**
- [ ] **Step 3: Commit:** `git commit -m "Course track: README notes and cleanup proposal"`
- [ ] **Step 4: Report to the owner**
  - the results
  - the `SHOP_NAME_TBD` rename list (the owner picks the name)
  - the cleanup proposal (it needs the owner's itemized approval)
  - "merge `course-track` into `main`?". This waits for the owner. Do not merge or push.
