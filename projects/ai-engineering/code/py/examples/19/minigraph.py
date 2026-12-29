"""Chapter 19: a graph runtime small enough to read (Python track).

LangGraph's ideas, built by hand so they can be run and inspected offline: state
channels with reducers, nodes that return partial updates, direct and conditional
edges, super-steps, a checkpoint after every super-step, an interrupt that pauses a
node and a resume that runs it again, and a fork from an old checkpoint. This is a
model of the behaviour, not LangGraph's API; the chapter maps each part onto the
real library. Regions: runtime, reducers, rag, approval, fork.

The recorded "model" decisions are EXAMPLE replies keyed by the question; the
documents are the shipped Kestrel corpus. No network, key or model is involved.
Run: uv run python examples/19/minigraph.py. The output matches the TypeScript twin.
"""

from __future__ import annotations

import asyncio
import inspect
import json
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


# region runtime
START = "__start__"
END = "__end__"

Values = dict[str, Any]
Reducer = Callable[[Any, Any], Any]


@dataclass
class Channel:
    initial: Callable[[], Any]
    reducer: Reducer | None = None  # none: the update replaces the value


@dataclass
class Checkpoint:
    id: int
    parent: int | None
    step: int
    values: Values
    next: list[str]  # nodes to run next; empty means the run is complete
    interrupt: dict[str, Any] | None = None


class Interrupted(Exception):
    def __init__(self, node: str, payload: Any) -> None:
        super().__init__(node)
        self.node = node
        self.payload = payload


class NodeContext:
    def __init__(self, name: str, resume: tuple[bool, Any]) -> None:
        self._name = name
        self._resume = resume

    def interrupt(self, payload: Any) -> Any:
        """Pause the run here and hand `payload` to the caller; returns the resume value."""
        has_resume, value = self._resume
        if has_resume:
            return value
        raise Interrupted(self._name, payload)


NodeFn = Callable[[Values, NodeContext], Any]
Router = Callable[[Values], str]


class StateGraph:
    def __init__(self, channels: dict[str, Channel]) -> None:
        self.channels = channels
        self.nodes: dict[str, NodeFn] = {}
        self.edges: dict[str, list[str | Router]] = {}

    def add_node(self, name: str, fn: NodeFn) -> StateGraph:
        self.nodes[name] = fn
        return self

    def add_edge(self, source: str, target: str | Router) -> StateGraph:
        self.edges.setdefault(source, []).append(target)
        return self

    def compile(self, recursion_limit: int = 25) -> CompiledGraph:
        return CompiledGraph(self.channels, self.nodes, self.edges, recursion_limit)


