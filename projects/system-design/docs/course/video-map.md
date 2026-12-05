# Timestamp map: the video, step by step

- **Video:** "System Design Architecture Patterns Full Course in 2 Hours [FREE]", Cloud X Berry,
  <https://www.youtube.com/watch?v=TnoW2ZrzUWI>, 2:05:39, published 2026-11-13.
- **Checked:** 2026-12-04, against the description's chapter list and the YouTube transcript
  (978 segments, 0:00 to 2:05:34). The transcript is not retained here, so its full contents cannot
  be independently audited from this repository.
- **How to link a moment:** `https://www.youtube.com/watch?v=TnoW2ZrzUWI&t=<seconds>s`
- **Wording:** every summary below is in our own words. The repo holds no transcript text.
- **The video's shop:** it calls its shop "CXB Shop". We never use that name for our shop (see
  `mapping.md`).

## 1. Chapter list from the video description

| Time | Seconds | Video chapter |
|---|---|---|
| 0:00 | 0 | Introduction: what happens after you press Place Order |
| 4:27 | 267 | Module 1: How the application is built |
| 5:22 | 322 | Hexagonal architecture |
| 9:01 | 541 | Ports and adapters |
| 13:04 | 784 | The modular monolith |
| 16:34 | 994 | Microservices and when they are worth it |
| 19:48 | 1188 | Module 1 recap |
| 21:26 | 1286 | Module 2: How services are reached and how they talk |
| 22:33 | 1353 | API gateway |
| 26:32 | 1592 | API aggregation and Backend for Frontend (BFF) |
| 30:18 | 1818 | Rate limiting and the token bucket |
| 34:06 | 2046 | Synchronous calls vs event-driven communication |
| 37:53 | 2273 | Publish and subscribe (Pub/Sub) |
| 41:38 | 2498 | Choosing between a call and an event |
| 45:19 | 2719 | Module 2 recap |
| 47:34 | 2854 | Module 3: Making messages arrive safely |
| 48:31 | 2911 | The dual-write problem |
| 52:03 | 3123 | Transactional outbox |
| 55:47 | 3347 | Queue-based load leveling |
| 59:12 | 3552 | Competing consumers |
| 1:03:09 | 3789 | Idempotency and idempotency keys |
| 1:07:15 | 4035 | Poison messages and dead letter queues |
| 1:11:00 | 4260 | Module 3 recap |
| 1:13:14 | 4394 | Module 4: When a service stops answering |
| 1:14:10 | 4450 | Timeouts |
| 1:17:44 | 4664 | Retries, backoff and jitter |
| 1:21:45 | 4905 | Circuit breaker |
| 1:25:13 | 5113 | Bulkheads |
| 1:28:38 | 5318 | Graceful degradation and fallbacks |
| 1:32:06 | 5526 | Observability, correlation IDs and tracing |
| 1:35:53 | 5753 | Module 4 recap |
| 1:38:07 | 5887 | Module 5: Data across many services |
| 1:39:10 | 5950 | Caching and cache-aside |
| 1:42:39 | 6159 | Cache invalidation, TTL and stampedes |
| 1:46:42 | 6402 | Distributed transactions and the saga pattern |
| 1:50:39 | 6639 | Saga choreography vs orchestration |
| 1:54:25 | 6865 | CQRS and event sourcing |
| 1:58:20 | 7100 | One order through every pattern |
| 2:02:20 | 7340 | Module 5 recap |
| 2:04:35 | 7475 | Course recap and what to do next |
| 2:05:39 | 7539 | (end) |

## 2. Step table

"Our section" is where the step lives in Part XIII. Each chapter ends with a module summary
(`#costs`) that covers the video's module recap.

