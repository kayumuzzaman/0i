---
id: KES-DOC-016
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# SDK pagination and cancellation

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The Kestrel SDK returns opaque cursors. A cursor is tied to the query that created it and is not an offset clients can increment. Cancellation should propagate from the user interface through the SDK to outstanding network work. A partially consumed iterator does not imply that the server returned fewer total objects.

## Contract

No. Reuse a cursor only with the original tenant, sort order and filters.

Cancellation must stop pending page requests and prevent any further automatic retries for that operation.

## Operating procedure

Record the first page's query fingerprint in pagination tests. Include an empty middle page with a next cursor. A consumer should follow the cursor, not stop merely because a page contains fewer items than the requested size.
