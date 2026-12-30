"""EXAMPLE: searching a vector index, with and without pgvector.

Everything printed here is produced by the book's **shared retrieval layer** --
``code/py/shared/retrieval/`` -- and by the shared metrics module. The corpus
is the Kestrel one the book ships: 40 documents and 100 labelled questions,
with their vectors precomputed. Nothing is embedded at run time and nothing
calls a network.

Run it::

    uv run python examples/13/search.py

The TypeScript twin is ``code/ts/examples/13/search.ts``; the two print the
same lines, so the recording in ``search.txt`` holds for both.
"""

from __future__ import annotations

import sys
from pathlib import Path

# code/py goes on the path so `shared.retrieval` imports by name when the
# example is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.metrics.metrics import mean_reciprocal_rank, recall_at_k
from shared.retrieval.retrieval import (
    build_corpus_index,
    embed,
    load_corpus,
    search_index,
)

#: The SQL that creates the pgvector table.
#:
#: It is the schema the lab's ``pgvector_schema()`` returns, written out
#: here because the chapter shows it. The 64 dimensions are the corpus's own:
#: ``DIMENSIONS`` in the shared layer.
#:
#: The lines are joined rather than written as one literal because the SQL
#: reads better a line at a time. That is the same shape the TypeScript twin
#: uses, so the two tracks show the reader the same SQL.
SCHEMA = "\n".join(  # noqa: FLY002
    [
        "CREATE EXTENSION IF NOT EXISTS vector;",
        "CREATE TABLE IF NOT EXISTS kestrel_ch13_documents (",
        "  id text PRIMARY KEY,",
        "  title text NOT NULL,",
        "  body text NOT NULL,",
        "  embedding vector(64) NOT NULL,",
        "  access_groups text[] NOT NULL,",
        "  tenant_id text NOT NULL",
        ");",
        "CREATE INDEX IF NOT EXISTS kestrel_ch13_documents_embedding_hnsw",
        "  ON kestrel_ch13_documents USING hnsw (embedding vector_cosine_ops);",
    ]
)

#: The SQL that searches it.
#:
#: ``<=>`` is pgvector's cosine **distance**, so the score is ``1 - distance``:
#: the cosine **similarity**, the same number the in-process search computes.
#: The tenant is checked as well as the groups: a group-only predicate would
#: match rows belonging to other tenants.
QUERY = "\n".join(  # noqa: FLY002
    [
        "SELECT id, title, body, 1 - (embedding <=> $1::vector) AS score",
        "FROM kestrel_ch13_documents",
        "WHERE tenant_id = $3::text AND access_groups && $2::text[]",
        "ORDER BY embedding <=> $1::vector",
        "LIMIT $4;",
    ]
)

#: The question the example searches for.
QUESTION = "How long is a Kestrel export download link valid?"

#: The reader's access groups, and the tenant the reader is in.
GROUPS = ["engineering", "support"]
TENANT = "kestrel-platform"

# region search
corpus = load_corpus()
index = build_corpus_index()

print("EXAMPLE data: the shipped Kestrel corpus, with precomputed vectors.")
print("shared/retrieval holds the embedding, the similarity and the index.")
print()
print(f"Documents in the corpus: {len(corpus['documents'])}")
print(f"Questions in the corpus: {len(corpus['questions'])}")
print()

# The embedding is a lookup over the corpus's own precomputed vectors. No
# model runs here.
query = embed(QUESTION)
print(f"Query: {QUESTION}")
print(
    f"Embedding: a lookup over {len(corpus['documents'])} precomputed vectors"
)
print()

print("The exact search, over every document:")
all_hits = search_index(index, query, 3)
for position, hit in enumerate(all_hits):
    print(f"  {position + 1}. {hit['id']}  score {float(hit['score']):.4f}")
print()

print(f"Documents kept for the reader in {TENANT} with {', '.join(GROUPS)}:")
kept = search_index(
    index,
    query,
    40,
    lambda entry: (
        # A document with no tenant belongs to nobody, so it is not kept either.
        entry.get("tenantId") == TENANT
        and any(group in GROUPS for group in (entry.get("accessGroups") or []))
    ),
)
print(f"  {len(kept)} of {len(index['ids'])} documents")
for position, hit in enumerate(kept[:3]):
    print(f"  {position + 1}. {hit['id']}  score {float(hit['score']):.4f}")
print()

# The metrics come from the shared metrics module, over the held-out split.
test_split = [
    question for question in corpus["questions"] if question["split"] == "test"
]
ranked = [
    {
        "ranked": [
            str(hit["id"]) for hit in search_index(index, question["vector"], 5)
        ],
        "relevant": list(question["relevantDocIds"]),
    }
    for question in test_split
]
print(f"Measured on the held-out test split ({len(ranked)} questions):")
print(f"  recall@5  {recall_at_k(ranked, 5):.4f}")
print(f"  MRR       {mean_reciprocal_rank(ranked):.4f}")
print()

print("The same search in SQL, with pgvector:")
print(SCHEMA)
print()
print(QUERY)
# endregion search