class CompiledGraph:
    def __init__(self, channels: dict[str, Channel], nodes: dict[str, NodeFn],
                 edges: dict[str, list[str | Router]], limit: int) -> None:
        self.threads: dict[str, list[Checkpoint]] = {}  # the checkpointer, in memory
        self._channels, self._nodes, self._edges, self._limit = channels, nodes, edges, limit

    def _merge(self, values: Values, updates: list[tuple[str, Values]]) -> Values:
        """Merge updates into values, channel by channel, through each channel's reducer."""
        out = dict(values)
        writers: dict[str, str] = {}
        for node, update in updates:
            for key, value in update.items():
                channel = self._channels.get(key)
                if channel is None:
                    raise KeyError(f'node {node} wrote unknown channel "{key}"')
                if channel.reducer is None and key in writers:
                    raise ValueError(
                        f'"{writers[key]}" and "{node}" both wrote "{key}" in one step; give "{key}" a reducer'
                    )
                writers[key] = node
                out[key] = channel.reducer(out[key], value) if channel.reducer else value
        return out

    def _successors(self, node: str, values: Values) -> list[str]:
        targets = [e if isinstance(e, str) else e(values) for e in self._edges.get(node, [])]
        return [t for t in targets if t != END]

    def _save(self, thread: str, **fields: Any) -> Checkpoint:
        lst = self.threads.setdefault(thread, [])
        cp = Checkpoint(id=len(lst) + 1, **fields)
        lst.append(cp)
        return cp

    def latest(self, thread: str) -> Checkpoint | None:
        lst = self.threads.get(thread)
        return lst[-1] if lst else None

    def history(self, thread: str) -> list[Checkpoint]:
        """Newest first, as LangGraph's get_state_history returns them."""
        return list(reversed(self.threads.get(thread, [])))

    async def invoke(self, given: Values | None, thread: str, start_from: int | None = None) -> Checkpoint:
        """Start a run with input, resume a paused one with {"resume": ...}, or continue from a checkpoint id."""
        resume: tuple[bool, Any] = (False, None)
        if given is not None and "resume" in given:
            last = self.latest(thread)
            if last is None or last.interrupt is None:
                raise RuntimeError(f"thread {thread} is not paused")
            cp, resume = last, (True, given["resume"])
        elif start_from is not None:
            cp = next(c for c in self.threads[thread] if c.id == start_from)
        else:
            empty = {k: c.initial() for k, c in self._channels.items()}
            prev = self.latest(thread)
            first = self._save(thread, parent=prev.id if prev else None, step=-1, values=empty, next=[START])
            values = self._merge(empty, [("input", given or {})])
            cp = self._save(thread, parent=first.id, step=0, values=values, next=self._successors(START, values))
        while cp.next:
            if cp.step >= self._limit:
                raise RecursionError(f"recursion limit of {self._limit} super-steps reached")
            running = cp.next
            paused_node = cp.interrupt["node"] if cp.interrupt else None

            async def run(name: str, values: Values = cp.values, paused: str | None = paused_node,
                          res: tuple[bool, Any] = resume) -> tuple[str, Values]:
                ctx = NodeContext(name, res if paused == name else (False, None))
                result = self._nodes[name](values, ctx)
                return name, (await result if inspect.isawaitable(result) else result)

            try:
                updates = list(await asyncio.gather(*(run(n) for n in running)))
            except Interrupted as err:
                # Nothing from this super-step is kept: on resume, every node in it runs again.
                return self._save(thread, parent=cp.id, step=cp.step, values=cp.values, next=running,
                                  interrupt={"node": err.node, "payload": err.payload})
            resume = (False, None)
            values = self._merge(cp.values, updates)
            nxt = list(dict.fromkeys(t for n in running for t in self._successors(n, values)))
            cp = self._save(thread, parent=cp.id, step=cp.step + 1, values=values, next=nxt)
        return cp

    def update_state(self, thread: str, checkpoint_id: int, update: Values, as_node: str) -> Checkpoint:
        """Time travel: write a new checkpoint that branches from an old one; the old one is never changed."""
        base = next(c for c in self.threads[thread] if c.id == checkpoint_id)
        values = self._merge(base.values, [(as_node, update)])
        return self._save(thread, parent=base.id, step=base.step + 1, values=values,
                          next=self._successors(as_node, values))
# endregion runtime


def append(old: Any, update: Any) -> Any:
    return [*old, *update]


# region reducers
async def reducer_demo(log: Callable[[str], None]) -> None:
    def build(owner_reducer: Reducer | None = None) -> CompiledGraph:
        return (
            StateGraph({"notes": Channel(list, append), "owner": Channel(str, owner_reducer)})
            .add_node("read_service_map", lambda s, c: {"notes": ["Relay delivers webhooks"], "owner": "Relay"})
            .add_node("read_handoff", lambda s, c: {"notes": ["the on-call engineer is incident commander"], "owner": "on-call"})
            .add_edge(START, "read_service_map")
            .add_edge(START, "read_handoff")  # two edges from START: both nodes run in one super-step
            .compile()
        )

    try:
        await build().invoke({}, "t1")
    except ValueError as err:
        log(f"no reducer on owner: {err}")
    ok = await build(lambda _old, update: update).invoke({}, "t2")
    log(f"with reducers: notes = {dumps(ok.values['notes'])}; owner = {ok.values['owner']}")
# endregion reducers


# region rag
_DOC_LINES = (Path(__file__).resolve().parents[3] / "shared" / "kestrel" / "documents.jsonl").read_text(encoding="utf-8")
DOCS = [json.loads(line) for line in _DOC_LINES.splitlines() if line.strip() and not line.startswith("#")]


def search(query: str) -> list[str]:
    """Index-free search: every document whose text contains the query, first three."""
    return [d["id"] for d in DOCS if query.lower() in d["body"].lower()][:3]


# EXAMPLE: recorded model decisions, keyed by question (and query where it matters).
DECIDE = {"Thanks, that helps!": False}
GRADE = {"who sends our outgoing events|webhook": ["KES-DOC-001"]}
REWRITE = {"who sends our outgoing events": "webhook", "what is the office wifi password": "wifi"}
ANSWER = {
    "who sends our outgoing events": "Relay delivers webhooks (KES-DOC-001).",
    "what is the office wifi password": "I searched three times and found nothing on that; I will not guess.",
    "Thanks, that helps!": "You're welcome.",
}

MAX_ROUNDS = 3


