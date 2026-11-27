---
id: KES-DOC-030
tenant_id: kestrel-commerce
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Checkout session recovery

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Cartwheel separates a checkout session from its payment attempt. A browser refresh may lose local state while a server-side payment is still pending. Retrying should recover the existing session, not create a new charge. The UI must distinguish an uncertain response from a confirmed failure.

## Contract

Fetch the existing session and payment attempt using their stable IDs before permitting another charge.

An idle checkout session expires after 30 minutes; an accepted payment attempt is reconciled separately.

## Operating procedure

Show a pending state until reconciliation supplies a terminal result. Disable a second submit while the same attempt is pending. Test refresh, back navigation and delayed responses using constructed fixtures rather than a real card.
