"""Chapter 16: the tool loop your code runs (Python track).

Three parts, each a region the chapter shows:
  tools     - two Kestrel tools over the shipped dataset and one that fails
  validate  - checking the arguments a model wrote before anything runs
  loop      - the loop: ask, validate, run the calls in parallel, feed every
              result (errors too) back, ask again, stop on an answer or a budget

The model is a recording. Each recorded turn checks the request it is given and
refuses one it was not recorded for, so the loop really has to send the tool
results back. No network, key or model is involved.
Run: uv run python examples/16/loop.py. The output matches the TypeScript twin.
"""

from __future__ import annotations

import asyncio
import csv
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol

KESTREL = Path(__file__).resolve().parents[3] / "shared" / "kestrel"


def rows(name: str) -> list[str]:
    text = (KESTREL / name).read_text(encoding="utf-8")
    return [line for line in text.splitlines() if line.strip() and not line.startswith("#")]


ISSUES = [
    {k: d[k] for k in ("id", "title", "status", "priority")}
    for d in (json.loads(line) for line in rows("issues.jsonl"))
]
INCIDENTS = list(csv.DictReader(rows("incidents.csv")))


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


# region tools
@dataclass
class Tool:
    name: str
    description: str
    parameters: dict[str, Any]
    run: Callable[..., Awaitable[Any]]


async def search_issues(query: str, status: str | None = None, limit: int = 5) -> Any:
    word = query.lower()
    found = [i for i in ISSUES if word in i["title"].lower() and status in (None, i["status"])]
    return found[:limit]


async def get_incident(incident_id: str) -> Any:
    await asyncio.sleep(0.030)  # a slower lookup, so the parallel run shows
    row = next((r for r in INCIDENTS if r["id"] == incident_id), None)
    if row is None:
        raise LookupError(f"no incident {incident_id}; ids look like KES-INCIDENT-001")
    return {
        "id": row["id"],
        "severity": row["severity"],
        "duration_minutes": int(row["duration_minutes"]),
        "affected_requests": int(row["affected_requests"]),
    }


async def service_status(service: str) -> Any:
    await asyncio.sleep(0.010)
    # EXAMPLE: the status API is down in this script, so every call fails.
    raise TimeoutError(f"status API timed out after 2 s while asking about {service}; try again later")


TOOLS = [
    Tool(
        "search_issues",
        "Search Kestrel issues by a word in the title. Use it to find issues "
        "when you do not know the id. Returns at most `limit` matches.",
        {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "One word, e.g. invoice"},
                "status": {"type": "string", "enum": ["open", "in_progress", "resolved", "closed"]},
                "limit": {"type": "integer", "minimum": 1, "maximum": 5},
            },
            "required": ["query"],
            "additionalProperties": False,
        },
        search_issues,
    ),
    Tool(
        "get_incident",
        "Read one incident by its id, such as KES-INCIDENT-007. Returns its "
        "severity, duration in minutes and the number of affected requests.",
        {
            "type": "object",
            "properties": {"incident_id": {"type": "string"}},
            "required": ["incident_id"],
            "additionalProperties": False,
        },
        get_incident,
    ),
    Tool(
        "service_status",
        "Ask the status API whether a Kestrel service is healthy now.",
        {
            "type": "object",
            "properties": {"service": {"type": "string"}},
            "required": ["service"],
            "additionalProperties": False,
        },
        service_status,
    ),
]
# endregion tools


