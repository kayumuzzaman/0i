"""Tests for Exercise 30.3: Deterministic Simulated User Engine."""

from __future__ import annotations

from typing import Any

from bookrun.target import load

ex_mod: Any = load("index")


def test_simulates_successful_resolution() -> None:
    persona = ex_mod.UserPersona(
        persona_id="dev-sre",
        goal="Restart stalled deployment pod",
        initial_query="My deployment pod pod-xyz is stuck in CrashLoopBackOff.",
        answers={
            "namespace": "The pod is in namespace prod-backend.",
            "cluster": "It runs on the primary us-central1 cluster.",
        },
        expected_result="kubectl rollout restart deployment/pod-xyz -n prod-backend",
    )

    def mock_agent(history: list[Any]) -> str:
        last_turn: Any = history[-1]
        last_user = str(last_turn.content)
        if "CrashLoopBackOff" in last_user:
            return "Which namespace is this pod located in?"
        if "prod-backend" in last_user:
            return "Command to run: kubectl rollout restart deployment/pod-xyz -n prod-backend"
        return "Unable to resolve."

    sim: Any = ex_mod.run_user_simulation(persona, mock_agent, 4)
    assert sim.converged is True
    assert "[SATISFIED]" in str(sim.history[-1].content)
    assert sim.total_turns == 5


def test_handles_max_rounds_exceeded() -> None:
    persona = ex_mod.UserPersona(
        persona_id="dev-sre",
        goal="Restart stalled deployment pod",
        initial_query="My deployment pod pod-xyz is stuck in CrashLoopBackOff.",
        answers={},
        expected_result="fix",
    )

    def unhelpful_agent(history: list[Any]) -> str:
        return "Please hold, transferring to human."

    sim: Any = ex_mod.run_user_simulation(persona, unhelpful_agent, 2)
    assert sim.converged is False
    assert "[ABORT]" in str(sim.history[-1].content)
