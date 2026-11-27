---
id: KES-DOC-032
tenant_id: kestrel-commerce
access_groups: ["finance"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Ledger reconciliation exceptions

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Reconciliation joins payment attempts, ledger postings and settlement references. It preserves unmatched records for review instead of forcing totals to agree. The exception queue records a reason and the last investigated reference. Different currencies are reconciled in separate buckets.

## Contract

Place it in the reconciliation exception queue with its reference and reason; do not invent a balancing ledger entry.

No. Reconcile each currency separately and retain explicit currency codes on every exception.

## Operating procedure

Check whether an unsettled attempt is still pending before opening a duplicate exception. Attach the investigation to the stable settlement reference. Finance approves any correcting entry; a report-only discrepancy should first go to the Mosaic owner.
