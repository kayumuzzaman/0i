---
id: KES-DOC-021
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Retrieval evaluation protocol

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

Kestrel's question set contains fictional reference answers supported by the corpus. Relevant document IDs are judgments for the stated question and caller, not globally accessible search hints. Multi-document questions require all listed facts. An answer with fluent wording but unsupported details is not automatically correct.

## Contract

Use the number of relevant document IDs for that question that its specified caller is authorized to read.

Keep questions sharing a source-document component in one split to avoid training on an evaluation question's supporting facts.

## Operating procedure

Freeze the corpus version before comparing retrievers. Compute retrieval metrics separately from answer correctness. Log missing evidence and access-denied attempts as different failure modes, and never report fixture timings as measured model performance.
