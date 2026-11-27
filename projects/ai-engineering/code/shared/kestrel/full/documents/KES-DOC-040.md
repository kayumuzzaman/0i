---
id: KES-DOC-040
tenant_id: kestrel-commerce
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Accessible invoice tables

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The invoice table supports keyboard navigation and a screen-reader summary. Column headers remain associated with values when the layout collapses on a narrow viewport. Currency and status cannot be communicated by color alone. Loading changes should not move focus to a different invoice without the user's action.

## Contract

Provide a visible text status and an accessible label; color alone is insufficient.

Return focus to the invoice row's original open-details control, if it still exists.

## Operating procedure

Exercise the table with keyboard-only navigation and a narrow viewport. Preserve header associations when columns are hidden. Capture the constructed focus state in a mock screenshot; a visual fixture alone does not establish accessibility conformance.
