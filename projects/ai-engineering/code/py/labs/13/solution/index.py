"""Lab 13 · vector databases — the solution.

Three pieces:

1. ``build_index`` / ``search_index`` / ``apply_access_filter`` — the exact
   vector index, the top-k search and the permission filter over the shipped
   Kestrel corpus. These are the shared layer's own functions, re-exported:
   see ``../retrieval.py``.
2. ``pgvector_schema`` / ``pgvector_query`` — the SQL that creates the
   pgvector table and the SQL that searches it.
3. ``PGVectorStore`` — the same search behind LangChain's ``VectorStore``
   interface.

The retrieval layer comes from ``../retrieval.py``, which is the single
import site for the shared layer (R24). Nothing here reimplements the
index, the search or the filter.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any, Required, TypedDict

from langchain_core.documents import Document
from langchain_core.vectorstores import VectorStore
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
    2. ``SET search_path TO public, kestrel_seed;`` — ``make seed`` installs
       the vector extension in ``kestrel_seed``, so the type needs that schema
       on the path; before seeding, ``CREATE EXTENSION`` puts it in ``public``.
    3. A table ``kestrel_ch13_documents`` with:
       - ``id text PRIMARY KEY``
       - ``title text NOT NULL``
       - ``body text NOT NULL``
       - ``embedding vector(64) NOT NULL``
       - ``access_groups text[] NOT NULL``
       - ``tenant_id text NOT NULL`` — part of the permission rule
    4. An HNSW index over ``embedding``, using the cosine operator class:
       ``CREATE INDEX ... USING hnsw (embedding vector_cosine_ops);``

    The embedding is 64-dimensional because that is the dimension the shared
    retrieval layer's corpus ships (``shared.retrieval.DIMENSIONS``); the
    table and the in-process index must agree on it or a row insert fails.

    The SQL is returned as one string, with the statements separated by
    semicolons and a newline. It is a constant: the lab never interpolates a
    value into it.
    """
    return "\n".join(
        [
            "CREATE EXTENSION IF NOT EXISTS vector;",
            "SET search_path TO public, kestrel_seed;",
            "CREATE TABLE IF NOT EXISTS kestrel_ch13_documents (",
            "  id text PRIMARY KEY,",
            "  title text NOT NULL,",
            "  body text NOT NULL,",
            f"  embedding vector({DIMENSIONS}) NOT NULL,",
            "  access_groups text[] NOT NULL,",
            "  tenant_id text NOT NULL",
            ");",
            "CREATE INDEX IF NOT EXISTS kestrel_ch13_documents_embedding_hnsw",
            "  ON kestrel_ch13_documents USING hnsw (embedding vector_cosine_ops);",
        ]
    )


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

    The tenant check is **not optional**: a group-only predicate lets a
    reader in one tenant see documents with the same groups in another
    tenant. The four parameters are the query vector, the reader's access
    groups, the reader's tenant and the number of results. The SQL is
    returned as a constant with ``$1`` to ``$4`` as placeholders; the values
    are passed separately, so nothing is ever interpolated into the string.
    """
    return (
        "SELECT id, title, body, 1 - (embedding <=> $1::vector) AS score\n"
        "FROM kestrel_ch13_documents\n"
        "WHERE tenant_id = $3::text AND access_groups && $2::text[]\n"
        "ORDER BY embedding <=> $1::vector\n"
        "LIMIT $4;"
    )


#: The runner that executes the SQL.
#:
#: It is a function, not a connection, so the store never opens a socket and
#: the tests can run it against a recording.
PgRunner = Callable[[str, list[str | int | list[str]]], Awaitable[list[dict[str, Any]]]]


class PGVectorStoreOptions(TypedDict, total=False):
    """The options the store is built with.

    ``run``, ``embed`` and ``tenantId`` are required; ``groups`` defaults to
    an empty list. A store with no tenant is refused: the SQL needs it.
    """

    run: Required[PgRunner]
    embed: Required[Callable[[str], list[float]]]
    tenantId: Required[str]
    groups: list[str]


class PGDocument(TypedDict):
    """One document the store returns."""

    id: str
    text: str
    score: float


class PGVectorStore(VectorStore):
    """A LangChain-compatible vector store over pgvector.

    ``PGVectorStore`` implements LangChain's ``VectorStore`` interface, so it
    can be handed to a retriever or to a chain.
    """

    def __init__(self, options: PGVectorStoreOptions) -> None:
        tenant = options.get("tenantId", "")
        if not tenant.strip():
            # Deny by construction: without a tenant the SQL would match rows
            # in every tenant that shares the reader's groups.
            raise ValueError("PGVectorStore needs the reader's tenantId")
        self.run: PgRunner = options["run"]
        self.embed: Callable[[str], list[float]] = options["embed"]
        self.groups: list[str] = options.get("groups", [])
        self.tenant_id: str = tenant

    async def _asimilarity_search_by_vector(
        self, query: list[float], k: int = 4, **kwargs: Any
    ) -> list[Document]:
        """The documents nearest to a query vector, nearest first.

        Named with a leading underscore and an ``a`` prefix so it is not
        mistaken for ``VectorStore.similarity_search_by_vector``, which is
        synchronous in the Python base class; this store's runner is async,
        so the public async methods below call this one instead.

        The four parameters (vector, groups, tenant and count) are handed to
        the runner separately, so no value is ever interpolated into the SQL.
        """
        rows = await self.run(
            pgvector_query(),
            [
                "[" + ",".join(str(value) for value in query) + "]",
                self.groups,
                self.tenant_id,
                k,
            ],
        )
        return [
            Document(
                id=str(row.get("id", "")),
                page_content=str(row.get("body", "")),
                metadata={"title": str(row.get("title", "")), "id": str(row.get("id", ""))},
            )
            for row in rows
        ]

    async def asimilarity_search(
        self, query: str, k: int = 4, **kwargs: Any
    ) -> list[Document]:
        """The documents nearest to ``query``, nearest first."""
        return await self._asimilarity_search_by_vector(self.embed(query), k, **kwargs)

    async def asimilarity_search_with_score(
        self, query: str, k: int = 4, **kwargs: Any
    ) -> list[tuple[Document, float]]:
        """The documents nearest to ``query``, with their scores, nearest first."""
        rows = await self.run(
            pgvector_query(),
            [
                "[" + ",".join(str(value) for value in self.embed(query)) + "]",
                self.groups,
                self.tenant_id,
                k,
            ],
        )
        return [
            (
                Document(
                    id=str(row.get("id", "")),
                    page_content=str(row.get("body", "")),
                    metadata={
                        "title": str(row.get("title", "")),
                        "id": str(row.get("id", "")),
                    },
                ),
                float(row.get("score", 0.0)),
            )
            for row in rows
        ]

    def similarity_search(self, query: str, k: int = 4, **kwargs: Any) -> list[Document]:
        """The documents nearest to ``query``, nearest first (blocking)."""
        import asyncio

        return asyncio.run(self.asimilarity_search(query, k, **kwargs))

    def similarity_search_with_score(
        self, query: str, k: int = 4, **kwargs: Any
    ) -> list[tuple[Document, float]]:
        """The documents nearest to ``query``, with their scores (blocking)."""
        import asyncio

        return asyncio.run(self.asimilarity_search_with_score(query, k, **kwargs))

    @classmethod
    async def afrom_texts(
        cls,
        texts: list[str],
        embedding: Any,
        metadatas: list[dict[str, Any]] | None = None,
        *,
        ids: list[str] | None = None,
        **kwargs: Any,
    ) -> PGVectorStore:
        """The store is read-only in this lab, so there is nothing to build."""
        raise NotImplementedError("PGVectorStore is read-only in this lab")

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
        """The store is read-only in this lab, so there is nothing to build."""
        raise NotImplementedError("PGVectorStore is read-only in this lab")
