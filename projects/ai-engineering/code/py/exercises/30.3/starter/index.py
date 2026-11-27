"""Exercise 30.3 Starter: Deterministic Simulated User Engine for Agent Testing."""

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
    # TODO: Implement simulated conversation loop between persona and agent
    return SimulationResult(
        converged=False,
        total_turns=0,
        history=[],
    )