def rag_graph() -> CompiledGraph:
    def retrieve(s: Values, _c: NodeContext) -> Values:
        q = s["query"] or s["question"]
        kept = GRADE.get(f"{s['question']}|{q}", [])  # the grader keeps only what bears on the question
        return {"docs": [d for d in search(q) if d in kept], "rounds": s["rounds"] + 1}

    return (
        StateGraph({
            "question": Channel(str), "query": Channel(str), "docs": Channel(list),
            "rounds": Channel(int), "answer": Channel(str),
        })
        .add_node("retrieve", retrieve)
        .add_node("rewrite", lambda s, c: {"query": REWRITE.get(s["question"], s["question"])})
        .add_node("respond", lambda s, c: {"answer": ANSWER[s["question"]]})
        .add_edge(START, lambda s: "respond" if DECIDE.get(s["question"]) is False else "retrieve")
        .add_edge("retrieve", lambda s: "respond" if s["docs"] or s["rounds"] >= MAX_ROUNDS else "rewrite")
        .add_edge("rewrite", "retrieve")
        .add_edge("respond", END)
        .compile()
    )
# endregion rag


# region approval
counts = {"refunds_issued": 0, "approve_starts": 0}


def refund_graph() -> CompiledGraph:
    def approve(s: Values, ctx: NodeContext) -> Values:
        counts["approve_starts"] += 1  # runs again on resume: keep side effects out of this part
        if s["amount"] <= 100:
            return {"decision": "auto", "log": ["approve: under $100, no person needed"]}
        answer = ctx.interrupt({"ask": f"Refund ${s['amount']} for {s['issue']}?"})
        return {"decision": str(answer), "log": [f"approve: operator said {answer}"]}

    def refund(s: Values, _c: NodeContext) -> Values:
        # Only a clear yes pays: "No", "reject" and a missing answer do not.
        if s["decision"] not in ("yes", "auto"):
            return {"log": ["refund: not issued"]}
        counts["refunds_issued"] += 1  # the side effect lives after the interrupt, in its own node
        return {"log": [f"refund: issued ${s['amount']}"]}

    return (
        StateGraph({
            "issue": Channel(str), "amount": Channel(int), "decision": Channel(str),
            "log": Channel(list, append),
        })
        .add_node("check", lambda s, c: {"log": [f"check {s['issue']}: ${s['amount']}"]})
        .add_node("approve", approve)
        .add_node("refund", refund)
        .add_edge(START, "check")
        .add_edge("check", "approve")
        .add_edge("approve", "refund")
        .add_edge("refund", END)
        .compile()
    )
# endregion approval


async def main() -> list[str]:
    out: list[str] = []
    log = out.append

    log("== 1. reducers: two nodes write in the same super-step")
    await reducer_demo(log)

    log("")
    log(f"== 2. agentic RAG with at most {MAX_ROUNDS} searches")
    rag = rag_graph()
    for i, question in enumerate(["who sends our outgoing events", "what is the office wifi password", "Thanks, that helps!"], 1):
        done = await rag.invoke({"question": question}, f"q{i}")
        path = ["+".join(c.next) or "end" for c in reversed(rag.history(f"q{i}")) if c.step >= 0]
        log(question)
        log(f"  searches: {done.values['rounds']}; path: {' > '.join(path)}; checkpoints: {len(rag.threads[f'q{i}'])}")
        log(f"  answer: {done.values['answer']}")

    log("")
    log("== 3. an approval that pauses the run")
    refunds = refund_graph()
    paused = await refunds.invoke({"issue": "KES-ISSUE-007", "amount": 480}, "r1")
    assert paused.interrupt is not None
    log(f"paused at {paused.interrupt['node']}: {dumps(paused.interrupt['payload'])}")
    log(f"approve node started {counts['approve_starts']} time(s); refunds issued: {counts['refunds_issued']}")
    resumed = await refunds.invoke({"resume": "yes"}, "r1")
    log(f"resumed: {dumps(resumed.values['log'])}")
    log(f"approve node started {counts['approve_starts']} time(s); refunds issued: {counts['refunds_issued']}")
    for c in refunds.history("r1"):
        parent = c.parent if c.parent is not None else "-"
        log(f"  checkpoint {c.id} (parent {parent}), step {c.step}: next {','.join(c.next) or '(done)'}"
            f"{', paused' if c.interrupt else ''}")

    log("")
    log("== 4. time travel: fork from the checkpoint before approval")
    before = next(c for c in refunds.history("r1") if "approve" in c.next and not c.interrupt)
    fork = refunds.update_state("r1", before.id, {"amount": 60}, "check")
    branched = await refunds.invoke(None, "r1", fork.id)
    log(f"forked from checkpoint {before.id} as checkpoint {fork.id}: {dumps(branched.values['log'])}")
    log(f"original branch still ends with: {dumps(resumed.values['log'][-1:])}")
    log(f"checkpoints on the thread: {len(refunds.threads['r1'])}; refunds issued: {counts['refunds_issued']}")
    return out


if __name__ == "__main__":
    for line in asyncio.run(main()):
        print(line)
