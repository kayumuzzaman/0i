"""Chapter 18: an agent loop from scratch (Python track).

The loop sends the conversation to a model through Chapter 7's Provider contract,
runs the tools it asks for, sends every observation back and decides when to stop:
a final answer, a step budget, a token budget, a repeated call or too many failed
calls. Regions the chapter shows: prompt, tools, agent, recording, react.

Offline by default: the model is a recording, and each recorded turn checks the
request it receives, so the observation really has to go back. With LIVE=1 the
same loop runs against a local model through the shared live switch
(code/py/shared/live, Ollama's OpenAI-compatible endpoint; see Run the code).
Live output is not recorded in this book.
Run: uv run python examples/18/loop.py. The output matches the TypeScript twin.
"""

from __future__ import annotations

import csv
import importlib
import json
import os
import re
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, cast

# The provider follows Chapter 7's contract (examples/07/contract.py): chat() returns a
# ChatResult dict with text, toolCalls, stopReason and usage.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # so LIVE=1 can import shared.live

KESTREL = Path(__file__).resolve().parents[3] / "shared" / "kestrel"


def rows(name: str) -> list[str]:
    text = (KESTREL / name).read_text(encoding="utf-8")
    return [line for line in text.splitlines() if line.strip() and not line.startswith("#")]


ISSUES = [json.loads(line) for line in rows("issues.jsonl")]
INCIDENTS = list(csv.DictReader(rows("incidents.csv")))


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


# region prompt
SYSTEM_PROMPT = (
    "You are Kestrel's on-call assistant. Answer from the tools, not from memory.\n"
    "Work in steps. In each step, say in one sentence what you will check next and why,\n"
    "then call the tools you need; call independent tools together.\n"
    "After each observation, decide whether you can answer. When you can, answer without\n"
    "calling a tool, cite the ids you used, and say what you could not find."
)
# endregion prompt


# region tools
def list_issues(status: str, priority: str | None = None) -> Any:
    return [
        {"id": i["id"], "title": i["title"], "priority": i["priority"]}
        for i in ISSUES
        if i["status"] == status and priority in (None, i["priority"])
    ]


def incident_for_issue(issue_id: str) -> Any:
    r = next((x for x in INCIDENTS if x["issue_id"] == issue_id), None)
    if r is None:
        raise LookupError(f"no incident is linked to {issue_id}")
    return {
        "id": r["id"],
        "severity": r["severity"],
        "minutes": int(r["duration_minutes"]),
        "affected_requests": int(r["affected_requests"]),
    }


TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_issues",
        "description": "List Kestrel issues with a given status and, optionally, priority (P1 is most urgent).",
        "parameters": {
            "type": "object",
            "properties": {
                "status": {"type": "string", "enum": ["open", "in_progress", "resolved", "closed"]},
                "priority": {"type": "string", "enum": ["P1", "P2", "P3"]},
            },
            "required": ["status"],
            "additionalProperties": False,
        },
        "run": list_issues,
    },
    {
        "name": "incident_for_issue",
        "description": "Read the incident linked to an issue id such as KES-ISSUE-004: "
        "severity, minutes and affected requests.",
        "parameters": {
            "type": "object",
            "properties": {"issue_id": {"type": "string"}},
            "required": ["issue_id"],
            "additionalProperties": False,
        },
        "run": incident_for_issue,
    },
]


def run_tool(name: str, arg_text: str) -> tuple[bool, str]:
    tool = next((t for t in TOOLS if t["name"] == name), None)
    if tool is None:
        return False, f"error: no tool {name}; available: {', '.join(t['name'] for t in TOOLS)}"
    try:
        parsed: object = json.loads(arg_text)
    except json.JSONDecodeError:
        return False, "error: arguments are not valid JSON"
    # null, a number or a list is valid JSON too, but it holds no named arguments.
    if not isinstance(parsed, dict):
        return False, "error: arguments must be a JSON object"
    args = cast(dict[str, Any], parsed)
    spec = tool["parameters"]
    for key in spec["required"]:
        if key not in args:
            return False, f'error: "{key}" is required'
    for key, value in args.items():
        if key not in spec["properties"]:
            return False, f'error: unexpected argument "{key}"'
        allowed = spec["properties"][key].get("enum")
        if allowed and value not in allowed:
            return False, f'error: "{key}" must be one of {", ".join(allowed)}'
    try:
        return True, dumps(tool["run"](**args))
    except Exception as err:  # noqa: BLE001 - every failure becomes an observation
        return False, f"error: {err}"
# endregion tools


# region agent
StopReason = Literal["answered", "step_budget", "token_budget", "repeated_call", "too_many_errors", "model_stopped"]


@dataclass
class Budget:
    max_steps: int
    max_tokens: int  # input + output tokens over the whole run
    max_errors: int  # failed tool calls over the whole run


@dataclass
class RunResult:
    stop: StopReason
    answer: str
    steps: int
    tokens: int
    observations: list[str] = field(default_factory=list[str])


