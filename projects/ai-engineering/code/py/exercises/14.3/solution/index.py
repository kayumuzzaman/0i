"""Exercise 14.3 · the RAG as a graph.

Lab 14 writes the RAG pipeline as a straight line: retrieve, then generate.
That is the right shape for a pipeline with no decisions in it, and it is the
wrong shape for the moment a decision appears. A retrieval that finds nothing
has to be told to stop. A citation that does not answer the question has to
be sent back for another look. Once the pipeline has a branch, "a list of
steps" stops being enough and the pipeline wants to be a **graph**: a set of
**nodes** that each take the **state** and return an update to it, and a set
of **edges** that say which node runs next.

This exercise builds that graph from scratch. It is the same shape LangGraph
draws -- ``StateGraph``, a state schema, nodes, edges and a conditional edge
-- and it is written out rather than imported, because the shape is the point
and a library call would hide it. Chapter 19 takes the same graph to the
real LangGraph library, and the node bodies there are the ones here.

**The graph.**

::

    START -> retrieve -> grade -> (hit)  -> generate -> END
                               -> (miss) -> retrieve   (back to the top)

- ``retrieve`` is the shared retrieval layer: embed the question, search the
  corpus index, keep the top ``k``.
- ``grade`` looks at the retrieved documents and decides whether they are
  good enough to answer the question. It is the node a straight-line
  pipeline does not have.
- ``generate`` builds the prompt with the shared prompt builder and replays
  the recorded reply.
- The edge between ``grade`` and ``generate`` is **conditional**: it looks at
  the state's ``attempts`` and ``enough`` and decides where to go next.

**The state** is one object that every node reads and every node returns an
update for. It carries the question, the retrieved documents, the
citations, the answer, the attempt count and the graph's own trace.

**The loop is bounded.** The graph retries at most ``max_attempts`` times and
then gives up and says so, because a graph that can loop forever is a graph
that will, given a question it cannot answer. A bounded retry with an
honest failure is the difference between a graph and a hang.

**Everything here is offline.** The generation step replays the recorded
replies in ``assets/data/chapter14-generation.js``, so there is no network
call, no key and no provider.

The TypeScript twin is ``code/ts/exercises/14.3/solution/index.ts`` and the
two agree name for name and value for value.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypedDict, cast

from shared.prompts.builder import BuiltPrompt, PromptParts, buildPrompt
from shared.retrieval import (
    ScoredId,
    buildCorpusIndex,
    chunk,
    embed,
    loadCorpus,
    retrieve,
)

GENERATION_FILE = (
    Path(__file__).resolve().parents[5]
    / "assets"
    / "data"
    / "chapter14-generation.js"
)

PREFIX = "window.CH14_GENERATION = "

# How many times the graph retries before it gives up.
DEFAULT_MAX_ATTEMPTS = 2

# The score a document has to reach for the graph to call it good enough.
DEFAULT_MIN_SCORE = 0.3

# How many documents the retrieval keeps.
DEFAULT_K = 3

# The answer when no attempt found documents that are good enough.
NO_ANSWER = "I could not find documents that answer this question."


class TraceStep(TypedDict):
    """One step the graph took."""

    node: str
    detail: str


class Citation(TypedDict):
    """One chunk the model would be handed."""

    docId: str
    chunkId: str
    text: str
    score: float


class GraphState(TypedDict):
    """The state the graph threads between its nodes."""

    question: str
    retrieved: list[ScoredId]
    citations: list[Citation]
    enough: bool
    attempts: int
    answer: str
    trace: list[TraceStep]


class GraphSpec(TypedDict):
    """The graph: the nodes, the edges and the order they run in."""

    nodes: dict[str, Callable[[GraphState], dict[str, Any]]]
    edges: list[dict[str, str]]
    conditionalEdges: list[dict[str, Any]]


def _load_replies() -> list[dict[str, Any]]:
    source = GENERATION_FILE.read_text(encoding="utf-8").strip()
    start = source.find(PREFIX)
    if start == -1 or not source.endswith(";"):
        raise ValueError("chapter14-generation.js has an unexpected shape")
    payload = json.loads(source[start + len(PREFIX) : -1])
    return payload["replies"]


#: Every recorded reply, in question-id order.
REPLIES: list[dict[str, Any]] = _load_replies()

#: Where the recordings came from, so the reader can say it out loud.
PROVENANCE: str = (
    "Chapter 14's recorded generation replies. EXAMPLE data, written by hand "
    "for this book and generated from the shared retrieval layer "
    "(code/py/shared/retrieval) and the shared measurement layer "
    "(code/py/shared/metrics). The vectors are the precomputed vectors the "
    "shared corpus ships: the embedding is a lookup over them, not a model "
    "running. Nothing here was captured from a live API, and nothing here is "
    "a measurement of a real model or of a real corpus."
)


def initial_state(question: str) -> GraphState:
    """The graph's state at the start of a run.

    Everything but the question is empty: the graph fills the rest in as it
    goes, node by node.
    """
    return {
        "question": question,
        "retrieved": [],
        "citations": [],
        "enough": False,
        "attempts": 0,
        "answer": "",
        "trace": [],
    }


def retrieve_node(
    state: GraphState, k: int = DEFAULT_K
) -> dict[str, Any]:
    """The ``retrieve`` node.

    It embeds the question with the shared embedder, searches the corpus
    index with the shared search, cuts each retrieved document into chunks
    with the shared chunker, and returns the documents and the chunks.

    The chunks it returns are the ones the model would be handed, so the
    citations come out of the retrieval rather than being invented
    afterwards.
    """
    corpus = loadCorpus()
    index = buildCorpusIndex()
    results = retrieve(embed(state["question"]), index, {"k": k})
    citations: list[Citation] = []
    for result in results:
        document = next(
            (entry for entry in corpus["documents"] if entry["id"] == result["id"]),
            None,
        )
        if document is None:
            continue
        pieces = chunk(
            document["text"],
            {"chunkSize": 400, "overlap": 80, "documentId": document["id"]},
        )
        first = pieces[0] if pieces else None
        citations.append(
            {
                "docId": result["id"],
                "chunkId": first["id"] if first else f"{result['id']}-0",
                "text": first["text"] if first else document["text"],
                "score": result["score"],
            }
        )
    return {
        "retrieved": results,
        "citations": citations,
        "attempts": state["attempts"] + 1,
        "trace": [
            *state["trace"],
            {
                "node": "retrieve",
                "detail": f"retrieved {len(results)} document"
                + ("" if len(results) == 1 else "s"),
            },
        ],
    }


def grade_node(
    state: GraphState, min_score: float = DEFAULT_MIN_SCORE
) -> dict[str, Any]:
    """The ``grade`` node.

    It looks at the retrieved documents and decides whether they are good
    enough to answer the question. The rule is deliberately simple: the best
    score has to reach ``min_score``. A graph that cannot tell "good enough"
    from "not good enough" cannot decide when to stop, and a stopping rule
    that cannot be measured cannot be improved.
    """
    best = state["retrieved"][0]["score"] if state["retrieved"] else 0.0
    enough = best >= min_score
    return {
        "enough": enough,
        "trace": [
            *state["trace"],
            {
                "node": "grade",
                "detail": (
                    f"the best document scored {best:.6f}, at or above {min_score}"
                    if enough
                    else f"the best document scored {best:.6f}, below {min_score}"
                ),
            },
        ],
    }


def generate_node(state: GraphState) -> dict[str, Any]:
    """The ``generate`` node.

    It builds the prompt with the shared prompt builder and replays the
    recorded reply. The recorded reply is a recording, not a model call: the
    lab needs no key and no network.

    When the attempts ran out and no document was good enough, it says so
    instead: an honest failure, and no prompt.
    """
    if not state["enough"]:
        attempts = state["attempts"]
        return {
            "answer": NO_ANSWER,
            "trace": [
                *state["trace"],
                {
                    "node": "generate",
                    "detail": f"gave up after {attempts} attempt" + ("" if attempts == 1 else "s"),
                },
            ],
        }
    parts: PromptParts = {
        "role": "You are the Kestrel support assistant.",
        "task": (
            "Answer the question using only the retrieved context. If the "
            "context does not answer it, say so.\n\n"
            f"Question: {state['question']}"
        ),
        "context": "\n\n".join(
            f"[{citation['chunkId']}]\n{citation['text']}"
            for citation in state["citations"]
        ),
        "constraints": [
            "Use only the retrieved context.",
            "Cite the id of every chunk you used, in square brackets.",
            "Say so plainly when the context does not answer the question.",
        ],
        "outputFormat": "A short paragraph, with the chunk ids in square brackets.",
    }
    prompt: BuiltPrompt = buildPrompt(parts)
    reply = next(
        (entry for entry in REPLIES if entry["question"] == state["question"]),
        None,
    )
    if reply is None:
        raise ValueError(
            f"no recording for that question: {state['question']}. "
            "The lab replays recordings; it does not call a model."
        )
    return {
        "answer": reply["answer"],
        "trace": [
            *state["trace"],
            {
                "node": "generate",
                "detail": f"answered from {prompt['tokens']} prompt tokens",
            },
        ],
    }


def grade_edge(
    state: GraphState, max_attempts: int = DEFAULT_MAX_ATTEMPTS
) -> str:
    """The conditional edge out of ``grade``.

    It is the decision the straight-line pipeline could not make. When the
    documents are good enough, the graph generates and finishes. When they
    are not, it retrieves again -- but only while it has attempts left. A
    graph that can loop forever will, given a question it cannot answer.
    """
    if state["enough"]:
        return "generate"
    if state["attempts"] >= max_attempts:
        return "generate"
    return "retrieve"


def build_graph(
    k: int = DEFAULT_K,
    min_score: float = DEFAULT_MIN_SCORE,
    max_attempts: int = DEFAULT_MAX_ATTEMPTS,
) -> GraphSpec:
    """The RAG graph.

    ``nodes`` is the node table, ``edges`` the fixed edges, and
    ``conditionalEdges`` the ones that depend on the state. This is the shape
    LangGraph's ``StateGraph`` takes, written out.
    """
    def _retrieve(state: GraphState) -> dict[str, Any]:
        return retrieve_node(state, k)

    def _grade(state: GraphState) -> dict[str, Any]:
        return grade_node(state, min_score)

    def _decide(state: GraphState) -> str:
        return grade_edge(state, max_attempts)

    return {
        "nodes": {
            "retrieve": _retrieve,
            "grade": _grade,
            "generate": generate_node,
        },
        "edges": [{"from": "retrieve", "to": "grade"}],
        "conditionalEdges": [
            {
                "from": "grade",
                "to": "generate",
                "decide": _decide,
            }
        ],
    }


def run_graph(
    question: str,
    k: int = DEFAULT_K,
    min_score: float = DEFAULT_MIN_SCORE,
    max_attempts: int = DEFAULT_MAX_ATTEMPTS,
) -> GraphState:
    """Run the graph and return the final state.

    The graph starts at ``retrieve``, follows the fixed edge to ``grade``,
    and then follows the conditional edge. The loop is bounded by
    ``max_attempts``, so the run always ends.
    """
    graph = build_graph(k, min_score, max_attempts)

    state = initial_state(question)
    node = "retrieve"
    # An attempt is two steps, retrieve and grade, and the attempt counter
    # bounds the loop, so the run always terminates.
    for _ in range(2 * max(1, max_attempts)):
        handler = graph["nodes"].get(node)
        if handler is None:
            raise ValueError(f"the graph has no node called {node}")
        state = cast("GraphState", {**state, **handler(state)})

        if node == "grade":
            edge = next(
                (e for e in graph["conditionalEdges"] if e["from"] == "grade"),
                None,
            )
            next_node = edge["decide"](state) if edge else "generate"
            if next_node == "generate":
                state = cast("GraphState", {**state, **graph["nodes"]["generate"](state)})
                return state
            node = "retrieve"
            continue

        fixed = next((edge for edge in graph["edges"] if edge["from"] == node), None)
        node = fixed["to"] if fixed else "generate"
    # The loop is bounded, so this is only reached when the graph is built
    # with a broken edge table.
    raise ValueError("the graph did not finish within its attempt budget")
