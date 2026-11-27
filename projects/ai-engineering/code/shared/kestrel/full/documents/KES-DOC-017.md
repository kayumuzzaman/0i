---
id: KES-DOC-017
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Tenant export jobs

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Exports are durable jobs scoped to the requester and tenant. Files are not attached directly to a chat response because permission may change while a job runs. Rows follow a stable snapshot so concurrent edits do not produce a mixed export. Support can inspect job state without gaining permission to open the exported records.

## Contract

An export download link is valid for 15 minutes and still requires current authorization.

Check at submission, before materializing rows, and again at download.

## Operating procedure

Store a snapshot revision with the job ID. On restart, reuse that snapshot and resume from the durable row cursor. If the requester loses access, cancel the job and remove its artifact instead of emailing an unauthenticated link.
