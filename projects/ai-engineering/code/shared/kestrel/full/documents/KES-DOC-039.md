---
id: KES-DOC-039
tenant_id: kestrel-commerce
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Commerce queue circuit breaker

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The reconciliation worker limits concurrent requests to a downstream settlement adapter. Repeated transient failures open a circuit breaker, while validation failures are quarantined. A kill switch stops new dispatch without losing pending work. Recovery uses a small probe rather than releasing the entire queue at once.

## Contract

Open after five consecutive transient adapter failures and wait 60 seconds before a single half-open probe.

Stop new dispatch but preserve queued records and durable completion checkpoints for later resumption.

## Operating procedure

Separate retryable timeouts from invalid settlement references. On a successful probe, resume with bounded concurrency. Keep the tenant data policy in force during fallback; an alternative adapter is not automatically an authorized destination.
