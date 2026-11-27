---
id: KES-DOC-001
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Platform service map

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Kestrel's platform team operates a workspace automation service. Atlas accepts API traffic, Relay delivers webhooks, and Finch builds the searchable document index. The database is the authority for permissions; an index is only a derived view. Commerce is a separate tenant, not an administrative subgroup of Platform.

## Contract

Relay delivers webhooks; Atlas accepts API traffic and Finch builds the document index.

The primary database is the authority for document permissions, not the search index.

## Operating procedure

During a dependency failure, identify the service that owns the failed operation before paging. Record a request ID and tenant ID, but omit document text. A healthy Atlas endpoint does not imply that Relay's delivery queue has drained.
