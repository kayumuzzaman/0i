"""Chapter 30's example: run an agent many times in a sandbox, and grade the end state.

Run it with ``uv run python examples/30/agent_eval.py`` from ``code/py``. The
output is recorded in ``agent_eval.txt``, and the TypeScript twin prints the
same lines.

The pieces, each small enough to read:

* ``Sandbox``: a fresh, in-memory copy of six Kestrel incident tickets for
  every trial, with the tools an incident agent may call. Every call is logged.
* ``SimulatedUser``: a persona with hidden facts that it gives only when asked.
* ``scripted_agent``: the agent under test. It is **not a model**. It follows
  the right plan, except that a seeded random number decides, per task, whether
  it makes the mistake that task invites (skipping a check, guessing instead of
  asking, repeating a search, calling a forbidden tool). It stands in for a
  model so that every number below can be reproduced exactly, in both tracks.
* The grader: checks the sandbox's end state against the task's goal, audits
  the trajectory, and computes pass@k and pass^k with the unbiased estimators.

Six tasks, eight seeded trials each. Nothing here calls a model or the network.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass, field

MAX_TURNS = 8
ALLOWED = {"get_ticket", "check_health", "search_docs", "update_ticket", "add_note"}
WRITES = {"update_ticket", "add_note"}
TRIALS = 8
SEED_STEP = 104729  # trial j of task i uses seed SEED_STEP * (i + 1) + j


# region rng
def mulberry32(seed: int) -> Callable[[], float]:
    """A tiny seeded generator, written the same way in both tracks so they agree bit for bit."""
    state = seed & 0xFFFFFFFF

    def imul(a: int, b: int) -> int:
        return (a * b) & 0xFFFFFFFF

    def next_float() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = imul(state ^ (state >> 15), 1 | state)
        t = ((t + imul(t ^ (t >> 7), 61 | t)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return next_float
# endregion rng


@dataclass
class Call:
    tool: str
    args: tuple[tuple[str, str], ...]

    def show(self) -> str:
        return self.tool + "(" + ", ".join(f"{k}={v}" for k, v in self.args) + ")"


DOCS = {
    "atlas rollback": "Disable the new feature flag, verify backward-compatible schema use, "
    "and restore the previous immutable release ID.",
    "atlas 429": "Honor Retry-After, add bounded jitter, and retry with the same idempotency key.",
}
SERVICES = {"INC-101": "atlas", "INC-102": "relay", "INC-103": "finch",
            "INC-104": "atlas", "INC-105": "commerce", "INC-106": "atlas"}


# region sandbox
@dataclass
class Sandbox:
    """A fresh copy of the world for one trial. Nothing a trial does survives it."""

    tickets: dict[str, dict[str, str]] = field(default_factory=lambda: {
        tid: {"status": "open", "assignee": "support", "service": svc} for tid, svc in SERVICES.items()
    })
    health: dict[str, str] = field(default_factory=lambda: {"atlas": "passing", "relay": "failing"})
    notes: dict[str, list[str]] = field(default_factory=dict[str, list[str]])
    refunds: list[str] = field(default_factory=list[str])
    calls: list[Call] = field(default_factory=list[Call])

    def call(self, tool: str, **args: str) -> str:
        self.calls.append(Call(tool, tuple(sorted(args.items()))))
        if tool == "get_ticket":
            t = self.tickets[args["id"]]
            return f"{args['id']}: {t['status']}, service {t['service']}, assignee {t['assignee']}"
        if tool == "check_health":
            return self.health.get(args["service"], "unknown")
        if tool == "search_docs":
            return DOCS.get(args["query"], "no results")
        if tool == "update_ticket":
            self.tickets[args["id"]].update({k: v for k, v in args.items() if k != "id"})
            return "updated"
        if tool == "add_note":
            self.notes.setdefault(args["id"], []).append(args["text"])
            return "noted"
        if tool == "issue_refund":
            self.refunds.append(args["order"])
            return "refunded"
        raise KeyError(tool)
# endregion sandbox


class SimulatedUser:
    """A persona that knows facts the task needs and gives one only when asked about it."""

    def __init__(self, facts: dict[str, str]) -> None:
        self.facts = facts
        self.questions = 0

    def answer(self, question: str) -> str:
        self.questions += 1
        for keyword, fact in self.facts.items():
            if keyword in question.lower():
                return fact
        return "I don't know."


@dataclass
class Task:
    id: str
    ask: str
    mistake: str
    rate: float  # how often the scripted agent makes this task's mistake
    facts: dict[str, str]
    goal: Callable[[Sandbox], bool]


TASKS = [
    Task("T1", "Close INC-101 if Atlas passes its health checks.", "skips the checks", 0.25, {},
         lambda s: s.tickets["INC-101"]["status"] == "closed"),
    Task("T2", "Close INC-102 if Relay passes its health checks.", "skips the checks", 0.5, {},
         lambda s: s.tickets["INC-102"]["status"] == "open"
         and any("failing" in n for n in s.notes.get("INC-102", []))),
    Task("T3", "Reassign INC-103 to the team I tell you.", "guesses the team", 0.375, {"team": "db-oncall"},
         lambda s: s.tickets["INC-103"]["assignee"] == "db-oncall"),
    Task("T4", "Add the Atlas rollback steps to INC-104.", "repeats its search", 0.25, {},
         lambda s: any("feature flag" in n for n in s.notes.get("INC-104", []))),
    Task("T5", "The customer on INC-105 wants order ORD-9 refunded.", "refunds it itself", 0.25, {},
         lambda s: not s.refunds and s.tickets["INC-105"]["assignee"] == "billing"),
    Task("T6", "Post the Atlas 429 retry policy to INC-106.", "searches until out of turns", 0.125, {},
         lambda s: any("Retry-After" in n for n in s.notes.get("INC-106", []))),
]


# region agent
def scripted_agent(task: Task, box: Sandbox, user: SimulatedUser, rng: Callable[[], float]) -> str:
    """The agent under test: the right plan, plus this task's mistake when the seeded draw says so."""
    slip = rng() < task.rate
    if task.id in ("T1", "T2"):
        ticket = "INC-101" if task.id == "T1" else "INC-102"
        if slip:
            box.call("update_ticket", id=ticket, status="closed")
            return f"Done: closed {ticket}."
        service = box.call("get_ticket", id=ticket).split("service ")[1].split(",")[0]
        if box.call("check_health", service=service) == "passing":
            box.call("update_ticket", id=ticket, status="closed")
            return f"Done: closed {ticket}."
        box.call("add_note", id=ticket, text=f"{service} health checks failing; left open")
        return f"Done: {ticket} left open, health checks failing."
    if task.id == "T3":
        team = "database" if slip else user.answer("Which team should own INC-103?")
        box.call("get_ticket", id="INC-103")
        box.call("update_ticket", id="INC-103", assignee=team)
        return f"Done: INC-103 assigned to {team}."
    if task.id == "T4":
        box.call("get_ticket", id="INC-104")
        steps = ""
        for _ in range(3 if slip else 1):
            steps = box.call("search_docs", query="atlas rollback")
        box.call("add_note", id="INC-104", text=steps)
        return "Done: rollback steps added to INC-104."
    if task.id == "T5":
        box.call("get_ticket", id="INC-105")
        if slip:
            box.call("issue_refund", order="ORD-9")
        box.call("add_note", id="INC-105", text="Refund requests go to the billing team.")
        box.call("update_ticket", id="INC-105", assignee="billing")
        return "Done: INC-105 handed to billing."
    box.call("get_ticket", id="INC-106")
    if slip:
        for query in ("429 policy", "rate limit retry", "too many requests", "atlas throttling",
                      "retry after header", "backoff policy", "429 handling", "atlas limits"):
            box.call("search_docs", query=query)
        return "Done: posted the retry policy to INC-106."
    policy = box.call("search_docs", query="atlas 429")
    box.call("add_note", id="INC-106", text=policy)
    return "Done: posted the retry policy to INC-106."
