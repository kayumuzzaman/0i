---
id: KES-DOC-036
tenant_id: kestrel-commerce
access_groups: ["finance"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Subscription proration rules

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Commerce prorates plan changes by whole UTC days in the fictional billing period. The effective date is recorded on the subscription event so replaying it later cannot change the result. A scheduled downgrade differs from immediate cancellation. Support can explain the schedule but finance reviews monetary adjustments.

## Contract

A scheduled downgrade takes effect at the next UTC billing-period boundary.

Use whole UTC days and the effective date stored on the subscription event, not the replay date.

## Operating procedure

Preview the next invoice before confirming a change. If the event is replayed, compare its stable event ID and effective date with the existing ledger entry. A timezone display change must not create a second proration credit.
