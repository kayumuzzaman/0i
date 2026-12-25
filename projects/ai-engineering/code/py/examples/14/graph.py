"""Chapter 14's second example: the RAG as a graph.

Run it with ``uv run python examples/14/graph.py``. The output is recorded
in ``graph.txt``, and the TypeScript twin prints the same lines.

**On the libraries.** The plan for this chapter asks for a "Try it" that runs
Haystack in the Python track and ``@mastra/rag`` in the TypeScript track.
Neither library is a dependency of this book, and the book's rule is that the
default answer to "we need a library" is **no library**: the vector search,
the chunker, the metrics and the index are all written in the book, which is
the point of the book. So this example writes the pipeline the way those
libraries write it -- **components**, a **pipeline** that connects them, and
a **run** that threads the state through -- with no dependency at all.

That is not a consolation prize. It is the shape you have to understand
before any of those libraries makes sense: a component takes something and
returns something, a pipeline says what runs after what, and a run is one
pass through the pipeline with one state. Haystack's ``Retriever`` and
``PromptBuilder`` are components; there a pipeline can also branch and loop,
and the ``DocumentStore`` is what the retriever reads. ``@mastra/rag``'s
chunking, vector query and generate are components. LangGraph's
``StateGraph`` is the same idea with a branch in it, and Exercise 14.3 builds
that one.

The components here are the book's own: the shared chunker, the shared
retrieval layer and the shared prompt builder. **Everything here is
offline.** The generation step replays a recording, so there is no network
call, no key and no provider.

The TypeScript twin is ``code/ts/examples/14/graph.ts``.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypedDict

# code/py goes on the path so `shared.prompts` imports by name when the
# example is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.prompts import BuiltPrompt, PromptParts, buildPrompt
from shared.retrieval import (
    IndexEntry,
    RetrieveOptions,
    ScoredId,
    buildCorpusIndex,
    chunk,
    embed,
    loadCorpus,
    retrieve,
)

GENERATION_FILE = (
    Path(__file__).resolve().parents[4]
    / "assets"
    / "data"
    / "chapter14-generation.js"
)

PREFIX = "window.CH14_GENERATION = "


def load_replies() -> list[dict[str, Any]]:
    source = GENERATION_FILE.read_text(encoding="utf-8").strip()
    start = source.find(PREFIX)
    if start == -1 or not source.endswith(";"):
        raise ValueError("chapter14-generation.js has an unexpected shape")
    payload = json.loads(source[start + len(PREFIX) : -1])
    return payload["replies"]


REPLIES: list[dict[str, Any]] = load_replies()

#: The reader this example answers for: ``kestrel-platform-reader`` from the
#: shipped users dataset. The access filter is part of the retriever, not a
#: display step: a document the reader may not read is never retrieved.
READER = {"tenantId": "kestrel-platform", "groups": ["engineering", "support"]}


class ComponentState(TypedDict):
    """The state one component receives and the state it returns."""

    question: str
    chunks: list[dict[str, Any]]
    prompt: BuiltPrompt | None
    answer: str


#: A component: it takes the state and returns the state.
#:
#: This is the whole idea behind every pipeline library in this space. The
#: component does not know what runs before it or after it; it only knows
#: what it takes and what it gives back.
Component = Callable[[ComponentState], ComponentState]


def retriever(state: ComponentState) -> ComponentState:
    """The retriever component: the shared retrieval layer, plus the chunker."""
    corpus = loadCorpus()
    index = buildCorpusIndex()
    granted = set(READER["groups"])

    def _may_read(entry: IndexEntry) -> bool:
        return entry.get("tenantId") == READER["tenantId"] and bool(
            set(entry.get("accessGroups") or []) & granted
        )

    opts: RetrieveOptions = {"k": 3, "filter": _may_read}
    results: list[ScoredId] = retrieve(embed(state["question"]), index, opts)
    chunks: list[dict[str, Any]] = []
    for result in results:
        document = next(
            (entry for entry in corpus["documents"] if entry["id"] == result["id"]),
            None,
        )
        pieces = (
            chunk(
                document["text"],
                {"chunkSize": 400, "overlap": 80, "documentId": document["id"]},
            )
            if document
            else []
        )
        first = pieces[0] if pieces else None
        chunks.append(
            {
                "id": first["id"] if first else f"{result['id']}-0",
                "docId": result["id"],
                "text": first["text"] if first else (document["text"] if document else ""),
                "score": result["score"],
            }
        )
    return {**state, "chunks": chunks}


def prompt_builder(state: ComponentState) -> ComponentState:
    """The prompt builder component: the shared prompt builder."""
    parts: PromptParts = {
        "role": "You are the Kestrel support assistant.",
        "task": (
            "Answer the question using only the retrieved context. If the "
            "context does not answer it, say so.\n\n"
            f"Question: {state['question']}"
        ),
        "context": "\n\n".join(
            f"[{item['id']}]\n{item['text']}" for item in state["chunks"]
        ),
        "constraints": [
            "Use only the retrieved context.",
            "Cite the id of every chunk you used, in square brackets.",
            "Say so plainly when the context does not answer the question.",
        ],
        "outputFormat": "A short paragraph, with the chunk ids in square brackets.",
    }
    return {**state, "prompt": buildPrompt(parts)}


def generator(state: ComponentState) -> ComponentState:
    """The generator component: the recorded generation, replayed."""
    reply = next(
        (entry for entry in REPLIES if entry["question"] == state["question"]),
        None,
    )
    if reply is None:
        raise ValueError(
            f"no recording for that question: {state['question']}. "
            "The example replays recordings; it does not call a model."
        )
    return {**state, "answer": reply["answer"]}


#: The pipeline: the components, in the order they run.
PIPELINE: list[tuple[str, Component]] = [
    ("retriever", retriever),
    ("promptBuilder", prompt_builder),
    ("generator", generator),
]


def run(question: str) -> ComponentState:
    """One pass through the pipeline, threading one state through it."""
    state: ComponentState = {
        "question": question,
        "chunks": [],
        "prompt": None,
        "answer": "",
    }
    for _name, component in PIPELINE:
        state = component(state)
    return state


question = REPLIES[0]["question"] if REPLIES else ""
result = run(question)

print("Pipeline")
print("--------")
for index, (name, _component) in enumerate(PIPELINE):
    print(f"{index + 1}. {name}")
print()
print("Question")
print("--------")
print(question)
print()
print("Retrieved chunks")
print("----------------")
for item in result["chunks"]:
    print(f"{item['id']}\t{item['score']:.6f}\t{item['text'][:44]}")
print()
print("Prompt")
print("------")
print(f"{result['prompt']['tokens'] if result['prompt'] else 0} tokens")
print()
print("Answer")
print("------")
print(result["answer"])
