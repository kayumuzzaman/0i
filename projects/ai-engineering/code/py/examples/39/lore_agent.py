"""Chapter 39 example: an agent loop with a step budget and an approval pause.

The loop asks the model for its next step, runs the tool it names, appends the result to
the transcript and asks again, until the model answers or the budget runs out. A write
tool pauses the loop; the operator's decision goes back to the model, and an approval sent
twice with the same key returns the stored outcome without acting again.

Offline (the default) the model is a recording: each reply is looked up by a hash of the
exact messages the loop sends, so a change in the transcript finds no reply. The replies
in recordings.json are EXAMPLE text written for this book. With LIVE=1 the loop asks a
local model through the book's shared live switch instead (see Run the code).

Run: python examples/39/lore_agent.py      (or: LIVE=1 python examples/39/lore_agent.py)
Re-record the authored replies: python examples/39/lore_agent.py --record
"""

from __future__ import annotations

import hashlib
import json
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol, cast

# code/py goes on the path so `shared.live` imports by name when the example
# runs as a script from any folder.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.live import is_live, provider_from_env

HERE = Path(__file__).resolve().parent
RECORDINGS = HERE / "recordings.json"


def _json(value: Any) -> str:
    """JSON as JavaScript's JSON.stringify writes it, so both tracks hash the same bytes."""
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


# region model
Message = dict[str, str]


class Model(Protocol):
    def reply(self, messages: list[Message]) -> str: ...


def key_of(messages: list[Message]) -> str:
    return hashlib.sha256(_json(messages).encode("utf-8")).hexdigest()[:16]


class RecordedModel:
    """Answers only what was recorded. A request nobody recorded is an error, not a guess."""

    def __init__(self, recordings: dict[str, str]) -> None:
        self.recordings = recordings

    def reply(self, messages: list[Message]) -> str:
        text = self.recordings.get(key_of(messages))
        if text is None:
            raise LookupError(f"no recording for {key_of(messages)}")
        return text


# endregion model


# region loop
@dataclass
class Tool:
    name: str
    description: str
    needs_approval: bool
    run: Callable[[dict[str, Any]], Any]


@dataclass
class Step:
    tool: str | None = None
    args: dict[str, Any] | None = None
    observation: Any = None
    answer: str | None = None
    has_observation: bool = False


@dataclass
class Turn:
    status: str  # completed | paused_for_approval | budget_exhausted | error
    steps: list[Step]
    answer: str | None = None
    waiting: dict[str, Any] | None = None


def parse_plan(raw: str) -> dict[str, Any]:
    """Cut the JSON object out of a reply; models wrap it in prose or code fences."""
    start, end = raw.find("{"), raw.rfind("}")
    if start < 0 or end < start:
        raise ValueError("no JSON object in the reply")
    plan = json.loads(raw[start : end + 1])
    if not isinstance(plan, dict):
        raise ValueError("no JSON object in the reply")  # noqa: TRY004 - the loop catches it
    return cast(dict[str, Any], plan)


@dataclass
class _Call:
    tool: Tool
    args: dict[str, Any]
    raw: str


@dataclass
class AgentLoop:
    model: Model
    tools: list[Tool]
    prompt: str
    max_steps: int = 5
    messages: list[Message] = field(default_factory=list[Message])
    steps: list[Step] = field(default_factory=list[Step])
    _paused: _Call | None = None
    _decided: _Call | None = None
    _outcomes: dict[str, tuple[str, Turn]] = field(
        default_factory=dict[str, tuple[str, Turn]]
    )

    def __post_init__(self) -> None:
        listing = "\n".join(f"- {t.name}: {t.description}" for t in self.tools)
        self.messages = [
            {
                "role": "system",
                "content": f"Tools:\n{listing}\nReply with one JSON object: "
                '{"tool": ..., "arguments": {...}} or {"answer": ...}.',
            },
            {"role": "user", "content": self.prompt},
        ]

    def _observe(self, raw: str, tool: str, value: Any) -> None:
        """Append a reply and its result. Observations are numbered, never given random ids."""
        self.messages.append({"role": "assistant", "content": raw})
        self.messages.append(
            {
                "role": "user",
                "content": f"Observation {len(self.steps)} from {tool}: {_json(value)}",
            }
        )

    def run(self) -> Turn:
        while len(self.steps) < self.max_steps:
            raw = self.model.reply(self.messages)
            try:
                plan = parse_plan(raw)
            except ValueError as error:
                # A reply the loop cannot read is the model's mistake: tell it, and go on.
                problem = {"error": str(error)}
                self.steps.append(Step(observation=problem, has_observation=True))
                self._observe(raw, "loop", problem)
                continue
            if isinstance(plan.get("answer"), str):
                self.steps.append(Step(answer=plan["answer"]))
                return Turn("completed", self.steps, answer=plan["answer"])
            tool = next((t for t in self.tools if t.name == plan.get("tool")), None)
            args: dict[str, Any] = plan.get("arguments") or {}
            if tool is None:
                error = {"error": f"unknown tool {plan.get('tool')}"}
                self.steps.append(
                    Step(plan.get("tool"), args, error, has_observation=True)
                )
                self._observe(raw, str(plan.get("tool")), error)
                continue
            if tool.needs_approval:
                self._paused = _Call(tool, args, raw)
                self.steps.append(Step(tool.name, args))
                waiting = {"tool": tool.name, "args": args}
                return Turn("paused_for_approval", self.steps, waiting=waiting)
            observation = tool.run(args)
            self.steps.append(Step(tool.name, args, observation, has_observation=True))
            self._observe(raw, tool.name, observation)
        return Turn("budget_exhausted", self.steps)

    def decide(self, approved: bool, key: str) -> Turn:
        """The operator's decision. The same key twice returns the stored turn, once."""
        # The call this decision is about: the waiting one, or the one decided last.
        call = self._paused or self._decided
        payload = _json(
            [approved, call.tool.name if call else None, call.args if call else None]
        )
        stored = self._outcomes.get(key)
        if stored:
            if stored[0] != payload:
                raise ValueError("key reused for another decision")
            return stored[1]
        paused = self._paused
        if paused is None:
            raise ValueError("nothing waits for a decision")
        self._paused, self._decided = None, paused
        observation = (
            paused.tool.run(paused.args)
            if approved
            else {"rejected": "the operator said no"}
        )
        if self.steps:
            self.steps[-1].observation = observation
            self.steps[-1].has_observation = True
        self._observe(paused.raw, paused.tool.name, observation)
        turn = self.run()
        self._outcomes[key] = (payload, turn)
        return turn


