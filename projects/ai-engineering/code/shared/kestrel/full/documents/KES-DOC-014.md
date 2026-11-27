---
id: KES-DOC-014
tenant_id: kestrel-platform
access_groups: ["security"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# SSO membership refresh

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Kestrel sessions carry tenant membership and an ACL revision. Changing an identity-provider group must not require waiting for a long-lived browser tab to close. Service accounts are separate identities and cannot inherit a developer's browser groups. Test users are aliases with no passwords or real email addresses.

## Contract

The next source fetch checks the current ACL revision and rejects stale membership immediately.

Invalidate the session and deny further tenant requests, including cache hits and tool calls.

## Operating procedure

Reproduce revocation with a synthetic user in two sessions. Confirm that source preview, search and cached answers all deny the revoked group. Do not treat a signed but stale token as proof that the user still belongs to the tenant.
