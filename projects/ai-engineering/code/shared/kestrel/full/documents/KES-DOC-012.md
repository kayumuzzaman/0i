---
id: KES-DOC-012
tenant_id: kestrel-platform
access_groups: ["security"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Platform data policy and residency

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Platform uses local-only model endpoints in the default teaching environment. Provider routing is subordinate to tenant data policy, including during failures. An otherwise helpful fallback is unacceptable if it changes the allowed region or retention mode. Evaluation reuse and training reuse are separate permissions.

## Contract

Use local-only endpoints by default; external providers require an explicit tenant policy approval.

No. Fallbacks must preserve allowed region, retention mode and data-use permissions, or fail closed.

## Operating procedure

Evaluate policy before assembling retrieved context. Store the policy version with the routing decision, without copying secrets into traces. If no compliant route is healthy, explain temporary unavailability instead of silently choosing a different provider.