# region validate
def type_of(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    return "object"


def check_arguments(tool: Tool, args: Any) -> list[str]:
    """Every reason the arguments do not fit the schema, in a form the model can act on."""
    if type_of(args) != "object":
        return [f"arguments must be a JSON object, got {type_of(args)}"]
    properties = tool.parameters["properties"]
    problems = [f'"{key}" is required' for key in tool.parameters["required"] if key not in args]
    for key, value in args.items():
        spec = properties.get(key)
        if spec is None:
            problems.append(f'unexpected argument "{key}"; allowed: {", ".join(properties)}')
            continue
        want, got = spec["type"], type_of(value)
        if not (got == want or (want == "number" and got == "integer")):
            problems.append(f'"{key}" must be {want}, got {got}')
            continue
        if "enum" in spec and value not in spec["enum"]:
            problems.append(f'"{key}" must be one of {", ".join(spec["enum"])}; got {dumps(value)}')
        if "maximum" in spec and value > spec["maximum"]:
            problems.append(f'"{key}" must be at most {spec["maximum"]}, got {value}')
        if "minimum" in spec and value < spec["minimum"]:
            problems.append(f'"{key}" must be at least {spec["minimum"]}, got {value}')
    return problems


@dataclass
class Call:
    id: str
    name: str
    arguments: str  # the JSON text the model wrote, not yet parsed


@dataclass
class Result:
    call_id: str
    ok: bool
    content: str  # what goes back to the model: the value, or the error


async def run_call(call: Call) -> Result:
    """Run one call. Never raises: every failure becomes a result the model reads."""

    def fail(why: str) -> Result:
        return Result(call.id, False, f"error: {why}")

    tool = next((t for t in TOOLS if t.name == call.name), None)
    if tool is None:
        return fail(f'no tool called "{call.name}"; available: {", ".join(t.name for t in TOOLS)}')
    try:
        args = json.loads(call.arguments)
    except json.JSONDecodeError:
        return fail("arguments are not valid JSON; send one JSON object")
    problems = check_arguments(tool, args)
    if problems:
        return fail(f"{tool.name}: {'; '.join(problems)}")
    try:
        value = await tool.run(**args)
    except Exception as err:  # noqa: BLE001 - every failure goes back to the model
        return fail(f"{tool.name} failed: {err}")
    return Result(call.id, True, dumps(value))
# endregion validate


# region loop
@dataclass
class Message:
    role: Literal["user", "assistant", "tool"]
    content: str
    calls: list[Call] = field(default_factory=list[Call])  # on an assistant turn that asks for tools
    call_id: str | None = None  # on a tool turn: which call this answers


class Model(Protocol):
    async def next(self, messages: list[Message], tools: list[Tool]) -> Message: ...


@dataclass
class LoopReport:
    answer: str
    stop: Literal["answered", "turn_budget"]
    model_calls: int
    tool_calls: int
    failed_calls: int


async def tool_loop(
    model: Model, question: str, log: Callable[[str], None], max_turns: int = 4
) -> LoopReport:
    messages = [Message("user", question)]
    tool_calls = failed_calls = 0
    for turn in range(1, max_turns + 1):
        reply = await model.next(messages, TOOLS)
        messages.append(reply)
        if not reply.calls:
            return LoopReport(reply.content, "answered", turn, tool_calls, failed_calls)
        n = len(reply.calls)
        log(f"turn {turn}: the model asked for {n} tool call{'' if n == 1 else 's'}")
        finished: list[str] = []

        async def run_and_note(call: Call, finished: list[str]) -> Result:
            result = await run_call(call)
            finished.append(call.id)
            return result

        # Start every call now; each settles on its own and never raises.
        results = await asyncio.gather(*(run_and_note(c, finished) for c in reply.calls))
        log(f"  finished in this order: {', '.join(finished)}")
        # ...but answer them in the order the model asked, one result per call.
        for call, result in zip(reply.calls, results, strict=True):
            log(f"  {call.id} {call.name} {call.arguments}")
            log(f"    -> {result.content}")
            messages.append(Message("tool", result.content, call_id=result.call_id))
            tool_calls += 1
            failed_calls += 0 if result.ok else 1
    return LoopReport(
        "I stopped before finishing: the turn budget ran out.",
        "turn_budget",
        max_turns,
        tool_calls,
        failed_calls,
    )
# endregion loop


# region recording
@dataclass
class Turn:
    check: Callable[[list[Message]], str | None]  # why the request is not the recorded one
    reply: Message


class RecordedModel:
    """Replays recorded turns, but only for the requests they were recorded for."""

    def __init__(self, turns: list[Turn]) -> None:
        self._turns = turns
        self._turn = 0

    async def next(self, messages: list[Message], tools: list[Tool]) -> Message:
        if self._turn >= len(self._turns):
            raise RuntimeError("unrecorded request: the recording has no more turns")
        why = self._turns[self._turn].check(messages)
        if why:
            raise RuntimeError(f"unrecorded request at turn {self._turn + 1}: {why}")
        self._turn += 1
        return self._turns[self._turn - 1].reply


def result_for(messages: list[Message], call_id: str) -> str:
    return next((m.content for m in messages if m.role == "tool" and m.call_id == call_id), "")


def check_turn_2(m: list[Message]) -> str | None:
    if "must be one of" not in result_for(m, "call_1"):
        return "call_1 should come back as an enum error"
    if "4497" not in result_for(m, "call_2"):
        return "call_2 should carry the incident"
    if not result_for(m, "call_3").startswith("error:"):
        return "call_3 should come back as an error"
    return None


# EXAMPLE: these turns were written by hand for this book, not captured from a model.
RECORDING = [
    Turn(
        lambda m: None if len(m) == 1 else "expected only the question",
        Message(
            "assistant",
            "",
            [
                Call("call_1", "search_issues", '{"query":"invoice","status":"in-progress"}'),
                Call("call_2", "get_incident", '{"incident_id":"KES-INCIDENT-007"}'),
                Call("call_3", "service_status", '{"service":"billing"}'),
            ],
        ),
    ),
    Turn(
        check_turn_2,
        Message("assistant", "", [Call("call_4", "search_issues", '{"query":"invoice","status":"in_progress"}')]),
    ),
    Turn(
        lambda m: None if "KES-ISSUE-005" in result_for(m, "call_4") else "call_4 should find KES-ISSUE-005",
        Message(
            "assistant",
            "Yes: KES-ISSUE-005 (Usage invoice appears to count retries, P2) is in progress. "
            "KES-INCIDENT-007 was SEV3, lasted 379 minutes and affected 4497 requests. "
            "I could not check the billing service now: the status API timed out.",
        ),
    ),
]
# endregion recording


async def main() -> list[str]:
    lines: list[str] = []
    log = lines.append

    log("== 1. checking what the model wrote, before anything runs")
    probes = [
        ("unknown tool", Call("p1", "delete_issue", '{"id":"KES-ISSUE-001"}')),
        ("broken JSON", Call("p2", "search_issues", '{"query":"invoice"')),
        ("missing field", Call("p3", "get_incident", "{}")),
        ("wrong type", Call("p4", "search_issues", '{"query":"invoice","limit":"3"}')),
        ("outside enum", Call("p5", "search_issues", '{"query":"invoice","status":"done"}')),
        ("out of range", Call("p6", "search_issues", '{"query":"invoice","limit":50}')),
        ("extra field", Call("p7", "get_incident", '{"incident_id":"KES-INCIDENT-007","verbose":true}')),
        ("valid", Call("p8", "search_issues", '{"query":"invoice","limit":1}')),
    ]
    for label, call in probes:
        result = await run_call(call)
        log(f"{label:<14} {result.content}")

    log("")
    log("== 2. the loop")
    report = await tool_loop(
        RecordedModel(RECORDING),
        "Is anyone still working on an invoice problem, and how bad was KES-INCIDENT-007? "
        "Is billing healthy now?",
        log,
    )
    log(f"stop: {report.stop} after {report.model_calls} model calls")
    log(f"tool calls: {report.tool_calls}, of which failed: {report.failed_calls}")
    log(f"answer: {report.answer}")

    log("")
    log("== 3. the same loop when results are not sent back")
    model2 = RecordedModel(RECORDING)

    class Forgetful:
        """A bug: the loop "forgets" to include the tool results in the next request."""

        async def next(self, messages: list[Message], tools: list[Tool]) -> Message:
            return await model2.next([m for m in messages if m.role != "tool"], tools)

    try:
        await tool_loop(Forgetful(), "Is anyone still working on an invoice problem?", lambda _: None)
    except RuntimeError as err:
        log(str(err))
    return lines


if __name__ == "__main__":
    for line in asyncio.run(main()):
        print(line)
