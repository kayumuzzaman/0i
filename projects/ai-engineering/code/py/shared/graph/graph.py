# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownParameterType=false, reportUnknownArgumentType=false, reportUnknownLambdaType=false, reportUntypedBaseClass=false, reportInvalidTypeForm=false

"""Shared Graph Adapter (Python track).

A thin, typed layer over the real ``langgraph`` runtime. Nothing in this module
re-implements a graph engine: state channels, reducers, edges, checkpoints,
interrupts, streaming and subgraphs are all executed by LangGraph. The adapter
only gives the book one stable, typed surface so a chapter, a lab or a project
can build a graph the same way in both tracks.

Model behaviour is injected at a typed seam by the caller (``shared.agents``),
so a graph can run offline against a recorded fixture with no network call and
no model download. Names are snake_case to match the Python house style; the
TypeScript twin lives in ``shared/graph/graph.ts``.

``langgraph`` ships no type stubs, so the file-level pyright directive above
suppresses only diagnostics that leak through its untyped API; our own types
are still fully checked.

Language-level difference (harmless here): the TypeScript ``Annotation``
defaults give ``status="running"`` and ``maxSteps=10`` when those channels are
absent, while Python's ``last_value`` channels read back as ``status=""`` and
``maxSteps=0``. Callers that depend on either set them explicitly in the input
state; no recorded chapter output depends on the defaults.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from typing import Annotated, Any, TypedDict, cast

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

__all__ = [
    "END",
    "START",
    "AgentGraphState",
    "Command",
    "GraphCheckpointer",
    "MemoryCheckpointer",
    "append_messages",
    "create_graph",
    "fork_from",
    "graph_history",
    "interrupt",
    "last_value",
    "resume_graph",
    "stream_graph",
    "thread_config",
]


def append_messages(left: list[Any] | None, right: list[Any] | None) -> list[Any]:
    """Append reducer: parallel node updates accumulate instead of overwriting."""
    return list(left or []) + list(right or [])


def last_value(left: Any, right: Any) -> Any:
    """Last-write-wins reducer for scalar channels."""
    return right if right is not None else left


class AgentGraphState(TypedDict, total=False):
    """The book's typed state: `messages` appends, scalars overwrite."""

    messages: Annotated[list[dict[str, Any]], append_messages]
    step: Annotated[int, last_value]
    lastNode: Annotated[str, last_value]
    status: Annotated[str, last_value]
    maxSteps: Annotated[int, last_value]


#: The checkpointer interface every durable implementation must satisfy.
GraphCheckpointer = InMemorySaver


class MemoryCheckpointer(InMemorySaver):
    """Real in-memory checkpointer from LangGraph.

    It implements the same ``BaseCheckpointSaver`` interface a Postgres
    checkpointer implements, so swapping backends is a one-line change at
    ``compile(checkpointer=...)``.
    """


def create_graph(
    schema: type,
    nodes: dict[str, Callable[..., Any]],
    edges: Iterable[tuple[str, str]],
    conditional_edges: dict[str, Callable[..., str]] | None = None,
    entry: str | None = None,
    checkpointer: GraphCheckpointer | None = None,
) -> Any:
    """Build and compile a real LangGraph graph.

    A compiled graph returned here is itself a valid node action, so passing
    one graph as a value in ``nodes`` nests it as a subgraph.
    """
    builder: Any = StateGraph(schema)
    first_entry = entry or next(iter(nodes), None)
    if first_entry is None:
        raise ValueError("create_graph needs at least one node")

    for name, action in nodes.items():
        builder.add_node(name, action)
    builder.add_edge(START, first_entry)
    for from_node, to_node in edges:
        builder.add_edge(from_node, to_node)
    for from_node, router in (conditional_edges or {}).items():
        builder.add_conditional_edges(from_node, router)

    compiled = builder.compile(checkpointer=checkpointer)
    if checkpointer is None:
        # Match the TypeScript runtime: interrupt() without a checkpointer must
        # fail closed rather than returning a state that can never be resumed.
        original_invoke = compiled.invoke

        def guarded_invoke(*args: Any, **kwargs: Any) -> Any:
            result = original_invoke(*args, **kwargs)
            if isinstance(result, dict) and "__interrupt__" in result:
                raise ValueError(
                    "No checkpointer set: an interrupt cannot pause without one"
                )
            return result

        compiled.invoke = guarded_invoke
    return compiled


def thread_config(thread_id: str, checkpoint_id: str | None = None) -> dict[str, Any]:
    """A LangGraph config addressed by thread id (and optionally checkpoint id)."""
    return {
        "configurable": {
            "thread_id": thread_id,
            **({"checkpoint_id": checkpoint_id} if checkpoint_id else {}),
        }
    }


def graph_history(graph: Any, thread_id: str) -> list[Any]:
    """Checkpoint history for a thread, oldest first."""
    snapshots = list(graph.get_state_history(thread_config(thread_id)))
    snapshots.reverse()
    return snapshots


def resume_graph(graph: Any, thread_id: str, value: Any) -> AgentGraphState:
    """Resume an interrupted graph with a value delivered to ``interrupt()``."""
    if getattr(graph, "checkpointer", None) is None:
        raise ValueError("No checkpointer set: cannot resume without one")
    return cast(
        AgentGraphState,
        graph.invoke(Command(resume=value), config=thread_config(thread_id)),
    )


def fork_from(
    graph: Any,
    thread_id: str,
    node: str,
    values: dict[str, Any],
) -> dict[str, Any]:
    """Time travel: fork a branch from the checkpoint left by ``node``.

    ``update_state`` creates a new child checkpoint and makes it the thread
    head; ``invoke(None, ...)`` then continues from that node's successor.
    """
    checkpoint = next(
        (
            snap
            for snap in reversed(graph_history(graph, thread_id))
            if cast(dict[str, Any], snap.values).get("lastNode") == node
        ),
        None,
    )
    if checkpoint is None:
        raise ValueError(f"No checkpoint for node {node} in thread {thread_id}")
    return cast(
        dict[str, Any],
        graph.update_state(checkpoint.config, values, as_node=node),
    )


def stream_graph(
    graph: Any,
    input_state: Any,
    thread_id: str,
    stream_mode: str = "updates",
) -> list[Any]:
    """Consume a real LangGraph stream into a list of events."""
    return list(
        graph.stream(
            input_state,
            config=thread_config(thread_id),
            stream_mode=stream_mode,
        )
    )
