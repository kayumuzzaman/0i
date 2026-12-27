"""Chapter 14's chunking example: one long passage, cut four ways, searched.

The Kestrel documents in ``corpus.json`` are 92 to 167 characters long, so at
any chunk size the labs use each of them is a single chunk, and the chunk
size cannot change anything there. This example uses the one passage the
book ships that is long enough to split: the 635-character demo passage
``KES-DOC-901`` that Figure 14.2 and the chunking playground draw (the text
is the one ``tools/precompute/chapter14-retrieval.py`` writes into
``assets/data/chapter14-corpus.js``; it is not one of Kestrel's 40 documents).

It cuts the passage with the shared chunker four ways, embeds **each chunk**
by its own words with the shared ``hashVector`` (so no stored vector is
borrowed), and asks one question. For each cut it prints the chunks, the
chunk the search ranks first, and whether that chunk holds the whole
sentence that answers the question. That last line is *evidence coverage*:
the right passage found is not the same as the right sentence handed over.

Run it with ``uv run python examples/14/chunking.py``. The output is recorded
in ``chunking.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import TypedDict

# code/py goes on the path so `shared.retrieval` imports by name when the
# example is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.retrieval import (
    ChunkOptions,
    ChunkStrategy,
    chunk,
    cosine_similarity,
    hashVector,
)


class Cut(TypedDict):
    """One way to cut the passage."""

    strategy: ChunkStrategy
    chunkSize: int
    overlap: int


PASSAGE = (
    "Kestrel platform service map, extended cut.\n"
    "Relay delivers webhooks to subscribed endpoints and retries on failure "
    "with backoff.\n"
    "Atlas accepts all inbound API traffic, enforces the tenant and "
    "access-group checks, and forwards a request only after both checks "
    "pass.\n"
    "Finch builds the document index that Chapter 13 searches: it reads the "
    "Commerce and Platform document stores, chunks each document, embeds "
    "the chunks and writes them to the shared vector index on a schedule.\n"
    "A reader who wants the whole platform in one paragraph should read this "
    "page twice: once for the three services, and once for how a request "
    "actually crosses them."
)

# region cuts
QUESTION = "Which service embeds the chunks and writes them to the vector index?"
#: The sentence that answers the question, as it stands in the passage.
ANSWER = PASSAGE[
    PASSAGE.index("Finch builds") : PASSAGE.index("schedule.") + len("schedule.")
]

CUTS: list[Cut] = [
    {"strategy": "fixed", "chunkSize": 120, "overlap": 40},
    {"strategy": "fixed", "chunkSize": 400, "overlap": 80},
    {"strategy": "fixed", "chunkSize": 500, "overlap": 80},
    {"strategy": "sentence", "chunkSize": 400, "overlap": 0},
]

print(
    "EXAMPLE data: the 635-character demo passage KES-DOC-901, not a Kestrel document."
)
print(
    f"Passage: {len(PASSAGE)} characters. Answer sentence: characters "
    f"{PASSAGE.index(ANSWER)}-{PASSAGE.index(ANSWER) + len(ANSWER)} ({len(ANSWER)} long)."
)
print(f"Question: {QUESTION}")
query = hashVector(QUESTION)
for cut in CUTS:
    options: ChunkOptions = {
        "strategy": cut["strategy"],
        "chunkSize": cut["chunkSize"],
        "overlap": cut["overlap"],
        "documentId": "KES-DOC-901",
    }
    chunks = chunk(PASSAGE, options)
    print()
    print(
        f"{cut['strategy']}, chunk size {cut['chunkSize']}, overlap {cut['overlap']}: "
        f"{len(chunks)} chunks"
    )
    for piece in chunks:
        whole = " (holds the whole answer)" if ANSWER in piece["text"] else ""
        print(f"  {piece['id']}  {piece['start']:>3}-{piece['end']:<3}{whole}")
    ranked = sorted(
        chunks,
        key=lambda piece: (
            -cosine_similarity(query, hashVector(piece["text"])),
            piece["index"],
        ),
    )
    top = ranked[0]
    score = cosine_similarity(query, hashVector(top["text"]))
    print(f"  ranked first: {top['id']} (cosine {score:.4f})")
    print(
        f"  the model is handed the whole answer: {'yes' if ANSWER in top['text'] else 'no'}"
    )
# endregion cuts
