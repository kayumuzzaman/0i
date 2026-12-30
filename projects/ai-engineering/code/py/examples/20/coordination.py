"""EXAMPLE: three ways to coordinate agents on one Kestrel issue, and what each costs.

No model is called. Every reply a worker gives is a scripted fixture written for
this book (``SCRIPTED`` below), and every tool result is built from the
synthetic Kestrel data, so the run is deterministic and needs no key. What the
example measures is real arithmetic on those messages: how many model calls
each coordination pattern makes, and how many words of context each call has to
read. Words are a stand-in for tokens here, and are labelled as words.

Run it with ``uv run python examples/20/coordination.py`` from ``code/py``.
The TypeScript twin, ``code/ts/examples/20/coordination.ts``, prints the same
lines, and both are recorded in ``coordination.txt``.
"""

from __future__ import annotations

from dataclasses import dataclass, field

# region fixture
ISSUE = (
    "KES-ISSUE-005: Our fictional invoice lists more writes than unique "
    "accepted operation IDs. Several rows share an idempotency key. "
    "Are retries being billed?"
)

#: Tool descriptions every agent that holds the tool must read on every call.
TOOLS = {
    "read_invoice": "Return the rows of one Kestrel usage invoice with operation id, key and status.",
    "read_ledger": "Return the platform write ledger for one tenant, one line per accepted write.",
    "read_doc": "Return the text of one Kestrel document by id, for example KES-DOC-024.",
    "post_finding": "Write a finding with its evidence to the shared record.",
}

#: Raw tool output, built from the synthetic data: 12 invoice rows, 3 of them repeats.
INVOICE_ROWS = "\n".join(
    f"row {n} op=OP-{min(n, 9):02d} key=K-{min(n, 9):02d} qty=1 status=accepted"
    for n in range(1, 13)
)
LEDGER_LINES = "\n".join(
    f"write K-{n:02d} accepted once; {'3 retries deduplicated' if n == 9 else 'no retries'}"
    for n in range(1, 10)
)
DOC_024 = (
    "Platform usage invoice rules. A billable write is one accepted operation. "
    "Retries that carry the same idempotency key are one operation and are "
    "billed once. An invoice line must reference a unique accepted operation "
    "ID. Duplicate rows are a rendering defect, not extra usage."
)

#: What each specialist says back. Scripted for this book; not model output.
SCRIPTED = {
    "billing": "Invoice has 12 rows but 9 unique operation IDs; rows 10 to 12 repeat OP-09. KES-DOC-024 bills unique accepted operations.",
    "platform": "Ledger accepted 9 writes; key K-09 had 3 retries that dedupe dropped. Billing 12 would charge the retries.",
    "reviewer": "Approved: the finding cites KES-DOC-024 and the ledger and answers the question asked.",
}
# endregion fixture


def words(text: str) -> int:
    return len(text.split())


@dataclass
class Meter:
    """Counts model calls and the words of context each one reads."""

    calls: list[tuple[str, int]] = field(default_factory=list[tuple[str, int]])

    def call(self, who: str, *context: str) -> None:
        self.calls.append((who, sum(words(part) for part in context)))

    def summary(self, name: str) -> str:
        total = sum(n for _, n in self.calls)
        largest = max(n for _, n in self.calls)
        return f"{name:<22} calls={len(self.calls):>2}  words read={total:>5}  largest context={largest:>4}"


def tool_text(names: list[str]) -> str:
    return " ".join(f"{name}: {TOOLS[name]}" for name in names)


# region patterns
def single_agent() -> Meter:
    """One agent holds every instruction and tool; its history keeps every raw result."""
    meter = Meter()
    system = (
        "You triage Kestrel billing issues. Check invoice rules, check the "
        "platform ledger, review your own finding. " + tool_text(list(TOOLS))
    )
    history = [ISSUE]
    for raw in (INVOICE_ROWS, DOC_024, LEDGER_LINES):
        meter.call("agent", system, *history)
        history.append(raw)  # the tool result stays in the conversation
    meter.call("agent", system, *history)  # final answer
    return meter


