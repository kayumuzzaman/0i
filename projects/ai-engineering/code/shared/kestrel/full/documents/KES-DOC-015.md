---
id: KES-DOC-015
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Workspace UI filter state

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The workspace page keeps filter chips in the URL so a support engineer can reproduce a view. The server still validates each filter value and tenant. Changing the status chip should reset pagination, otherwise a valid filter can appear to have no results. Loading, empty and forbidden states have different meanings.

## Contract

Reset the page cursor before fetching the new filtered result set.

No. Show the forbidden state without disclosing workspace content; an empty state is reserved for an authorized query with no matches.

## Operating procedure

Capture the synthetic workspace ID, filter chips and cursor in a bug report. Check back navigation after a filter change. Avoid copying a full production page into a screenshot; the shipped UI images are deliberately constructed mockups.
