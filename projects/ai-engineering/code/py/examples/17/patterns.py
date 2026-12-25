# pyright: reportTypedDictNotRequiredAccess=false

"""Chapter 17 example: workflow patterns driven by recorded model calls.

Each pattern sends a real request to a typed provider seam
(``shared.agents.MockAgentProvider``) and parses the next recorded response.
There are no keyword rules in the control flow. The recording is played in
order and does not look at the request, so another request gets the same
answer. The fixtures stand in for a model, so nothing goes online.

Run it with ``uv run python examples/17/patterns.py``. The output is recorded in
``patterns.txt``, matching the TypeScript twin byte for byte.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.agents import AgentMessage, MockAgentProvider


class RecordedWorkflowProvider:
    """A thin recording wrapper around the shared deterministic provider."""

    def __init__(self, turns: list[AgentMessage]) -> None:
        self.calls: list[list[AgentMessage]] = []
        self._provider = MockAgentProvider(turns)

    def next(self, history: list[AgentMessage]) -> AgentMessage:
        self.calls.append(list(history))
        return self._provider.generate_next(history)


class IncidentInput(TypedDict):
    id: str
    title: str
    rawText: str


class TicketInput(TypedDict):
    id: str
    message: str


CHAIN_TURNS: list[AgentMessage] = [
    {
        "role": "assistant",
        "content": json.dumps({"service": "auth-service", "severity": "SEV1"}),
    },
    {
        "role": "assistant",
        "content": json.dumps(
            {
                "immediateAction": "Drain affected pods and verify token signing keys.",
                "escalationTeam": "Security & Identity",
                "estimatedTtrMinutes": 15,
            }
        ),
    },
]

ROUTING_TURNS: list[AgentMessage] = [
    {"role": "assistant", "content": json.dumps({"category": "billing"})},
    {"role": "assistant", "content": json.dumps({"category": "access"})},
    {"role": "assistant", "content": json.dumps({"category": "technical"})},
]

INITIAL_DRAFT = "The DB crashed during traffic spike. Engineers are working on it."
TIMELINE = "\nTimeline: 14:00 UTC - Alerts triggered; 14:20 UTC - Mitigated."
ACTIONS = "\nAction Items: Enforce connection limits and add auto-remediation."
EVAL_FEEDBACK = (
    "Missing explicit incident timeline with UTC timestamps.; "
    "Missing preventative action items or next steps."
)

EVAL_TURNS: list[AgentMessage] = [
    {"role": "assistant", "content": json.dumps(INITIAL_DRAFT)},
    {
        "role": "assistant",
        "content": json.dumps(
            {"score": 50, "passed": False, "feedback": EVAL_FEEDBACK}
        ),
    },
    {"role": "assistant", "content": json.dumps(INITIAL_DRAFT + TIMELINE + ACTIONS)},
    {
        "role": "assistant",
        "content": json.dumps({"score": 100, "passed": True, "feedback": ""}),
    },
]


def parse_recorded(message: AgentMessage, called_for: str) -> Any:
    try:
        return json.loads(message["content"])
    except (json.JSONDecodeError, TypeError):
        raise ValueError(f"Unparseable recorded model response for {called_for}")


def run_incident_chain(
    input_data: IncidentInput, provider: RecordedWorkflowProvider
) -> dict[str, Any]:
    text = f"{input_data['title']} {input_data['rawText']}"
    first = provider.next([{"role": "user", "content": text}])
    details = parse_recorded(first, "incident extraction")
    second = provider.next([{"role": "user", "content": text}, first])
    plan = parse_recorded(second, "mitigation planning")
    return {"id": input_data["id"], **details, **plan}


def handler_for(category: str) -> str:
    if category == "billing":
        return "BillingHandler"
    if category == "access":
        return "AccessHandler"
    return "TechnicalHandler"


def route_ticket(ticket: TicketInput, provider: RecordedWorkflowProvider) -> dict[str, str]:
    response = provider.next([{"role": "user", "content": ticket["message"]}])
    category = parse_recorded(response, "ticket routing")["category"]
    return {"route": category, "handler": handler_for(category)}


def run_evaluator_optimizer_demo(
    provider: RecordedWorkflowProvider,
) -> list[dict[str, Any]]:
    draft_response = provider.next(
        [{"role": "user", "content": "Draft an incident update."}]
    )
    draft = parse_recorded(draft_response, "initial draft")
    steps: list[dict[str, Any]] = []
    for i in range(1, 4):
        evaluation_response = provider.next(
            [{"role": "user", "content": f"Evaluate this draft:\n{draft}"}]
        )
        evaluation = parse_recorded(evaluation_response, "evaluation")
        steps.append(
            {
                "iteration": i,
                "score": evaluation["score"],
                "passed": evaluation["passed"],
                "feedback": evaluation["feedback"],
            }
        )
        if evaluation["passed"]:
            break
        improved_response = provider.next(
            [
                {
                    "role": "user",
                    "content": (
                        f"Improve this draft:\n{draft}\nFeedback: {evaluation['feedback']}"
                    ),
                }
            ]
        )
        draft = parse_recorded(improved_response, "optimized draft")
    return steps


def main() -> None:
    provider = RecordedWorkflowProvider([*CHAIN_TURNS, *ROUTING_TURNS, *EVAL_TURNS])

    print("1. Prompt Chaining: Incident Intake")
    print("------------------------------------")
    chain = run_incident_chain(
        {
            "id": "KES-INC-404",
            "title": "Auth token verification failure outage",
            "rawText": "Users cannot authenticate against Kestrel identity cluster.",
        },
        provider,
    )
    print(f"Incident: {chain['id']}")
    print(f"Extracted Service: {chain['service']}")
    print(f"Assigned Severity: {chain['severity']}")
    print(f"Mitigation Action: {chain['immediateAction']}")
    print(
        f"Escalation Team: {chain['escalationTeam']} "
        f"(TTR: {chain['estimatedTtrMinutes']}m)"
    )
    print()

    print("2. Routing: Dynamic Dispatch")
    print("----------------------------")
    tickets: list[TicketInput] = [
        {"id": "TCK-881", "message": "Need refund for duplicate invoice charge"},
        {"id": "TCK-882", "message": "Cannot access Kestrel document permissions"},
        {"id": "TCK-883", "message": "API returning 500 internal server error"},
    ]
    for ticket in tickets:
        result = route_ticket(ticket, provider)
        print(
            f"Ticket: {ticket['id']} -> Route: {result['route']} "
            f"(handled by {result['handler']})"
        )
    print()

    print("3. Evaluator-Optimizer: Self-Correction Loop")
    print("--------------------------------------------")
    steps = run_evaluator_optimizer_demo(provider)
    for step in steps:
        passed_str = str(step["passed"]).lower()
        print(
            f"Iteration {step['iteration']}: Score {step['score']}/100 "
            f"(Pass: {passed_str})"
        )
        if step["feedback"]:
            print(f"  Feedback: {step['feedback']}")
    last = steps[-1]
    if last["passed"]:
        print(f"  Converged in {len(steps)} iterations.")


if __name__ == "__main__":
    main()
