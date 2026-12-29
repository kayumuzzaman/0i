"""Project C starter: the docs Q&A service and the recommender. This file is
yours.

A ``DocsQaService`` takes a **question** and a **user**, retrieves the
candidate chunks with the shared retrieval layer, applies the access filter
**before** the ranking is shown to the caller, reranks, builds the prompt
with the shared builder, calls the provider with the recorded responses, and
returns ``{"answer", "citations"}``.

The shared layer is given and must be **imported**, not copied:

- ``shared.retrieval`` -- ``embed``, ``buildCorpusIndex``, ``searchIndex``,
  ``rerank``, ``applyAccessFilter``, ``chunk``, ``loadCorpus``;
- ``shared.metrics`` -- ``recallAtK``, ``meanReciprocalRank``, ``ndcg``;
- ``shared.prompts`` -- ``buildPrompt``, ``estimateTokens``, ``promptHash``.

``provider.py`` is given: the recorded provider, and ``CONTEXT_MARKER``, which
separates the question from the retrieved documents in the user message.
``documents.py`` is yours: it reads the corpus.

## The order of operations, and why it is that order

.. code-block:: text

    question ─► embed ─► searchIndex(filter = access rule) ─► rerank ─► prompt ─► provider
                                                ▲
                                                └── the denied documents were never scored

The filter is a **filter on the index**, not a filter on the output. A
document the user may not read is never scored, never ranked and never reaches
the prompt. Filtering afterwards -- retrieving everything and hiding what the
user may not see -- would put the document in the model's context, which is
exactly the leak the rule exists to prevent.

## The recommender is part of the project, not a separate script

Given a document the user is reading, ``recommend()`` returns the related
articles by embedding similarity, filtered by the **same** access groups. A
reader who may not read a document must not see it suggested either: a
recommendation is a disclosure.

## The gold answer never reaches a model input

The service sends the question and the retrieved chunks. It does not send the
question's ``reference_answer``, its ``relevant_doc_ids`` or its split.

## The steps

  1. ``prompt_parts()``: the prompt template, with the instructions only: the
     retrieved documents go in the user message, after ``CONTEXT_MARKER``
  2. ``answer()``: embed, search **with the filter on**, rerank, build the
     prompt, call the provider, and return the answer with its citations
  3. ``may_read()``: the permission rule, applied to one document
  4. ``recommend()``: the related articles, filtered by the same rule
  5. ``measure()``: the retrieval metrics on the held-out split

Check with ``uv run project C``.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import TypedDict  # pyright: ignore[reportUnusedImport]  (Any is for step 2)

# The shared layers, imported rather than copied.
_CODE = Path(__file__).resolve().parents[3]
if str(_CODE) not in sys.path:
    sys.path.insert(0, str(_CODE))

# Lab 07's reference provider layer, imported rather than copied.
_LAB07 = _CODE / "labs" / "07" / "solution"
if str(_LAB07) not in sys.path:
    sys.path.insert(0, str(_LAB07))

from chatkit import Provider  # pyright: ignore[reportUnusedImport]  (Message is for step 2)
from documents import KestrelDocument, KestrelUser

from shared.prompts import BuiltPrompt, PromptParts
from shared.retrieval import AccessFilterOptions

#: The prompt id this project registers its template under.
PROMPT_ID = "docsqa.kestrel"


class Citation(TypedDict):
    """One citation: the document the answer came from, and the chunk in it."""

    documentId: str
    chunkId: str
    title: str
    snippet: str
    score: float


class DocsQaAnswer(TypedDict):
    """One answer: the text and the documents it came from."""

    answer: str
    citations: list[Citation]
    prompt: BuiltPrompt


class RelatedArticle(TypedDict):
    """One related article."""

    documentId: str
    title: str
    score: float


class DocsQaError(Exception):
    """A request the caller got wrong."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


class RelatedFixtureEntry(TypedDict, total=False):
    """One entry of the recorded related-articles table."""

    documentId: str
    relatedDocIds: list[str]
    crossGroupDocumentId: str


#: How many candidates the retrieval keeps before the reranker runs.
CANDIDATE_K = 8
#: How many chunks the answer cites.
CITATION_K = 3
#: How many related articles the recommender returns by default.
RELATED_K = 3
#: The answer when nothing was retrieved for this reader. No model is asked.
NO_ANSWER = "The documents available to you do not answer this question."
#: The chunk size the shared chunker uses for a document.
CHUNK_SIZE = 800


def prompt_parts() -> PromptParts:
    """The prompt template: the instructions the service controls, and nothing else.

    It has no context part. The retrieved documents are untrusted data, so they
    travel in the user message, after ``CONTEXT_MARKER``. It has no examples part
    either: the natural example is a Kestrel question with its reference answer,
    and that would put a gold answer in front of the model.
    """
    # TODO step 1: return the template's role, task, constraints and output
    # format, with no context part and no examples part.
    raise NotImplementedError("TODO step 1: write the prompt template")


