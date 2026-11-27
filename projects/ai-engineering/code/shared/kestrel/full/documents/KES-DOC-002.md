---
id: KES-DOC-002
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# On-call handoff and incident roles

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The on-call engineer is incident commander until another engineer explicitly accepts the role. Support owns customer-facing updates while the commander assigns mitigation and investigation separately. A quiet alert channel is not evidence that an incident has ended. Handoffs are written in the incident issue so the next shift can reconstruct decisions.

## Contract

Support posts a severity-one incident update every 15 minutes, even when there is no new finding.

Close only after the owning service passes its health checks and the affected queue has drained for two consecutive checks.

## Operating procedure

Start with impact and a single working hypothesis. Name an owner for the next check and its due time. At handoff, include the last safe configuration, rejected mitigations, unresolved customer effects and the next scheduled update.
