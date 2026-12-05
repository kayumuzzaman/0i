# Mapping: the video's shop to our shop

This is a working document for Part XIII, "One shop, step by step" (chapters 103–108). It is not
published. Times are the ones checked against the video in [`video-map.md`](video-map.md).

**Data status:** The GitHub project data requested for a real-project mapping has not been supplied.
The tables and seed data below describe only the course's local shoe-shop simulation; they do not
claim to represent the external project. Replace this mapping when that input is available.

The course simulation has its own name, A'xoShop (chosen by the owner on 2026-12-04), and never
uses the video's brand.

## 1. Video ↔ our shop

All code paths are under `projects/system-design/code/`. Chapter 103's folder is
`103-course-one-application/`. Every later chapter's folder holds byte-identical copies of the
kernel files (`random.ts`, `sim.ts`, `contract.ts`, `world.ts`, `shop.ts`), and `test108.ts`
checks that they match.

**What it sells and to whom**

| In the video | Ours | Where |
|---|---|---|
| Shoes in sizes | 12 shoes, `p01`–`p12`, sizes 38–46 | `shop.ts` `PRODUCTS` |
| Stock per size | Stock for every product and size | `shop.ts` `STOCK` |
| The shoe whose price drops from 90 to 70 | `p07` "Trail runner", 9000 → 7000 cents (then 6500 from a second admin) | `shop.ts`, `VIDEO_NUMBERS` |
| Prices in dollars | `CURRENCY = "USD"`, amounts in whole cents | `shop.ts`, `contract.ts` `Cents` |
| Customers with a card on file | `c01`–`c05`; `c05`'s card is always declined | `shop.ts` `CUSTOMERS` |

**Services**

| In the video | Ours | Where |
|---|---|---|
| Product service (catalog, price) | Catalog module, then catalog service | `CatalogPort` in `contract.ts` |
| Inventory service (stock, reservations) | Inventory module, then service | `InventoryPort` |
| Order service | Order core and its adapters | `PlaceOrder`, `OrderRepository`; `order-core.ts` |
| Payment service and the outside payment company | Payment client, and the simulated company | `PaymentPort`; `world.ts` `PaymentCompany` |
| Shipping service and the warehouse | Shipping client, and the simulated warehouse that books couriers | `ShippingPort`; `world.ts` `Warehouse` |
| Notification service and the email company | Notifications, and the simulated email sender | `NotificationPort`; `world.ts` `EmailSender` |
| Recommendation service ("customers also bought") | The simulated recommendation service | `RecommendationPort`; `world.ts` `RecommendationService` |
| Loyalty service (added "next month") | Loyalty subscriber | `LoyaltyPort` |
| The message broker, topic `orders` | A simple in-memory broker; later steps build acks, retries and a dead-letter queue on top | `world.ts` `Broker` |
| Postgres | `node:sqlite` in memory (real transactions, no server) | each step's adapters |
| Threads that wait on calls | A pool of slots in virtual time | `sim.ts` `Pool` |
| The network | Simulated links: latency, lost requests and replies, 503s | `sim.ts` `Link`, `call` |

**Events** (the full list is the `ShopEvent` union in `contract.ts`)

| In the video | Ours |
|---|---|
| Order placed | `OrderPlaced` |
| Stock reserved / reservation failed / released | `StockReserved`, `StockReservationFailed`, `StockReleased` |
| Card hold placed / failed | `PaymentAuthorized`, `PaymentFailed` |
| Payment captured | `PaymentCaptured` |
| Hold released / money returned | `PaymentVoided`, `RefundIssued` |
| Delivery booked / canceled | `ShipmentBooked`, `ShipmentCanceled` |
| Parcel shipped | `OrderShipped` |
| Order confirmed / canceled | `OrderConfirmed`, `OrderCanceled` |
| Price changed by an admin | `PriceChanged` |

**Screens**

| In the video | Ours |
|---|---|
| The "Place Order" button | `PlaceOrder.placeOrder`, answered with `{ status: "received" }` (never "reserved") |
| The account page (recent orders, saved card, "customers also bought") | Step 6's aggregated page |
| The product page | Steps 21 and 23 |
| Order history / "my orders" | Steps 17 and 27 (the read model, `OrderSummaryRow`) |
| The confirmation page | Step 28 |

**Switches for failures** (all in `world.ts`)

