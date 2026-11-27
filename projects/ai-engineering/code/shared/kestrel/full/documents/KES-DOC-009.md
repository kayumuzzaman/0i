---
id: KES-DOC-009
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Answer cache isolation

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Lore's answer cache is a derived store and cannot create new permissions. Two readers asking the same question can have different eligible sources. A permission change invalidates cached source visibility even if the question text is unchanged. Gateway caches have less context than the application and therefore need stricter admission rules.

## Contract

Include tenant ID, sorted access groups, ACL revision, normalized question and index version in the answer-cache key.

Only when its cache is scoped by the same tenant and access boundaries as the application; otherwise bypass that cache.

## Operating procedure

On a cache hit, validate the referenced sources against current ACLs. When membership changes, bump the ACL revision and evict affected entries. Never accept a hit solely because a semantic similarity score exceeds a threshold.