| Step | Start | End | In one line (our words) | Our section |
|---|---|---|---|---|
| Intro | 0:00 | 4:27 | One "Place Order" press hides a stock check, a card charge, saving, an email and a packing request, each on machines that can be slow or down; patterns arrive problem first, and each has a price | `course-one-application#place-order` |
| Module 1 opening | 4:27 | 5:22 | The shop is one app with one database; two questions: how to keep rules apart from tools, and how big the app should be | `course-one-application#place-order` |
| 1 Hexagonal architecture | 5:22 | 9:01 | Order rules mixed with SQL and web code are hard to move and hard to test; give the rules a core that technologies plug into | `course-one-application#step-01-hexagonal` |
| 2 Ports and adapters | 9:01 | 13:04 | The core names what it needs (output port) and what it offers (input port); adapters for Postgres, REST and GraphQL plug in; dependencies point inward | `course-one-application#step-02-ports-adapters` |
| 3 Modular monolith | 13:04 | 16:34 | Modules with borders and their own tables, one deploy, function calls and one transaction; scaling one module means scaling everything | `course-one-application#step-03-modular-monolith` |
| 4 Microservices, when worth it | 16:34 | 19:48 | Splitting gives independent deploys, scaling and security, but the network brings downtime, slowness, duplicates and partial success | `course-one-application#step-04-microservices` |
| Module 1 recap | 19:48 | 21:26 | Summary of steps 1–4 | `course-one-application#costs` |
| Module 2 opening | 21:26 | 22:33 | Services now; how requests get in and how services talk | `course-reaching-services` (opening) |
| 5 API gateway | 22:33 | 26:32 | Apps that know every service's address break when the inside changes; one entry point routes, authenticates and logs, but holds no business rules | `course-reaching-services#step-05-gateway` |
| 6 Aggregation and BFF | 26:32 | 30:18 | One page needs three services; the gateway gathers them in parallel with a time limit; a backend per client only when needs really differ | `course-reaching-services#step-06-aggregation-bff` |
| 7 Rate limiting, token bucket | 30:18 | 34:06 | One client at 3,000 a minute starves everyone; a per-client limit with 429 and Retry-After; a fixed window lets double through at the boundary, a token bucket does not | `course-reaching-services#step-07-rate-limiting` |
| 8 Sync calls vs events | 34:06 | 37:53 | Calling each service in turn and waiting couples everything; an email outage should not lose a sale | `course-reaching-services#step-08-sync-vs-events` |
| 9 Publish/subscribe | 37:53 | 41:38 | Publish `OrderPlaced` to a topic and let subscribers react; loose coupling and fan-out, but late data, duplicates, and events that never leave | `course-reaching-services#step-09-pubsub` |
| 10 Call or event | 41:38 | 45:19 | Ask whether the caller needs the answer to go on; three more tests: could it wait an hour, should its failure fail the caller, will others react | `course-reaching-services#step-10-call-or-event` |
| Module 2 recap | 45:19 | 47:34 | Summary of steps 5–10 | `course-reaching-services#costs` |
| Module 3 opening | 47:34 | 48:31 | Messages must survive crashes | `course-messages-arrive` (opening) |
| 11 Dual-write problem | 48:31 | 52:03 | Writing to the database and the broker as two steps can leave them disagreeing; swapping steps, retrying in memory and two-phase commit all fail | `course-messages-arrive#step-11-dual-write` |
| 12 Transactional outbox | 52:03 | 55:47 | Save the event as a row in the same transaction, and let a relay (polling or log tailing) publish it; at least once, so duplicates | `course-messages-arrive#step-12-outbox` |
| 13 Queue-based load leveling | 55:47 | 59:12 | A sale sends 10,000 orders in 5 minutes to a service that does 1,000 a minute; a queue spreads the spike out | `course-messages-arrive#step-13-load-leveling` |
| 14 Competing consumers | 59:12 | 1:03:09 | Several workers on one queue, each message to one worker, hidden while in progress, acknowledged when done; order, duplicates and poison messages follow | `course-messages-arrive#step-14-competing-consumers` |
| 15 Idempotency and keys | 1:03:09 | 1:07:15 | A retried request must not create a second order; keys for APIs, processed-ID rows with a unique constraint for consumers | `course-messages-arrive#step-15-idempotency` |
| 16 Poison messages and DLQ | 1:07:15 | 1:11:00 | Cap deliveries and move the message, with its error, to a dead-letter queue that a person reads, fixes and replays | `course-messages-arrive#step-16-dead-letter-queues` |
| Module 3 recap | 1:11:00 | 1:13:14 | Summary of steps 11–16 | `course-messages-arrive#costs` |
| Module 4 opening | 1:13:14 | 1:14:10 | What to do when a service answers slowly or not at all | `course-when-services-fail` (opening) |
| 17 Timeouts | 1:14:10 | 1:17:44 | A payment call that takes 30 seconds uses up all 200 threads and stops unrelated pages; limit every call, and know a timed-out call may have worked | `course-when-services-fail#step-17-timeouts` |
| 18 Retries, backoff, jitter | 1:17:44 | 1:21:45 | Immediate retries make a storm; back off, add jitter, cap, retry only safe calls and transient errors, and let one layer own retries | `course-when-services-fail#step-18-retries` |
| 19 Circuit breaker | 1:21:45 | 1:25:13 | Stop calling a service that keeps failing: closed, open, half-open; one per dependency; it still leaves an error to handle | `course-when-services-fail#step-19-circuit-breaker` |
| 20 Bulkheads | 1:25:13 | 1:28:38 | Slow but successful calls fill a shared pool; give each dependency its own limited share | `course-when-services-fail#step-20-bulkheads` |
| 21 Graceful degradation | 1:28:38 | 1:32:06 | Sort dependencies into essential, optional and replaceable, give each a fallback, and never pretend an essential call worked | `course-when-services-fail#step-21-degradation` |
| 22 Observability | 1:32:06 | 1:35:53 | One signal per pattern, alerts only on customer pain and lost work, and one correlation ID through everything | `course-when-services-fail#step-22-observability` |
| Module 4 recap | 1:35:53 | 1:38:07 | Summary of steps 17–22 | `course-when-services-fail#costs` |
| Module 5 opening | 1:38:07 | 1:39:10 | Data now lives in many services | `course-data-across-services` (opening) |
| 23 Cache-aside | 1:39:10 | 1:42:39 | The product page repeats the same query; check the cache first, fill it on a miss, watch the hit rate, and never cache what must be exact | `course-data-across-services#step-23-cache-aside` |
| 24 Invalidation, TTL, stampedes | 1:42:39 | 1:46:42 | The price drops 90 → 70 but the copy stays; update then delete, a TTL as the backstop, and protection against stampedes | `course-data-across-services#step-24-invalidation` |
| 25 Saga | 1:46:42 | 1:50:39 | One order spans four databases; a saga of local transactions with compensations recorded as new steps, the hardest step last | `course-data-across-services#step-25-saga` |
| 26 Choreography vs orchestration | 1:50:39 | 1:54:25 | Services react to events, or one orchestrator sends commands; start with events and add an orchestrator when the flow gets hard to follow | `course-data-across-services#step-26-choreography-orchestration` |
| 27 CQRS and event sourcing | 1:54:25 | 1:58:20 | "My orders" needs three services in another shape; a read model kept by a projection; neither a second database nor event sourcing is required | `course-data-across-services#step-27-cqrs` |
| 28 One order through every pattern | 1:58:20 | 2:02:20 | One tap on a phone, followed through every pattern in order; a small shop needs few of them | `course-one-order#step-28-one-order` |
| Module 5 recap | 2:02:20 | 2:04:35 | Summary of steps 23–27 | `course-data-across-services#costs` |
| Course recap | 2:04:35 | 2:05:39 | What you can now do, and what to do next: find one call with no timeout or one handler with no idempotency check, and fix it | `course-one-order#recap` |

