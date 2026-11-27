---
id: KES-DOC-019
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Durable backlog checkpoints

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The bulk triage worker reads a JSONL backlog incrementally and persists completion by stable record ID. A process crash can occur after a provider accepts a batch but before the worker writes a checkpoint. Replaying input is therefore normal, not a reason to duplicate results. Malformed input is quarantined independently from transient service failures.

## Contract

Use dataset version, seed and stable ticket ID as the completion key, not the line's current file position alone.

Quarantine it with a validation error and continue other records; do not retry it indefinitely.

## Operating procedure

Persist the accepted batch ID before polling its status. Bound concurrent work and stop dispatch when the cost cap is reached. Resume with the same seed and start offset, reconcile already completed IDs, and sample outputs before publishing the batch.
