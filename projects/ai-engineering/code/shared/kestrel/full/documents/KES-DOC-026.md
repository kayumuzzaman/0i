---
id: KES-DOC-026
tenant_id: kestrel-commerce
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Commerce service ownership

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Commerce is a separate Kestrel team tenant. Cartwheel manages checkout sessions, Ledger records monetary movements, and Mosaic builds reporting views. Commerce engineering groups share names with Platform groups but not authority. Finance owns settled invoice corrections while engineering owns defects in the workflow.

## Contract

Ledger records monetary movements; Cartwheel owns checkout sessions and Mosaic builds reports.

No. Commerce requires its own tenant membership plus a matching access group.

## Operating procedure

Start incident triage with the affected checkout or ledger operation ID. Determine whether the symptom is an unfinished checkout, a posting error or a stale report. A reporting workaround must never alter the authoritative Ledger history.
