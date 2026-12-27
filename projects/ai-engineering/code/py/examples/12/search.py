"""EXAMPLE: semantic search over the Kestrel documents.

The corpus, the vectors and the arithmetic all come from the book's one
shared retrieval layer, ``code/py/shared/retrieval``. This file only *calls*
it: ``embed`` looks a text up in the shipped corpus and ``retrieve`` ranks
the documents against it. There is no private copy of the similarity here, so
the number this prints is the number Chapter 13, Chapter 14, Chapter 15 and
Project C print for the same query.

Run it with ``uv run python examples/12/search.py``. The output is recorded
in ``search.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import sys
from pathlib import Path

#: ``code/py`` itself, so ``shared.retrieval`` imports by name.
PY_ROOT = Path(__file__).resolve().parent.parents[1]
if str(PY_ROOT) not in sys.path:
    sys.path.insert(0, str(PY_ROOT))

from shared.retrieval import buildCorpusIndex, cosineSimilarity, embed, retrieve

# region search
QUERY = "Which platform service delivers webhooks?"

vector = embed(QUERY)
index = buildCorpusIndex()
hits = retrieve(vector, index, {"k": 5})

print(f"Query: {QUERY}")
print(f"Vector: {len(vector)} dimensions")
print()
print("Top 5 documents:")
for hit in hits:
    print(f"  {hit['id']}  cosine {hit['score']:.4f}")
print()

# The similarity of a vector with itself is 1, and with its own negation is
# -1. That is the whole range cosine similarity has.
print(f"cosine(v, v) = {cosineSimilarity(vector, vector):.4f}")
print(f"cosine(v, -v) = {cosineSimilarity(vector, [-x for x in vector]):.4f}")
print()

# A text the corpus does not hold still gets a vector: ``embed`` hashes it with
# the same function that made every stored vector, so its scores are honest.
# No document is about signing keys, and the best match only shares words.
UNSEEN = "How do I rotate the signing key?"
unseen = embed(UNSEEN)
best = retrieve(unseen, index, {"k": 1})[0]
print(f"Unseen text, hashed like any other: {UNSEEN}")
print(f"  cosine {cosineSimilarity(vector, unseen):.4f} with the query's vector")
print(f"  best document {best['id']}  cosine {best['score']:.4f}")
# endregion search
