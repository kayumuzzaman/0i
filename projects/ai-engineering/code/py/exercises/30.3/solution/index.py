"""Exercise 30.3 Solution: Deterministic Simulated User Engine for Agent Testing."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any


@dataclass
class UserPersona:
    persona_id: str
    goal: str
    initial_query: str
    answers: dict[str, str]
    expected_result: str


@dataclass
class ConversationTurn:
    role: str
    content: str


@dataclass
class SimulationResult:
    converged: bool
    total_turns: int = 0
    history: list[ConversationTurn] = field(default_factory=list[ConversationTurn])


AgentFn = Callable[[list[ConversationTurn]], Any]


def run_user_simulation(
    persona: UserPersona,
    agent: AgentFn,
    max_rounds: int = 4,
) -> SimulationResult:
    history: list[ConversationTurn] = [
        ConversationTurn(role="user", content=persona.initial_query)
    ]
    converged = False

    for round_idx in range(1, max_rounds + 1):
        reply = agent(history)
        agent_reply = str(reply)
        history.append(ConversationTurn(role="agent", content=agent_reply))

        if persona.expected_result.lower() in agent_reply.lower() or "[RESOLVED]" in agent_reply:
            converged = True
            history.append(ConversationTurn(role="user", content="[SATISFIED] Problem solved."))
            break

        if round_idx == max_rounds:
            history.append(ConversationTurn(role="user", content="[ABORT] Max rounds exceeded."))
            break

        replied = False
        for key, answer in persona.answers.items():
            if key.lower() in agent_reply.lower():
                history.append(ConversationTurn(role="user", content=answer))
                replied = True
                break

        if not replied:
            history.append(
                ConversationTurn(role="user", content="I do not have additional details on that.")
            )

    return SimulationResult(
        converged=converged,
        total_turns=len(history),
        history=history,
    )