#: The recorded related articles.
#:
#: Two entries, both measured with the shared similarity over the shipped
#: corpus and both frozen here so the acceptance test compares the service
#: with a known answer.
#:
#: - ``KES-DOC-001`` (Platform service map) is related to the documents about
#:   structured logs, the Atlas release and the retrieval authorization: the
#:   platform's own machinery.
#: - ``KES-DOC-008`` (Platform retrieval authorization) is related to the
#:   documents about the Atlas release, the platform service map and the
#:   ingestion checklist.
#:
#: The ``crossGroupDocumentId`` names a document the similarity ranks but the
#: reader may not see: ``KES-DOC-035`` and ``KES-DOC-034`` are Commerce documents
#: in the ``security`` group, and the platform reader holds neither the Commerce
#: tenant nor the security group. The recommender must not suggest them.
RELATED_FIXTURE: list[RelatedFixtureEntry] = [
    {
        "documentId": "KES-DOC-001",
        "relatedDocIds": ["KES-DOC-013", "KES-DOC-003", "KES-DOC-008"],
        "crossGroupDocumentId": "KES-DOC-035",
    },
    {
        "documentId": "KES-DOC-008",
        "relatedDocIds": ["KES-DOC-003", "KES-DOC-001", "KES-DOC-010"],
        "crossGroupDocumentId": "KES-DOC-034",
    },
]


class DocsQaService:
    """The docs Q&A service and the recommender."""

    def __init__(
        self,
        provider: Provider,
        price_per_million_tokens: float = 0.0,
    ) -> None:
        self.provider = provider
        self.price = price_per_million_tokens
        #: Every answer this service has given, in order.
        self.log: list[DocsQaAnswer] = []

    def access_rule(self, user: KestrelUser) -> AccessFilterOptions:
        """The permission rule, as a filter on the index.

        The rule is the Kestrel one: the caller must be in the document's
        tenant **and** share at least one access group with it. There is no
        administrator and no wildcard: a caller with no groups may read
        nothing.
        """
        # TODO step 1: return the rule as the shared layer's filter options:
        # the user's tenant, and no required groups (the document's own groups
        # apply).
        raise NotImplementedError("TODO step 1: build the access rule")

    def may_read(self, user: KestrelUser, document: KestrelDocument) -> bool:
        """May this user read this document?

        The same rule the retrieval uses, applied to one document, so the
        acceptance test can check all 400 access-control cases against the
        service itself rather than against a copy of the rule.
        """
        # TODO step 3: build a candidate for the document and pass it through
        # the shared applyAccessFilter with the user's groups and the user's
        # tenant.
        raise NotImplementedError(
            f"TODO step 3: decide whether {user['id']} may read {document['id']}"
        )

    def answer(self, question_text: str, user: KestrelUser) -> DocsQaAnswer:
        """Answer a question for a user.

        The steps, in this order:

        1. embed the question with the shared layer;
        2. search the shared corpus index **with the access filter on**, so a
           document the user may not read is never scored;
        3. rerank the survivors with the trained ``shared.reranker`` model;
        4. build the prompt with the shared builder;
        5. call the provider and return the answer with its citations. When
           nothing was retrieved for this reader, do not call it: the answer
           is ``NO_ANSWER``.
        """
        # TODO step 2: embed the question, search the corpus index with the
        # access filter on, rerank, chunk each cited document with the shared
        # chunker, build the prompt, and call the provider with two messages:
        # the prompt as the system message, and the question, CONTEXT_MARKER
        # and the retrieved chunks as the user message. Return the answer with
        # its citations.
        raise NotImplementedError(f"TODO step 2: answer {question_text!r}")

    def recommend(
        self,
        document_id: str,
        user: KestrelUser,
        k: int = RELATED_K,
    ) -> list[RelatedArticle]:
        """The related articles for a document the user is reading.

        The related articles are the documents nearest the read one by
        embedding similarity -- the shared similarity, over the shared corpus.
        They are then filtered by the **same** access rule the answer path
        uses, and the filter runs before the list is shown: a document the
        user may not read is not suggested. A recommendation is a disclosure.
        """
        # TODO step 4: search the corpus index for the read document's own
        # corpus text, with the same access filter on and the read document
        # itself excluded, and return the first k survivors. A document that the
        # user may not read gets the 404 of an unknown one.
        raise NotImplementedError(f"TODO step 4: recommend articles for {document_id}")

    def related_fixture(self) -> list[RelatedFixtureEntry]:
        """The related-articles fixture: the recorded, measured result.

        This method is given.

        The recommender's output is a measurement of the shared similarity over
        the shipped corpus, so the acceptance test checks it against a
        recorded table rather than against the service's own output. The table
        is the result the shared layer produced, frozen.
        """
        return [RelatedFixtureEntry(**entry) for entry in RELATED_FIXTURE]
