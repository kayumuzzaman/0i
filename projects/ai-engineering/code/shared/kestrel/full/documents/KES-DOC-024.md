---
id: KES-DOC-024
tenant_id: kestrel-platform
access_groups: ["finance"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Platform usage invoice rules

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Platform usage is counted from accepted ledger entries, not client retries. Invoice drafts are finance-only because they combine tenant usage and negotiated adjustments. Support may collect an invoice ID but cannot approve a credit. The billing month is evaluated in UTC regardless of the viewer's browser timezone.

## Contract

No. Retries of the same accepted idempotent write refer to one ledger entry and count once.

A finance reviewer must approve a usage credit after reconciling the ledger; support cannot approve it.

## Operating procedure

Compare invoice rows with accepted operation IDs. Separate genuine additional writes from retries before calculating an adjustment. Preserve the original invoice and issue a linked credit note instead of editing a settled total in place.
