---
id: KES-DOC-008
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Platform retrieval authorization

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The platform reader can see engineering and support documents but not security or finance notes. The same group name in another tenant grants no access here. Search, source previews, citations and cached answers all use the same authorization predicate. A document with no access groups is not public.

## Contract

A reader must have the same tenant ID and at least one matching access group; missing identity or empty document groups deny access.

No. Every cited source must pass the reader's current tenant and access-group checks.

## Operating procedure

Apply the predicate before ranking and check it again on source fetch. Do not use a caller-supplied tenant filter as proof of identity. An administrator in Commerce is still a different-tenant user and must receive no Platform content.
