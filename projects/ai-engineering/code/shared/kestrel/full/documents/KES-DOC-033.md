---
id: KES-DOC-033
tenant_id: kestrel-commerce
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Customer portal navigation

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The portal displays authorized invoice summaries and redirects expired sessions to sign-in. It must not infer tenant identity from a path segment alone. A link copied from another workspace can be syntactically valid yet unauthorized. Back navigation should preserve a permitted filter without restoring private content from a stale tab.

## Contract

Deny access without rendering invoice content; the URL alone is not authorization.

Show a sign-in prompt and clear cached invoice content before redirecting.

## Operating procedure

Test direct links as well as navigation from the invoice list. Inspect the loading transition so stale content is not briefly visible. The mock screenshot fixture illustrates a loading defect and contains no real customer invoice.