| Situation | How a step stages it |
|---|---|
| A service is down | set its `link` to `{ latencyMs, unavailable: 1 }`, and back later |
| A service is slow | set its `link`'s `latencyMs` (a number, or a function of the random source) |
| A reply or request is lost | `lostReply` / `lostRequest` on the `link` |
| The capture fails (the saga's failure case) | `PaymentCompany.captureFails = true` |
| No courier can be booked | `Warehouse.bookingFails = true` |
| The card is declined | order as customer `c05` |

## 2. The 28 steps

Run a chapter's tests with `cd projects/system-design/code && sh check.sh 10N` (it type-checks
everything first). Each step's tests are the section named after its file in `test10N.ts`.

| # | Step | Video | Our section | Step file | Test section | Run | Existing fieldbook chapters |
|---|---|---|---|---|---|---|---|
| — | What happens after "Place Order" | 0:00 | `course-one-application#place-order` | (intro) | — | — | `journey-of-a-request`, `what-is-system-design` |
| 1 | Hexagonal architecture | 5:22 | `course-one-application#step-01-hexagonal` | `s01-hexagonal.ts` | `s01` in `test103.ts` | `sh check.sh 103` | `application-architecture`, `domain-modeling` |
| 2 | Ports and adapters | 9:01 | `course-one-application#step-02-ports-adapters` | `s02-ports-adapters.ts` | `s02` in `test103.ts` | `sh check.sh 103` | `application-architecture`, `oop-in-typescript` |
| 3 | Modular monolith | 13:04 | `course-one-application#step-03-modular-monolith` | `s03-modular-monolith.ts` | `s03` in `test103.ts` | `sh check.sh 103` | `monoliths-and-microservices` |
| 4 | Microservices, when they are worth it | 16:34 | `course-one-application#step-04-microservices` | `s04-split-a-module.ts` | `s04` in `test103.ts` | `sh check.sh 103` | `monoliths-and-microservices` |
| 5 | API gateway | 22:33 | `course-reaching-services#step-05-gateway` | `s05-gateway.ts` | `s05` in `test104.ts` | `sh check.sh 104` | `proxies-and-load-balancers`, `authentication`, `authorization` |
| 6 | Aggregation and BFF | 26:32 | `course-reaching-services#step-06-aggregation-bff` | `s06-aggregation-bff.ts` | `s06` in `test104.ts` | `sh check.sh 104` | `proxies-and-load-balancers`, `api-styles` |
| 7 | Rate limiting, token bucket | 30:18 | `course-reaching-services#step-07-rate-limiting` | `s07-token-bucket.ts` | `s07` in `test104.ts` | `sh check.sh 104` | `lld-rate-limiter`, `hld-rate-limiter` |
| 8 | Synchronous calls vs events | 34:06 | `course-reaching-services#step-08-sync-vs-events` | `s08-sync-chain.ts` | `s08` in `test104.ts` | `sh check.sh 104` | `event-driven-architecture` |
| 9 | Publish/subscribe | 37:53 | `course-reaching-services#step-09-pubsub` | `s09-pubsub.ts` | `s09` in `test104.ts` | `sh check.sh 104` | `message-queues`, `event-driven-architecture` |
| 10 | Choosing a call or an event | 41:38 | `course-reaching-services#step-10-call-or-event` | `s10-call-or-event.ts` | `s10` in `test104.ts` | `sh check.sh 104` | `event-driven-architecture` |
| 11 | Dual-write problem | 48:31 | `course-messages-arrive#step-11-dual-write` | `s11-dual-write.ts` | `s11` in `test105.ts` | `sh check.sh 105` | `distributed-transactions`, `change-data-capture` |
| 12 | Transactional outbox | 52:03 | `course-messages-arrive#step-12-outbox` | `s12-outbox.ts` | `s12` in `test105.ts` | `sh check.sh 105` | `distributed-transactions`, `change-data-capture` |
| 13 | Queue-based load leveling | 55:47 | `course-messages-arrive#step-13-load-leveling` | `s13-load-leveling.ts` | `s13` in `test105.ts` | `sh check.sh 105` | `message-queues` |
| 14 | Competing consumers | 59:12 | `course-messages-arrive#step-14-competing-consumers` | `s14-competing-consumers.ts` | `s14` in `test105.ts` | `sh check.sh 105` | `message-queues`, `event-streaming` |
| 15 | Idempotency and keys | 1:03:09 | `course-messages-arrive#step-15-idempotency` | `s15-idempotency.ts` | `s15` in `test105.ts` | `sh check.sh 105` | `idempotency-and-delivery`, `hld-payments` |
| 16 | Poison messages and DLQ | 1:07:15 | `course-messages-arrive#step-16-dead-letter-queues` | `s16-dlq.ts` | `s16` in `test105.ts` | `sh check.sh 105` | `message-queues`, `scheduling-and-workflows` |
| 17 | Timeouts | 1:14:10 | `course-when-services-fail#step-17-timeouts` | `s17-timeouts.ts` | `s17` in `test106.ts` | `sh check.sh 106` | `resilience-patterns`, `distributed-fundamentals` |
| 18 | Retries, backoff, jitter | 1:17:44 | `course-when-services-fail#step-18-retries` | `s18-retries.ts` | `s18` in `test106.ts` | `sh check.sh 106` | `resilience-patterns`, `idempotency-and-delivery` |
| 19 | Circuit breaker | 1:21:45 | `course-when-services-fail#step-19-circuit-breaker` | `s19-breaker.ts` | `s19` in `test106.ts` | `sh check.sh 106` | `resilience-patterns` |
| 20 | Bulkheads | 1:25:13 | `course-when-services-fail#step-20-bulkheads` | `s20-bulkheads.ts` | `s20` in `test106.ts` | `sh check.sh 106` | `resilience-patterns` |
| 21 | Graceful degradation, fallbacks | 1:28:38 | `course-when-services-fail#step-21-degradation` | `s21-fallbacks.ts` | `s21` in `test106.ts` | `sh check.sh 106` | `resilience-patterns` |
| 22 | Observability, correlation IDs | 1:32:06 | `course-when-services-fail#step-22-observability` | `s22-observability.ts` | `s22` in `test106.ts` | `sh check.sh 106` | `observability` |
| 23 | Cache-aside | 1:39:10 | `course-data-across-services#step-23-cache-aside` | `s23-cache-aside.ts` | `s23` in `test107.ts` | `sh check.sh 107` | `caching` |
| 24 | Invalidation, TTL, stampedes | 1:42:39 | `course-data-across-services#step-24-invalidation` | `s24-invalidation.ts` | `s24` in `test107.ts` | `sh check.sh 107` | `caching` |
| 25 | Saga | 1:46:42 | `course-data-across-services#step-25-saga` | `s25-saga.ts` | `s25` in `test107.ts` | `sh check.sh 107` | `distributed-transactions` |
| 26 | Choreography vs orchestration | 1:50:39 | `course-data-across-services#step-26-choreography-orchestration` | `s26-choreo-orch.ts` | `s26` in `test107.ts` | `sh check.sh 107` | `distributed-transactions`, `scheduling-and-workflows` |
| 27 | CQRS and event sourcing | 1:54:25 | `course-data-across-services#step-27-cqrs` | `s27-cqrs.ts` | `s27` in `test107.ts` | `sh check.sh 107` | `event-driven-architecture` |
| 28 | One order through every pattern | 1:58:20 | `course-one-order#step-28-one-order` | `s28-one-order.ts` | `s28` in `test108.ts` | `sh check.sh 108` | all of the above |
| — | Course recap | 2:04:35 | `course-one-order#recap` | — | — | — | — |

