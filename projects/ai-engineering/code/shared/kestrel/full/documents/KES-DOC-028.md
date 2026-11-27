---
id: KES-DOC-028
tenant_id: kestrel-commerce
access_groups: ["finance"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Commerce credit approval matrix

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Credit notes reverse part or all of a settled charge without erasing history. The requester and approver are distinct fictional roles. Credits are constrained by the remaining refundable balance, not just the amount on the initial invoice. A support promise is not an approval event.

## Contract

A credit above 50,000 minor units requires two distinct finance reviewers; smaller credits require one.

The credit must not exceed the invoice's remaining refundable balance after earlier credits.

## Operating procedure

Check the currency, previous credits and reviewer identities. Reserve the approved amount atomically before posting the credit. Reject a duplicate approval from the same reviewer rather than counting it as a second independent review.
