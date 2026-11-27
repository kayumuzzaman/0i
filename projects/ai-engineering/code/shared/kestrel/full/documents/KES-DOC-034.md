---
id: KES-DOC-034
tenant_id: kestrel-commerce
access_groups: ["security"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Commerce privileged access

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Commerce finance and security notes use separate groups. Operators can hold both roles for fixture testing, but a role in Platform is not transferable. A privileged source lookup should leave an audit event containing the source ID and decision. Audit records must not copy restricted document bodies.

## Contract

The caller needs Commerce tenant membership and the finance access group.

Record user ID, tenant ID, source ID, ACL revision and allow or deny outcome, without copying source text.

## Operating procedure

Test same-group users from another tenant and same-tenant users from another group. Both must be denied. A cache-key collision is not an acceptable reason to skip the authorization predicate on the returned source.
