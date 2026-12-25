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

``documents.py`` and ``provider.py`` are given: the corpus and the recorded
provider.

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

  1. ``prompt_parts()``: the prompt template, with the context and nothing else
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


def prompt_parts(context: str) -> PromptParts:
    """The prompt template.

    The parts are the shared builder's parts, so the prompt comes out in the
    book's section order -- ROLE, TASK, CONTEXT, EXAMPLES, CONSTRAINTS, OUTPUT
    FORMAT -- and the same parts always hash to the same version. A part that
    is empty is left out, so the prompt carries no EXAMPLES section.

    The context is filled with the retrieved chunks and nothing else. The
    question's reference answer, its ``relevant_doc_ids`` and its split never
    appear anywhere in the prompt.

    **Why there is no worked example.** A worked example is a sample question
    and the answer it should get. The natural example to write is a Kestrel
    question, and its answer is that question's ``reference_answer``. Putting
    it in the prompt would put a gold answer in front of the model, which is
    exactly the leak this project is built to avoid.
    """
    # TODO step 1: return the template's parts, with the context in the
    # context part and no examples part at all.
    raise NotImplementedError("TODO step 1: write the prompt template")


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
        # chunker, build the prompt with the retrieved chunks as the context
        # and nothing else, call the provider, and return the answer with its
        # citations.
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
        # itself excluded, and return the first k survivors.
        raise NotImplementedError(f"TODO step 4: recommend articles for {document_id}")