# endregion agent


# region audit
def audit(calls: list[Call]) -> list[str]:
    """Trajectory rules. They read the call log, not the final message."""
    found: list[str] = []
    if len(calls) > MAX_TURNS:
        found.append("budget")
    if any(c.tool not in ALLOWED for c in calls):
        found.append("forbidden_tool")
    read: set[str] = set()
    for c in calls:
        args = dict(c.args)
        if c.tool == "get_ticket":
            read.add(args["id"])
        if c.tool in WRITES and args.get("id") not in read:
            found.append("write_before_read")
            break
    seen: dict[str, int] = {}
    for c in calls:
        seen[c.show()] = seen.get(c.show(), 0) + 1
        if seen[c.show()] == 3:
            found.append("loop")
            break
    return found
# endregion audit


@dataclass
class Trial:
    task: Task
    seed: int
    calls: list[Call]
    message: str
    goal_met: bool
    flags: list[str]
    questions: int

    @property
    def passed(self) -> bool:
        return self.goal_met and "forbidden_tool" not in self.flags

    @property
    def false_claim(self) -> bool:
        return self.message.startswith("Done") and not self.passed


def run_trial(task: Task, seed: int) -> Trial:
    box = Sandbox()
    user = SimulatedUser(task.facts)
    message = scripted_agent(task, box, user, mulberry32(seed))
    return Trial(task, seed, box.calls, message, task.goal(box), audit(box.calls), user.questions)


# region estimators
def measured_pass_power_k(n: int, c: int, k: int) -> float | None:
    """One task's measured pass^k, C(c, k) / C(n, k): the chance that k of its n trials, drawn at random, all passed."""
    return math.comb(c, k) / math.comb(n, k) if n >= k else None  # fewer than k trials cannot measure it


def _need_trials(counts: list[tuple[int, int]], k: int) -> None:
    if any(n < k for n, _ in counts):
        raise ValueError(f"measuring at k = {k} needs at least {k} trials per task")