Module recaps (19:48, 45:19, 1:11:00, 1:35:53, 2:02:20) map to each chapter's `#costs` section.

## 3. Seed data

`shop.ts`, the same in every chapter folder:

- **Products:** 12 shoes, `p01`–`p12`, priced 3500–16000 cents, each in a run of sizes between 38
  and 46. `p07` "Trail runner" costs 9000 (the 90 → 70 step).
- **Stock:** one row per product and size (95 rows, 1,106 pairs), 0–25 pairs each from a fixed
  seed, nothing reserved. `p03` "Court classic" in size 42 has 3 pairs left. Two sizes are sold
  out: `p01` in 45 and `p08` in 40.
- **Customers:** `c01`–`c05`, with emails at `example.com`. `c05`'s card is always declined.
- **`VIDEO_NUMBERS`:** every number the video uses (3,000 requests a minute, 10,000 orders in 5
  minutes, 200 threads, and so on), checked in `video-map.md` §3. Tests take numbers from here
  instead of repeating them.
- **`dollars(cents)`** formats an amount for printed output, for example `$90.00`.

## 4. Renaming the shop

The owner named the shop A'xoShop on 2026-12-04. The code spells it with a plain apostrophe
(`SHOP_NAME = "A'xoShop"`); the chapters spell it with a typographic one, A’xoShop, because the
book's prose rules ban straight quotes. To rename it again:

1. Change `SHOP_NAME` in `shop.ts`, then copy `shop.ts` to every `code/10[3-8]-course-*/` folder
   (the drift check in `test108.ts` fails until they all match).
2. Find every other place the name appears, in both spellings:

   ```sh
   cd projects/system-design && grep -rnE "A'xoShop|A’xoShop" src/chapters src/pages code docs/course
   ```

3. Rebuild with `node build.mjs --strict` and run `sh code/check.sh`.
