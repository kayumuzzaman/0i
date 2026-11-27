---
id: KES-DOC-022
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Training exports and synthetic canaries

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The teaching ticket set uses authored scenario families with controlled paraphrases and cohort swaps. Randomly splitting rows would leak nearly identical examples. Synthetic labels are useful for pipeline tests but do not establish performance on real customers. Memorization probes are deliberately artificial and should never contain actual secrets.

## Contract

The scenario family is the split unit; its threads, paraphrases and counterfactual variants remain together.

No. They are artificial test attributes for exercising group metrics and counterfactual invariance, not evidence about human populations.

## Operating procedure

Export only ticket_input and gold labels for the chosen training split. Keep canary probes and expected completions out of ordinary evaluation prompts. Document that there is no external teacher model, provider terms review or human annotator agreement in this generated fixture.
