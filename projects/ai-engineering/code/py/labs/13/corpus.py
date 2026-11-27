"""Lab 13's view of the shipped corpus: a thin convenience wrapper over the
shared retrieval layer's own corpus, plus the eight demo queries the lab, the
playground and the exercises use.

## Why this file does not compute its own vectors

An earlier draft of this lab computed its own hashed vectors from
``code/shared/kestrel/full/documents.jsonl``, before the shared retrieval
layer landed. That was a second implementation of the embedding Chapter 12
also computes, and R24 forbids exactly that: Chapter 12 embeds, Chapter 13
stores and searches, and both must agree on the vector for the same document
or a reader moving between the two chapters would meet two different search
results for the same query.

The shared layer now ships the vectors already computed, in
``code/shared/retrieval/corpus.json``: 40 Kestrel documents and the 100
labelled questions, each with its hashed vector. This file reads that corpus
through :func:`retrieval.load_corpus` -- the single import site -- and adds
nothing of its own but the ``QUERIES`` list below.

The TypeScript twin is ``code/ts/labs/13/corpus.ts``. The two agree name for
name and value for value, because they read the same JSON file.
"""

from __future__ import annotations

from typing import TypedDict

from retrieval import CorpusDocument, load_corpus


class Query(TypedDict):
    """One of the demo queries the lab, the exercises and the playground use."""

    id: str
    text: str
    expected: str
    groups: list[str]
    tenant_id: str


def documents() -> list[CorpusDocument]:
    """Every document in the shipped corpus, in file order."""
    return load_corpus()["documents"]


#: The demo queries the lab, the exercises and the playground use.
#:
#: Every one of them is a **real question from the corpus's own question
#: set** -- ``code/shared/retrieval/corpus.json``, built from
#: ``code/shared/kestrel/full/questions.jsonl`` -- not a phrase invented for
#: this chapter. That matters: the corpus already knows which document
#: answers which question, so the search can be checked against a label
#: rather than against the chapter's opinion of the right answer.
#:
#: The eight chosen here are the questions the shared embedding ranks first
#: by the clearest margin over the runner-up, so the lab's worked example is
#: not a coin flip. They span both Kestrel tenants (``kestrel-platform`` and
#: ``kestrel-commerce``) and more than one access group, including a
#: finance-only document, so the filter exercises have something to narrow.
QUERIES: list[Query] = [
    {
        "id": "KES-QUESTION-033",
        "text": "How long is a Kestrel export download link valid?",
        "expected": "KES-DOC-017",
        "groups": ["engineering", "support"],
        "tenant_id": "kestrel-platform",
    },
    {
        "id": "KES-QUESTION-011",
        "text": "How long does Atlas retain an idempotency result?",
        "expected": "KES-DOC-006",
        "groups": ["engineering", "support"],
        "tenant_id": "kestrel-platform",
    },
    {
        "id": "KES-QUESTION-059",
        "text": "What watermark identifies Mosaic report freshness?",
        "expected": "KES-DOC-031",
        "groups": ["engineering", "support"],
        "tenant_id": "kestrel-commerce",
    },
    {
        "id": "KES-QUESTION-001",
        "text": "Which platform service delivers webhooks?",
        "expected": "KES-DOC-001",
        "groups": ["engineering", "support"],
        "tenant_id": "kestrel-platform",
    },
    {
        "id": "KES-QUESTION-053",
        "text": "When does a Commerce credit need two reviewers?",
        "expected": "KES-DOC-028",
        "groups": ["finance"],
        "tenant_id": "kestrel-commerce",
    },
    {
        "id": "KES-QUESTION-013",
        "text": "What is Finch's fictional freshness target?",
        "expected": "KES-DOC-007",
        "groups": ["engineering", "support"],
        "tenant_id": "kestrel-platform",
    },
    {
        "id": "KES-QUESTION-049",
        "text": "Which Commerce service records monetary movements?",
        "expected": "KES-DOC-026",
        "groups": ["engineering", "support"],
        "tenant_id": "kestrel-commerce",
    },
    {
        "id": "KES-QUESTION-012",
        "text": "What happens if an idempotency key is reused with a different payload?",
        "expected": "KES-DOC-006",
        "groups": ["engineering", "support"],
        "tenant_id": "kestrel-platform",
    },
]