def supervisor_with_workers() -> Meter:
    """Agents as tools: each worker sees a short brief and returns only a summary."""
    meter = Meter()
    system = "You coordinate specialists. Send each a short brief; keep only their summaries."
    briefs = {
        "billing": ("Count unique accepted operations on the invoice for: " + ISSUE, ["read_invoice", "read_doc"], [INVOICE_ROWS, DOC_024]),
        "platform": ("Check the ledger for retries on the same keys for: " + ISSUE, ["read_ledger"], [LEDGER_LINES]),
    }
    summaries: list[str] = []
    for name, (brief, tools, raws) in briefs.items():
        meter.call("supervisor", system, ISSUE, *summaries)
        worker_history = [brief]
        for raw in raws:
            meter.call(name, tool_text(tools), *worker_history)
            worker_history.append(raw)
        meter.call(name, tool_text(tools), *worker_history)
        summaries.append(SCRIPTED[name])  # only the summary goes back
    meter.call("supervisor", system, ISSUE, *summaries)
    meter.call("reviewer", "Check that the finding cites evidence.", ISSUE, *summaries)
    meter.call("supervisor", system, ISSUE, *summaries, SCRIPTED["reviewer"])
    return meter


def broadcast_mesh(rounds: int = 2) -> Meter:
    """Every agent posts to one transcript and every agent reads all of it."""
    meter = Meter()
    transcript = [ISSUE]
    posts = {"billing": [INVOICE_ROWS, DOC_024], "platform": [LEDGER_LINES], "reviewer": []}
    for _ in range(rounds):
        for name, raws in posts.items():
            meter.call(name, tool_text(list(TOOLS)), *transcript)
            transcript.extend([*raws, SCRIPTED[name]])  # raw evidence is shared too
    return meter
# endregion patterns


# region guard
class HandoffGuard:
    """Stops a run when a handoff repeats or the hop budget runs out."""

    def __init__(self, max_hops: int) -> None:
        self.max_hops = max_hops
        self.seen: set[tuple[str, str]] = set()
        self.hops = 0

    def allow(self, source: str, target: str) -> str:
        if (source, target) in self.seen:
            return f"stop: {source} -> {target} repeats, escalate to a person"
        if self.hops >= self.max_hops:
            return f"stop: hop budget of {self.max_hops} spent"
        self.seen.add((source, target))
        self.hops += 1
        return "ok"


class Blackboard:
    """A shared record where each key has one owner and every write is versioned."""

    def __init__(self, owners: dict[str, str]) -> None:
        self.owners = owners
        self.entries: dict[str, list[tuple[str, str]]] = {}

    def write(self, agent: str, key: str, value: str) -> str:
        owner = self.owners.get(key)
        if owner != agent:
            return f"rejected: {agent} may not write {key} (owner: {owner})"
        self.entries.setdefault(key, []).append((agent, value))
        return f"v{len(self.entries[key])} of {key} by {agent}"

    def read(self, keys: list[str]) -> dict[str, str]:
        return {key: self.entries[key][-1][1] for key in keys if key in self.entries}
# endregion guard


def main() -> None:
    print("Issue:", ISSUE)
    print(f"Raw tool output: invoice {words(INVOICE_ROWS)} words, doc {words(DOC_024)} words, ledger {words(LEDGER_LINES)} words")
    print()
    print("1. Context cost of three coordination patterns (words, not tokens)")
    for name, run in (
        ("single agent", single_agent),
        ("supervisor + workers", supervisor_with_workers),
        ("broadcast mesh", broadcast_mesh),
    ):
        meter = run()
        print(meter.summary(name))
        per_agent: dict[str, int] = {}
        for who, n in meter.calls:
            per_agent[who] = per_agent.get(who, 0) + n
        print("    by agent: " + ", ".join(f"{who} {n}" for who, n in per_agent.items()))
    print()
    print("2. A handoff loop, stopped by a guard")
    guard = HandoffGuard(max_hops=5)
    scripted_handoffs = [("triage", "billing"), ("billing", "platform"), ("platform", "billing"), ("billing", "platform")]
    for source, target in scripted_handoffs:
        print(f"   {source} -> {target}: {guard.allow(source, target)}")
    print()
    print("3. A blackboard with one owner per key")
    board = Blackboard({"finding": "billing", "evidence": "platform", "verdict": "reviewer"})
    print("  ", board.write("billing", "finding", SCRIPTED["billing"]))
    print("  ", board.write("platform", "evidence", SCRIPTED["platform"]))
    print("  ", board.write("platform", "finding", "Retries are billed."))
    seen = board.read(["finding", "evidence"])
    print(f"   reviewer reads {', '.join(sorted(seen))} ({sum(words(v) for v in seen.values())} words)")
    print("  ", board.write("reviewer", "verdict", SCRIPTED["reviewer"]))


if __name__ == "__main__":
    main()
