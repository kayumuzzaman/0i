---
id: KES-DOC-031
tenant_id: kestrel-commerce
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Mosaic report freshness

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Mosaic reports are eventually consistent views over Ledger. The report page shows the last processed ledger sequence, not merely the time the browser refreshed. Readers must be able to distinguish a genuine zero from a view that has not caught up. Exports use the same view revision as the visible report.

## Contract

The last processed ledger sequence identifies report freshness; browser refresh time does not.

Show an incomplete-data indicator and the processed sequence, rather than presenting missing rows as a confirmed zero.

## Operating procedure

Compare the report watermark with Ledger's committed sequence. If the view is behind, inspect the consumer checkpoint before rerunning financial operations. Refreshing a report should never post a new payment or credit.
