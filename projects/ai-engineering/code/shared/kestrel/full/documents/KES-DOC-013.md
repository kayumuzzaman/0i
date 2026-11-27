---
id: KES-DOC-013
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Structured logs and redaction

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Operational logs should let an engineer follow a request without reconstructing private source text. Atlas emits structured fields for tenant, request, service and outcome. Error messages from downstream systems are untrusted strings and may themselves contain sensitive content. Logging is therefore an explicit projection, not a dump of an SDK object.

## Contract

Log request ID, tenant ID, service, status code and redacted error class; omit document text and credentials.

The fictional Platform policy retains diagnostic logs for seven days, then expires them.

## Operating procedure

Test redaction on nested headers and query strings before enabling a new integration. Use a synthetic marker rather than a real credential in tests. A support export must keep the same access boundary as the underlying log stream.
