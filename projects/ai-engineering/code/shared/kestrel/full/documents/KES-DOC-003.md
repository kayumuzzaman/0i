---
id: KES-DOC-003
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Atlas release and rollback

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Atlas uses immutable release identifiers and a tenant-scoped canary. Schema changes must remain compatible with the previous binary until the rollback window closes. A release approval does not authorise destructive database changes. The release operator watches errors and queue age, rather than relying only on deployment success.

## Contract

The initial Atlas canary receives 5 percent of eligible platform traffic for 10 minutes.

Disable the new feature flag, verify backward-compatible schema use, and restore the previous immutable release ID.

## Operating procedure

Record the release ID in the incident issue. If errors rise during the canary, stop promotion and preserve the failing request IDs. Do not rerun an irreversible migration as a rollback technique; ask the database owner to approve a forward repair.
