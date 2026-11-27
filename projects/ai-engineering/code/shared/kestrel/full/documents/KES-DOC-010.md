---
id: KES-DOC-010
tenant_id: kestrel-platform
access_groups: ["engineering","support"]
synthetic: true
notice: SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.
---

# Mixed-format ingestion checklist

> SYNTHETIC FICTION: Kestrel is not a real company; no customer data or measured results.

## Context

The ingestion worker preserves document IDs across Markdown and PDF representations. The canonical text is retained for parser comparisons, but readers must not count both representations as independent evidence. Tables require row and column context, and a parser warning should remain attached to the extracted chunk rather than disappearing during indexing.

## Contract

Preserve document ID, source revision, tenant ID, access groups, section heading and page number when available.

Mark it needs_ocr, keep the original artifact, and do not silently index an empty successful document.

## Operating procedure

Extract into a staging generation and inspect a small sample including tables. Compare chunk counts and source IDs before promotion. This fixture set contains text PDFs, not scanned pages; a successful parse here does not establish OCR quality.