def canonical(text: str) -> str:
    """Canonical JSON: the same call written with keys in another order has one fingerprint."""
    try:
        return json.dumps(json.loads(text), sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    except json.JSONDecodeError:
        return text


def run_agent(provider: Any, question: str, budget: Budget, log: Callable[[str], None]) -> RunResult:
    messages: list[dict[str, str]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": question},
    ]
    options = {
        "tools": [{k: t[k] for k in ("name", "description", "parameters")} for t in TOOLS],
        "maxTokens": 400,
    }
    seen: dict[str, int] = {}  # call fingerprint -> step it was answered
    observations: list[str] = []
    tokens = errors = 0

    def finish(stop: StopReason, steps: int, answer: str) -> RunResult:
        log(f"stop: {stop} after {steps} step(s), {tokens} tokens")
        return RunResult(stop, answer, steps, tokens, observations)

    def partial(why: str) -> str:
        found = " | ".join(observations) if observations else "nothing"
        return f"{why} What I found so far: {found}."

    for step in range(1, budget.max_steps + 1):
        reply = provider.chat(messages, options)
        tokens += reply["usage"]["inputTokens"] + reply["usage"]["outputTokens"]
        log(f"step {step}: {reply['text'] or '(no text)'}")
        if reply["stopReason"] != "tool_calls" and not reply["toolCalls"]:
            if reply["stopReason"] != "stop":
                return finish("model_stopped", step, partial(f"The model stopped ({reply['stopReason']})."))
            return finish("answered", step, reply["text"])
        if tokens > budget.max_tokens:
            return finish("token_budget", step, partial("I ran out of token budget."))
        # Record the turn as text: Chapter 7's Message has no tool role.
        asked = "; ".join(f"{c['name']} {c['arguments']} ({c['id']})" for c in reply["toolCalls"])
        messages.append({"role": "assistant", "content": f"{reply['text']}\nCalling: {asked}".strip()})
        for call in reply["toolCalls"]:
            key = f"{call['name']} {canonical(call['arguments'])}"
            if key in seen:
                log(f"  repeated: {key} was already answered at step {seen[key]}")
                return finish("repeated_call", step, partial("I was repeating a call I had already made."))
            ok, text = run_tool(call["name"], call["arguments"])
            log(f"  {call['id']} {call['name']} {call['arguments']} -> {text}")
            if ok:
                seen[key] = step  # a failed call may be tried again
                observations.append(f"{call['name']} {call['arguments']}: {text}")
            else:
                errors += 1
            messages.append({"role": "user", "content": f"Observation for {call['id']} ({call['name']}): {text}"})
        if errors >= budget.max_errors:
            return finish("too_many_errors", step, partial(f"{errors} tool calls failed."))
    return finish("step_budget", budget.max_steps, partial(f"I used all {budget.max_steps} steps."))
# endregion agent


# region recording
@dataclass
class Turn:
    check: Callable[[list[dict[str, str]]], str | None]
    text: str
    calls: list[tuple[str, str]] = field(default_factory=list[tuple[str, str]])  # (name, arguments)
    tokens: tuple[int, int] = (0, 0)  # EXAMPLE usage: (input, output)


class RecordedProvider:
    """Chapter 7's Provider, played from a recording that checks each request."""

    id = "recorded"
    supports_structured_output = False
    supports_prompt_caching = False
    supports_tools = True

    def __init__(self, turns: list[Turn]) -> None:
        self._turns = turns
        self._turn = 0

    def get_model_id(self, alias: str) -> str:
        return alias

    def stream_chat(self, messages: list[dict[str, str]], options: Any = None) -> Any:
        yield {"type": "done", "result": self.chat(messages, options)}

    def chat(self, messages: list[dict[str, str]], options: Any = None) -> dict[str, Any]:
        if self._turn >= len(self._turns):
            raise RuntimeError("unrecorded request: the recording has no more turns")
        t = self._turns[self._turn]
        why = t.check(messages)
        if why:
            raise RuntimeError(f"unrecorded request at turn {self._turn + 1}: {why}")
        self._turn += 1
        calls = [{"id": f"t{self._turn}c{i + 1}", "name": n, "arguments": a} for i, (n, a) in enumerate(t.calls)]
        stop = "tool_calls" if calls else "stop"
        return {
            "text": t.text,
            "toolCalls": calls,
            "stopReason": stop,
            "providerStopReason": stop,
            "usage": {"inputTokens": t.tokens[0], "outputTokens": t.tokens[1], "cacheReadTokens": 0, "cacheWriteTokens": 0},
            "model": "recorded",
            "droppedSettings": [],
        }


def opening(m: list[dict[str, str]]) -> str | None:
    return None if len(m) == 2 else "expected the system prompt and the question"


def has(needle: str) -> Callable[[list[dict[str, str]]], str | None]:
    return lambda m: None if any(needle in x["content"] for x in m) else f"expected an observation containing {needle}"


def both_incidents(m: list[dict[str, str]]) -> str | None:
    ok = "KES-INCIDENT-008" in m[-1]["content"] and any("KES-INCIDENT-004" in x["content"] for x in m)
    return None if ok else "expected both incidents"


P1_LIST = Turn(opening, "First I list the open P1 issues.", [("list_issues", '{"status":"open","priority":"P1"}')], (620, 40))
P1_READ = Turn(
    has("KES-ISSUE-008"),
    "Two issues; I read both incidents at once.",
    [("incident_for_issue", '{"issue_id":"KES-ISSUE-004"}'), ("incident_for_issue", '{"issue_id":"KES-ISSUE-008"}')],
    (760, 60),
)

# EXAMPLE: hand-written turns and token counts; the observations come from the real tools.
SCENARIOS: dict[str, tuple[str, Budget, list[Turn]]] = {
    "open P1 issues": (
        "Which P1 issues are still open, and how bad were their incidents?",
        Budget(5, 6000, 3),
        [
            P1_LIST,
            P1_READ,
            Turn(
                both_incidents,
                "Two P1 issues are open. KES-ISSUE-004 (deleted subject remains in vector search) had SEV2 incident "
                "KES-INCIDENT-004: 70 minutes, 284 requests. KES-ISSUE-008 (payment timeout enables a second submit) "
                "had SEV2 incident KES-INCIDENT-008: 32 minutes, 568 requests.",
                [],
                (930, 90),
            ),
        ],
    ),
    "over the token budget": (
        "Which P1 issues are still open, and how bad were their incidents?",
        Budget(5, 1000, 3),
        [P1_LIST, P1_READ],
    ),
    "going in circles": (
        "How long was the incident behind KES-ISSUE-003?",
        Budget(5, 6000, 3),
        [
            Turn(opening, "I read the incident for KES-ISSUE-003.", [("incident_for_issue", '{"issue_id":"KES-ISSUE-003"}')], (600, 30)),
            Turn(has("KES-INCIDENT-003"), "Let me check that again.", [("incident_for_issue", '{ "issue_id": "KES-ISSUE-003" }')], (700, 30)),
        ],
    ),
    "out of steps": (
        "For every open or in-progress issue, how bad was its incident?",
        Budget(2, 6000, 3),
        [
            Turn(opening, "I list the open issues first.", [("list_issues", '{"status":"open"}')], (610, 30)),
            Turn(has("KES-ISSUE-004"), "Now the in-progress ones.", [("list_issues", '{"status":"in-progress"}')], (720, 30)),
        ],
    ),
}
# endregion recording


# region react
def parse_react(text: str) -> dict[str, Any]:
    """The text protocol ReAct started with: the model writes "Thought:", "Action:" and
    "Action Input:" lines and your code parses them. Anything after "Observation:" was
    written by the model, not by a tool, so it is cut off and never trusted."""
    cut_at = text.find("\nObservation:")
    kept = text[:cut_at] if cut_at >= 0 else text

    def get(name: str) -> str | None:
        m = re.search(rf"^{name}:\s*(.*)$", kept, re.MULTILINE)
        return m.group(1).strip() if m else None

    return {
        "thought": get("Thought") or "",
        "action": get("Action"),
        "input": get("Action Input"),
        "final": get("Final Answer"),
        "cut": cut_at >= 0,
    }
# endregion react


def provider_for(turns: list[Turn]) -> Any:
    recorded = RecordedProvider(turns)
    if os.environ.get("LIVE") != "1":
        return recorded
    # The shared live switch: Ollama's OpenAI-compatible endpoint, model from LIVE_MODEL.
    # It hands back the recording while a test runner is running, so tests stay offline.
    return importlib.import_module("shared.live").provider_from_env(recorded)


def main() -> list[str]:
    out: list[str] = []
    log = out.append
    for name, (question, budget, turns) in SCENARIOS.items():
        log(f"== {name}: {question}")
        log(f"budget: {budget.max_steps} steps, {budget.max_tokens} tokens, {budget.max_errors} errors")
        result = run_agent(provider_for(turns), question, budget, log)
        log(f"answer: {result.answer}")
        log("")
    log("== the ReAct text protocol, parsed")
    reply = (
        "Thought: I need the incident for KES-ISSUE-003.\n"
        "Action: incident_for_issue\n"
        'Action Input: {"issue_id":"KES-ISSUE-003"}\n'
        'Observation: {"minutes": 5}\n'
        "Final Answer: It lasted 5 minutes."
    )
    parsed = parse_react(reply)
    log(f"thought: {parsed['thought']}")
    log(f"action: {parsed['action']} {parsed['input']}")
    log(f"model-written observation cut off: {'true' if parsed['cut'] else 'false'}; final answer kept: {parsed['final'] or 'none'}")
    log(f"the real tool says: {run_tool(parsed['action'] or '', parsed['input'] or '')[1]}")
    return out


if __name__ == "__main__":
    for line in main():
        print(line)