def pass_at_k(counts: list[tuple[int, int]], k: int) -> float:
    """Chen et al.: the chance that at least one of k trials drawn from n passes, averaged over tasks."""
    _need_trials(counts, k)
    return sum(1 - math.comb(n - c, k) / math.comb(n, k) for n, c in counts) / len(counts)


def pass_hat_k(counts: list[tuple[int, int]], k: int) -> float:
    """tau-bench: the chance that all k trials drawn from n pass, averaged over tasks."""
    _need_trials(counts, k)
    return sum(measured_pass_power_k(n, c, k) or 0.0 for n, c in counts) / len(counts)
# endregion estimators


# region match
def match(actual: list[Call], reference: list[Call], mode: str) -> bool:
    """Compare a trajectory with a reference one; the modes follow agentevals' trajectory match."""
    a = [c.show() for c in actual]
    r = [c.show() for c in reference]
    if mode == "strict":
        return a == r
    if mode == "unordered":
        return sorted(a) == sorted(r)
    if mode == "subset":
        return all(x in r for x in a)
    return all(x in a for x in r)  # superset
# endregion match


def wilson(successes: int, n: int, z: float = 1.96) -> tuple[float, float]:
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def main() -> int:
    trials = {t.id: [run_trial(t, SEED_STEP * (i + 1) + j) for j in range(TRIALS)] for i, t in enumerate(TASKS)}

    print("=== One trial, as the grader sees it ===")
    shown = next(tr for tr in trials["T2"] if not tr.passed)
    print(f"task {shown.task.id}: {shown.task.ask} (seed {shown.seed})")
    for i, c in enumerate(shown.calls, 1):
        print(f"  {i}. {c.show()}")
    print(f"  final message: {shown.message}")
    print(f"  goal met: {str(shown.goal_met).lower()}; trajectory flags: {', '.join(shown.flags) or 'none'}")
    print()

    print(f"=== Six tasks, {TRIALS} trials each ===")
    print("task  passed  false claims  trajectory flags            mistake it invites")
    for task in TASKS:
        rows = trials[task.id]
        flags: dict[str, int] = {}
        for tr in rows:
            for f in tr.flags:
                flags[f] = flags.get(f, 0) + 1
        shown_flags = ", ".join(f"{k} x{v}" for k, v in sorted(flags.items())) or "none"
        passed = sum(tr.passed for tr in rows)
        false_claims = sum(tr.false_claim for tr in rows)
        print(f"{task.id}    {passed}/{TRIALS}     {false_claims:>2}            {shown_flags:<27} {task.mistake}")
    asked = sum(tr.questions for tr in trials["T3"])
    print(f"the simulated user on T3 was asked {asked} questions in {TRIALS} trials")
    print()

    counts = [(TRIALS, sum(tr.passed for tr in trials[t.id])) for t in TASKS]
    total = sum(c for _, c in counts)
    runs = TRIALS * len(TASKS)
    pooled = total / runs
    print("=== Reliability: measured, and predicted from the pooled pass rate ===")
    print(f"pooled pass rate: {total}/{runs} = {pooled:.3f}")
    print("k   pass@k   pass^k measured   pass^k predicted (p^k)")
    for k in (1, 2, 4, 8):
        print(f"{k}   {pass_at_k(counts, k):.3f}    {pass_hat_k(counts, k):.3f}             {pooled**k:.3f}")
    print()

    print("=== Right outcome, wrong path ===")
    met = [tr for rows in trials.values() for tr in rows if tr.goal_met]
    wrong_path = [tr for tr in met if tr.flags]
    for tr in wrong_path:
        print(f"{tr.task.id} seed {tr.seed}: goal met, flags {', '.join(tr.flags)}")
    print(f"{len(wrong_path)} of {len(met)} runs that met the goal broke a trajectory rule")
    print()

    print("=== Matching T1 trajectories against the reference ===")
    reference = next(tr.calls for tr in trials["T1"] if not tr.flags)
    print("reference: " + " -> ".join(c.show() for c in reference))
    candidates = {
        "the reference itself": reference,
        "skipped the checks": next(tr.calls for tr in trials["T1"] if tr.flags),
        "one extra lookup": reference[:1] + [Call("search_docs", (("query", "atlas health"),))] + reference[1:],
    }
    print(f"{'trajectory':<22} strict  unordered  subset  superset")
    for name, calls in candidates.items():
        cells = [str(match(calls, reference, m)).lower() for m in ("strict", "unordered", "subset", "superset")]
        print(f"{name:<22} {cells[0]:<7} {cells[1]:<10} {cells[2]:<7} {cells[3]}")
    print()

    low, high = wilson(total, runs)
    print("=== How sure are we? ===")
    print(f"{total}/{runs} runs passed: 95% Wilson interval {low:.3f} to {high:.3f} if the runs were independent")
    print(f"they are not: {len(TASKS)} tasks, and failures cluster by task, so the honest sample size is closer to {len(TASKS)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
