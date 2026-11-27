---
id: KES-DOC-005
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Relay webhook delivery contract

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Relay signs delivery bodies and treats successful receipt as distinct from successful downstream processing. Subscribers may receive the same event more than once or out of order. Each event includes a stable event ID and a creation timestamp. Subscription owners can pause a destination without deleting the subscription history.

## Contract

Relay makes at most five delivery attempts over 24 hours before moving an event to the dead-letter queue.

Deduplicate on tenant ID and event ID, and acknowledge only after the event is durably stored.

## Operating procedure

Check the destination status and signature verification first. Inspect the dead-letter queue using event IDs only. Replay a selected event after the subscriber confirms its deduplication store is healthy; do not replay the entire tenant history to test one fix.
