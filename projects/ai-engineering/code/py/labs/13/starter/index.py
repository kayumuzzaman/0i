"""Lab 13 · vector databases.

Three pieces:

1. ``build_index`` / ``search_index`` / ``apply_access_filter`` — the exact
   vector index, the top-k search and the permission filter. These come
   straight from the shared retrieval layer (``../retrieval.py``, R24) and
   are already wired up below: Chapter 13's job is not to reimplement them,
   it is to put a real database behind the same search.
2. ``pgvector_schema`` / ``pgvector_query`` — the SQL that creates the
   pgvector table and the SQL that searches it.
3. ``PGVectorStore`` — the same search behind LangChain's ``VectorStore``
   interface.

YOUR TASK: implement the two SQL functions and the store (piece 2 and 3).
The signatures and the error types are fixed by the docstrings below and by
the checkpoint tests; the starter raises ``NotImplementedError`` for them.

## The shared layer

The retrieval layer lives in ``../retrieval.py``, which is the single import
site for this chapter. Do not write a second copy of the index, the search
or the access filter here — call the ones already imported below.

The TypeScript twin lives in ``code/ts/labs/13/starter/index.ts`` and the two
agree name for name and value for value.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any, TypedDict

from langchain_core.documents import Document
from langchain_core.vectorstores import VectorStore

# Already the real, shared implementation (R24): not a stub, not a copy.
from retrieval import (
    DIMENSIONS,
    ScoredId,
    VectorIndex,
    apply_access_filter,
    build_corpus_index,
    build_index,
    cosine_similarity,
    embed,
    load_corpus,
    search_index,
)

__all__ = [
    "DIMENSIONS",
    "PGDocument",
    "PGVectorStore",
    "PGVectorStoreOptions",
    "PgRunner",
    "ScoredId",
    "VectorIndex",
    "apply_access_filter",
    "build_corpus_index",
    "build_index",
    "cosine_similarity",
    "embed",
    "load_corpus",
    "pgvector_query",
    "pgvector_schema",
    "search_index",
]


def pgvector_schema() -> str:
    """The SQL that creates the pgvector table.

    The statements, in order:

    1. ``CREATE EXTENSION IF NOT EXISTS vector;``
    2. A table ``kestrel_ch13_documents`` with:
       - ``id text PRIMARY KEY``
       - ``title text NOT NULL``
       - ``body text NOT NULL``
       - ``embedding vector(64) NOT NULL`` (``shared.retrieval.DIMENSIONS`` is 64)
       - ``access_groups text[] NOT NULL``
       - ``tenant_id text NOT NULL``
    3. An HNSW index over ``embedding``, using the cosine operator class:
       ``CREATE INDEX ... USING hnsw (embedding vector_cosine_ops);``

    The SQL is returned as one string, with the statements separated by
    semicolons and a newline. It is a constant: the lab never interpolates a
    value into it.
    """
    raise NotImplementedError("Implement pgvector_schema")


def pgvector_query() -> str:
    """The SQL that searches the pgvector table.

    The query is::

        SELECT id, title, body, 1 - (embedding <=> $1::vector) AS score
        FROM kestrel_ch13_documents
        WHERE tenant_id = $3::text AND access_groups && $2::text[]
        ORDER BY embedding <=> $1::vector
        LIMIT $4;

    The ``<=>`` operator is pgvector's cosine **distance**. The score is
    ``1 - distance``, so it is the cosine **similarity**: higher is nearer, and
    it is the same number the in-process search computes. ``title`` and
    ``body`` travel with the row so the LangChain store can build a
    ``Document`` without a second query.

    The tenant check is required: a group-only predicate leaks documents from
    other tenants that share the reader's groups. The four parameters are the
    query vector, the reader's access groups, the reader's tenant and the
    number of results. The SQL is returned as a constant with ``$1`` to
    ``$4`` as placeholders; the values are passed separately, so nothing is
    ever interpolated into the string.
    """
    raise NotImplementedError("Implement pgvector_query")


#: The runner that executes the SQL.
PgRunner = Callable[[str, list[str | int | list[str]]], Awaitable[list[dict[str, object]]]]


class PGVectorStoreOptions(TypedDict, total=False):
    """The options the store is built with.

    ``tenantId`` is required at run time: without it the SQL would match rows
    in every tenant that shares the reader's groups.
    """

    run: PgRunner
    embed: Callable[[str], list[float]]
    tenantId: str
    groups: list[str]


class PGDocument(TypedDict):
    """One document the store returns."""

    id: str
    text: str
    score: float


class PGVectorStore(VectorStore):
    """A LangChain-compatible vector store over pgvector.

    ``PGVectorStore`` implements LangChain's ``VectorStore`` interface, so it
    can be handed to a retriever or to a chain. It holds a connection runner:
    a function that takes SQL and its parameters and returns the rows, so the
    store itself never opens a socket and the tests can run it against a
    recording.

    The runner is async and the two methods below are not: LangChain's
    ``similarity_search`` blocks, so run the coroutine with ``asyncio.run``.
    Each row becomes a ``Document`` with the row's ``id``, its ``body`` as
    ``page_content`` and its ``title`` in the metadata.

    The TypeScript twin uses ``@langchain/core``'s ``VectorStore`` base class.
    """

    def __init__(self, options: PGVectorStoreOptions) -> None:
        raise NotImplementedError("Implement PGVectorStore")

    def similarity_search(self, query: str, k: int = 4, **kwargs: Any) -> list[Document]:
        """The documents nearest to ``query``, nearest first."""
        raise NotImplementedError("Implement PGVectorStore.similarity_search")

    def similarity_search_with_score(
        self, query: str, k: int = 4, **kwargs: Any
    ) -> list[tuple[Document, float]]:
        """The documents nearest to ``query``, with their scores, nearest first."""
        raise NotImplementedError("Implement PGVectorStore.similarity_search_with_score")

    @classmethod
    def from_texts(
        cls,
        texts: list[str],
        embedding: Any,
        metadatas: list[dict[str, Any]] | None = None,
        *,
        ids: list[str] | None = None,
        **kwargs: Any,
    ) -> PGVectorStore:
        """The store is read-only in this lab, so there is nothing to build. Given."""
        raise NotImplementedError("PGVectorStore is read-only in this lab")