# endregion loop


# region scenario
def kestrel_tools(counts: dict[str, int]) -> list[Tool]:
    """Kestrel's tools, as functions that count how often they ran. No cluster is touched."""

    def count(name: str) -> None:
        counts[name] = counts.get(name, 0) + 1

    def search(args: dict[str, Any]) -> Any:
        count("search_docs")
        query = args.get("query")
        if isinstance(query, str) and query:
            return [
                "RB-12: restart auth-service when p99 latency stays above 1000 ms for 10 min"
            ]
        return {"error": "query must be a non-empty string"}

    def metrics(args: dict[str, Any]) -> Any:
        count("query_metrics")
        return {
            "service": args.get("service"),
            "p99_ms": 1450,
            "minutes_above_1000": 14,
        }

    def restart(args: dict[str, Any]) -> Any:
        count("restart_service")
        return {"restarted": args.get("deployment")}

    return [
        Tool("search_docs", "search the runbooks; arguments {query}", False, search),
        Tool("query_metrics", "latest p99 latency of a service; arguments {service}", False, metrics),
        Tool("restart_service", "restart a deployment (needs approval); arguments {deployment}", True, restart),
    ]  # fmt: skip


PROMPT = "auth-service is slow. Restart it if the runbook says so."
# endregion scenario


class _ScriptModel:
    """--record: the TypeScript track writes recordings.json; Python reads the same file."""

    def __init__(self) -> None:
        raise SystemExit(
            "record from the TypeScript track: node examples/39/lore_agent.ts --record"
        )


class _LiveModel:
    def __init__(self) -> None:
        # is_live() was checked first, so this is the live provider, not an error.
        self.provider = provider_from_env()

    def reply(self, messages: list[Message]) -> str:
        return self.provider.chat(messages)["text"]


def _show(value: Any) -> str:
    return _json(value)


def _print_steps(steps: list[Step], start: int) -> None:
    for n, s in enumerate(steps[start:], start + 1):
        if s.answer is not None:
            print(f"  {n}. answer: {s.answer}")
        else:
            seen = _show(s.observation) if s.has_observation else "(waiting)"
            print(f"  {n}. {s.tool or '?'} {_show(s.args or {})} -> {seen}")


def main() -> None:
    if "--record" in sys.argv:
        _ScriptModel()
    # LIVE=1 asks a local model, except inside a test run (the switch ignores it there).
    live = is_live()
    recordings: dict[str, str] = (
        {} if live else json.loads(RECORDINGS.read_text(encoding="utf-8"))
    )

    def model() -> Model:
        return _LiveModel() if live else RecordedModel(recordings)

    if live:
        print("LIVE=1: asking a local model; this output is not the book's recording.")

    print(f'Turn 1: "{PROMPT}" (budget 5 model calls)')
    counts: dict[str, int] = {}
    inner = model()
    calls = {"n": 0}

    class Counted:
        def reply(self, messages: list[Message]) -> str:
            calls["n"] += 1
            return inner.reply(messages)

    agent = AgentLoop(Counted(), kestrel_tools(counts), PROMPT)
    first = agent.run()
    _print_steps(first.steps, 0)
    print(f"  status: {first.status}; waiting for: {_show(first.waiting)}")
    shown = len(first.steps)
    approved = agent.decide(True, "approve-7f3a")
    _print_steps(approved.steps, shown - 1)
    print(f"  status: {approved.status}")
    again = agent.decide(True, "approve-7f3a")
    same = "true" if again is approved else "false"
    print(f"  the same approval sent again: status {again.status}, same turn: {same}")
    print(f"  tool runs: {_show(counts)}")
    print(f"  model calls: {calls['n']}")

    print("\nTurn 2: a model that never answers (budget 3)")
    stubborn = AgentLoop(
        model(), kestrel_tools({}), "Find the auth-service runbook.", 3
    )
    second = stubborn.run()
    _print_steps(second.steps, 0)
    print(f"  status: {second.status}")


if __name__ == "__main__":
    main()
