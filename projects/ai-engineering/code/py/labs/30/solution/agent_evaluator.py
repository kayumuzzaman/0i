"""Lab 30 Solution: Multi-Trial Agent Evaluation & Simulated User Reliability."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal


@dataclass
class SimulatedUserPersona:
    user_id: str
    name: str
    inquiry: str
    expected_resolution: str
    clarification_responses: dict[str, str]


@dataclass
class AgentTurn:
    turn_index: int
    role: Literal["user", "agent"]
    message: str
    tool_calls: list[dict[str, Any]] | None = None


@dataclass
class TrialTranscript:
    trial_id: str
    persona_id: str
    turns: list[AgentTurn]
    resolved: bool
    loop_detected: bool
    total_turns: int


@dataclass
class MultiTrialReport:
    total_trials: int
    success_count: int
    loop_count: int
    pass_at_k: float
    pass_power_k: float


class AgentSimulator:
    def __init__(self, seed: int = 42) -> None:
        # Seeded LCG: the same seed reproduces the same trial outcomes.
        self.state = seed & 0xFFFFFFFF

    def _uniform(self) -> float:
        self.state = (self.state * 1664525 + 1013904223) & 0xFFFFFFFF
        return self.state / 0x1_0000_0000

    def simulate_session(
        self,
        persona: SimulatedUserPersona,
        max_turns: int = 5,
        success_probability: float = 1.0,
    ) -> TrialTranscript:
        turns: list[AgentTurn] = []
        resolved = False
        loop_detected = False

        # Turn 1: User sends initial inquiry
        turns.append(AgentTurn(turn_index=1, role="user", message=persona.inquiry))

        tool_history: list[str] = []

        for t in range(2, max_turns + 2):
            if t == 2:
                tool = "search_docs"
                tool_history.append(f"{tool}:pool_limits")
                turns.append(
                    AgentTurn(
                        turn_index=t,
                        role="agent",
                        message="Searching documentation for your issue.",
                        tool_calls=[{"tool": tool, "args": {"query": "connection pool limits"}}],
                    )
                )
            elif t == 3:
                turns.append(
                    AgentTurn(
                        turn_index=t,
                        role="user",
                        message=persona.clarification_responses.get("pool_size", "Standard tier"),
                    )
                )
            elif t == 4:
                # A seeded per-trial decision gives genuine reliability variance.
                if self._uniform() < success_probability:
                    tool = "draft_ticket"
                    tool_history.append(f"{tool}:pool_upgrade")
                    turns.append(
                        AgentTurn(
                            turn_index=t,
                            role="agent",
                            message=f"I have prepared a ticket to update the pool size. {persona.expected_resolution}",
                            tool_calls=[{"tool": tool, "args": {"action": "upgrade_pool"}}],
                        )
                    )
                    resolved = True
                else:
                    turns.append(
                        AgentTurn(
                            turn_index=t,
                            role="agent",
                            message="I could not confirm a safe remediation; escalating for review.",
                        )
                    )
                break

        # Check for repetitive loops (>= 3 identical calls)
        counts: dict[str, int] = {}
        for h in tool_history:
            counts[h] = counts.get(h, 0) + 1
            if counts[h] >= 3:
                loop_detected = True
                break

        return TrialTranscript(
            trial_id=f"trial_{persona.user_id}",
            persona_id=persona.user_id,
            turns=turns,
            resolved=resolved,
            loop_detected=loop_detected,
            total_turns=len(turns),
        )


def evaluate_agent_reliability(
    transcripts: list[TrialTranscript], k: int
) -> MultiTrialReport:
    total = len(transcripts)
    if total == 0 or k <= 0:
        return MultiTrialReport(
            total_trials=0,
            success_count=0,
            loop_count=0,
            pass_at_k=0.0,
            pass_power_k=0.0,
        )

    success_count = sum(1 for t in transcripts if t.resolved and not t.loop_detected)
    loop_count = sum(1 for t in transcripts if t.loop_detected)
    p = success_count / total

    pass_at_k = 1.0 - ((1.0 - p) ** k)
    pass_power_k = p**k  # predicted from p: assumes independent attempts

    return MultiTrialReport(
        total_trials=total,
        success_count=success_count,
        loop_count=loop_count,
        pass_at_k=round(pass_at_k, 2),
        pass_power_k=round(pass_power_k, 2),
    )


@dataclass
class ReliabilityExperiment:
    transcripts: list[TrialTranscript]
    report: MultiTrialReport


def run_reliability_trials(
    personas: list[SimulatedUserPersona],
    trials_per_persona: int,
    seed: int,
    success_probability: float,
    k: int,
) -> ReliabilityExperiment:
    """Run genuinely repeated, seeded trials; derive pass@k / pass^k from outcomes."""
    simulator = AgentSimulator(seed)
    transcripts: list[TrialTranscript] = []
    for _ in range(trials_per_persona):
        for persona in personas:
            transcripts.append(simulator.simulate_session(persona, 5, success_probability))
    return ReliabilityExperiment(
        transcripts=transcripts,
        report=evaluate_agent_reliability(transcripts, k),
    )


runReliabilityTrials = run_reliability_trials
