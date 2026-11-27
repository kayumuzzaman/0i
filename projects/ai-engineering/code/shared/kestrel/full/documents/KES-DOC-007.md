---
id: KES-DOC-007
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Finch index freshness and tombstones

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Finch consumes document changes from an outbox. The index records source revision and ACL revision independently so a text edit does not hide a permission change. Deletions leave tombstones until every active index generation has acknowledged them. Search freshness and permission correctness are separate checks.

## Contract

Finch targets an outbox-to-search delay below five minutes; this is a design target, not a measured result.

Remove a tombstone only after every active index generation has acknowledged the deletion.

## Operating procedure

Compare the outbox cursor with each generation's ingestion cursor. Recheck current database permissions before returning a result. If one generation is behind, hold the cutover rather than deleting its tombstones to make queue depth look smaller.
