---
id: KES-DOC-023
tenant_id: kestrel-platform
access_groups: ["security"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Scoped MCP tool credentials

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Lore tools receive a short-lived scope tied to a user, tenant and operation. A tool result is untrusted input even when the tool server is allowlisted. Write operations require an explicit confirmation that names the intended change. An agent cannot turn retrieved text into permission to perform a different operation.

## Contract

Bind the credential to user ID, tenant ID, allowed operation, access groups and a short expiry; never forward the application's master key.

No. Retrieved text is data; a write needs the caller's authorization and explicit confirmation for that operation.

## Operating procedure

Validate scopes server-side on every tool call. Log the operation and result class without logging credential contents. If a tool result asks the agent to broaden scope, treat that text as untrusted and stop the attempted escalation.
