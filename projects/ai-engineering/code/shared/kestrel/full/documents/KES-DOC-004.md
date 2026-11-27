---
id: KES-DOC-004
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# API quotas and retry headers

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Atlas accounts for requests by tenant and credential, with a separate pool for bulk jobs. Interactive clients should display retryable capacity errors differently from permission failures. The quota response carries no document content and is safe to log with the request ID. Retrying every failure immediately can turn a small capacity event into a sustained outage.

## Contract

Honor Retry-After, add bounded jitter, and retry with the same idempotency key when the operation supports one.

No. A 403 is an authorization failure and requires checking tenant and access groups, not a capacity retry.

## Operating procedure

Inspect status, Retry-After and the caller's quota bucket. Never switch to another tenant's credentials to escape a limit. After three failed attempts, return a retryable error to the caller and leave durable work queued.
