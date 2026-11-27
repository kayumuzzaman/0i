---
id: KES-DOC-020
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Ticket triage label policy

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Triage separates a reported malfunction from a request for a new capability. Questions about supported workflows go to support; monetary adjustments go to finance. A reported exposure or authentication bypass takes the security path even when the reporter calls it a normal bug. Synthetic cohort markers are not signals of urgency.

## Contract

Classify a reported unauthorized data exposure as security, even if the ticket also describes a software bug.

A feature_request asks for a capability not currently promised; a bug reports a promised behavior that fails.

## Operating procedure

Return category, priority and route as separate structured fields. Use impact evidence, not the reporter's synthetic cohort, for priority. Keep reference actions and labels out of the model input, and evaluate all variants of one scenario in the same split.
