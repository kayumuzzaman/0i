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

**YOUR CHANGE:** implement ``initial_state``, ``retrieve_node``,
``grade_node``, ``generate_node``, ``grade_edge``, ``build_graph`` and
``run_graph``.

The starter raises ``NotImplementedError`` everywhere, and it raises it from
the function bodies, so a reader who has not done the work yet sees the
exercise's own TODO rather than an import error.

The TypeScript twin is ``code/ts/exercises/14.3/starter/index.ts`` and the
two agree name for name and value for value.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypedDict

from shared.retrieval import (
    ScoredId,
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
    raise NotImplementedError(
        "not implemented yet: return the empty state with the question in it"
    )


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
    raise NotImplementedError(
        "not implemented yet: retrieve with shared.retrieval.retrieve and cut with shared.retrieval.chunk"
    )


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
    raise NotImplementedError(
        "not implemented yet: decide whether the best score reaches min_score"
    )


def generate_node(state: GraphState) -> dict[str, Any]:
    """The ``generate`` node.

    It builds the prompt with the shared prompt builder and replays the
    recorded reply. The recorded reply is a recording, not a model call: the
    lab needs no key and no network.
    """
    raise NotImplementedError(
        "not implemented yet: build the prompt with shared.prompts.buildPrompt and replay the recording"
    )


def grade_edge(
    state: GraphState, max_attempts: int = DEFAULT_MAX_ATTEMPTS
) -> str:
    """The conditional edge out of ``grade``.

    It is the decision the straight-line pipeline could not make. When the
    documents are good enough, the graph generates and finishes. When they
    are not, it retrieves again -- but only while it has attempts left. A
    graph that can loop forever will, given a question it cannot answer.
    """
    raise NotImplementedError(
        'not implemented yet: return "generate" or "retrieve"'
    )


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
    raise NotImplementedError(
        "not implemented yet: return the node table, the edges and the conditional edge"
    )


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
    raise NotImplementedError(
        "not implemented yet: walk the nodes and the edges until the graph finishes"
    )