## 3. Details the chapters should use

These are facts and numbers from the video, in our words. Use them so our steps meet the same
situations the video does.

**Intro and Module 1**
- Things that go wrong:
  - a double charge
  - an email for an order that was never saved
  - one slow part freezing the site
- Prerequisite: knowing roughly what an API and a database are.
- **Step 1:**
  - The database is Postgres.
  - The example rule is "you can't order something that's out of stock".
  - Other rules the core answers: can this customer order, is it available, what is the total,
    can the order still be canceled.
- **Step 2:**
  - Output port: an order repository with one operation, save order.
  - Input port: place order.
  - A controller is an input adapter that takes JSON.
  - Later the mobile team wants GraphQL, which becomes a second adapter.
  - The out-of-stock test uses an in-memory adapter and runs in milliseconds.
  - Cost: extra code. Only put ports at the boundaries you expect to change: the database,
    outside services such as payments, and anything you expect to replace.
- **Step 3:**
  - Modules: customers, products, inventory, orders, payments, notifications.
  - Each module owns its tables in one database.
  - The card charge and the email still leave the process.
  - Reasons to split later: orders need more servers, teams want separate releases, payments
    need tighter security.
- **Step 4:**
  - A network call can be down, take 10 s instead of milliseconds, or arrive twice.
  - It can also give partial success: the payment works, then the stock update fails, so the
    shop has charged for shoes it never reserved.
  - The rule: start with a modular monolith, and split one module only for a real reason.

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

## 4. Differences from the brief

All of these are small. There are 28 steps, in the same order, with the same module boundaries
and every headline number present. We followed the video, and work went on (plan Task 2, step 3).

| # | Brief said | Video says | What we did |
|---|---|---|---|
| 1 | Step 28 with "course recap (2:02:20)" | 2:02:20 is the **Module 5 recap**; the **course recap** starts at 2:04:35 | Map uses the video's times; the Module 5 recap is in 107's `#costs`, the course recap in 108's `#recap` |
| 2 | (no module recaps listed) | Recaps at 19:48, 45:19, 1:11:00, 1:35:53, 2:02:20 | Listed above; each maps to its chapter's `#costs` |
| 3 | Step 4 "Modular monolith vs microservices" | "Microservices and when they are worth it" | Same content; our heading can use either |
| 4 | Step 6 "one page needs orders + card + recommendations" | It is the **account page** | 104 uses the account page |
| 5 | Step 7 numbers not given | Limit 100/min, bucket 20, refill 100/min, 5 gateway copies | 104 uses these values (`VIDEO_NUMBERS`) |
| 6 | Step 14 workers not counted | 5 workers; the ordering example is `OrderCanceled` overtaking `OrderPlaced` | 105 uses 5 workers and that example |
| 7 | Step 16 caps deliveries | Non-retryable errors (broken ID) go to the DLQ on the first failure | 105 adds that case |
| 8 | Step 17 "200 threads" | 20 checkouts/s, normal 300 ms, the order history page starves, 10 s budget | 106 uses these |
| 9 | Step 19 breaker settings not given | More than half of the last 20 calls, a 30 s open wait, one failed trial reopens | 106 uses these |
| 10 | Step 20 "1.8 s < 2 s" | Plus a 100 checkouts/s peak (about 180 threads) and a recommendations pool of 20 | 106 uses these |
| 11 | Step 24 "price changes 90→70" | Dollars; the race example is two admins setting 70 and then 65 | Our currency is USD; 107 uses 7000 then 6500 for the race |
| 12 | Step 25 "capture money last" | The hold happens at checkout; the saga is reserve → **book delivery** → **capture**; the failure example is **the capture fails** | 107 and 108 use the "capture-fails" scenario; events include `ShipmentBooked` |
