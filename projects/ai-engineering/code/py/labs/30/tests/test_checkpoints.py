"""Tests for Lab 30: Multi-Trial Agent Evaluation & Reliability."""

from __future__ import annotations

from bookrun.target import load

eval_mod = load("agent_evaluator")

SAMPLE_PERSONAS = [
    eval_mod.SimulatedUserPersona(
        user_id="user-alpha",
        name="DevOps Engineer",
        inquiry="Connection pool is exhausted during peak load.",
        expected_resolution="Remediation ticket drafted.",
        clarification_responses={"pool_size": "Standard tier with 100 limit"},
    ),
    eval_mod.SimulatedUserPersona(
        user_id="user-beta",
        name="Database Admin",
        inquiry="Need to increase PgBouncer pool connections.",
        expected_resolution="Remediation ticket drafted.",
        clarification_responses={"pool_size": "Enterprise tier with 250 limit"},
    ),
    eval_mod.SimulatedUserPersona(
        user_id="user-gamma",
        name="Support Lead",
        inquiry="Clients reporting timeout 504 on payment gateway.",
        expected_resolution="Remediation ticket drafted.",
        clarification_responses={"pool_size": "Standard tier with 100 limit"},
    ),
]


def test_checkpoint_1_executes_interactive_session() -> None:
    simulator = eval_mod.AgentSimulator()
    transcript = simulator.simulate_session(SAMPLE_PERSONAS[0])

    assert transcript.persona_id == "user-alpha"
    assert len(transcript.turns) >= 3
    assert transcript.resolved is True
    assert transcript.loop_detected is False


def test_checkpoint_2_detects_loops() -> None:
    looped = eval_mod.TrialTranscript(
        trial_id="trial-loop",
        persona_id="user-loop",
        turns=[
            eval_mod.AgentTurn(turn_index=1, role="user", message="Help"),
            eval_mod.AgentTurn(
                turn_index=2,
                role="agent",
                message="Searching",
                tool_calls=[{"tool": "search_docs", "args": {"q": "repeat"}}],
            ),
        ],
        resolved=False,
        loop_detected=True,
        total_turns=2,
    )

    report = eval_mod.evaluate_agent_reliability([looped], 1)
    assert report.total_trials == 1
    assert report.success_count == 0
    assert report.loop_count == 1
    assert report.pass_at_k == 0.0


def test_checkpoint_3_evaluates_pass_metrics() -> None:
    simulator = eval_mod.AgentSimulator()
    transcripts = [simulator.simulate_session(p) for p in SAMPLE_PERSONAS]

    report = eval_mod.evaluate_agent_reliability(transcripts, 3)
    assert report.total_trials == 3
    assert report.success_count == 3
    assert report.pass_at_k == 1.0
    assert report.pass_power_k == 1.0


def test_checkpoint_4_seeded_reliability_variance() -> None:
    first = eval_mod.run_reliability_trials(SAMPLE_PERSONAS, 12, 7, 0.5, 3)
    second = eval_mod.run_reliability_trials(SAMPLE_PERSONAS, 12, 7, 0.5, 3)
    assert first.report.total_trials == 36
    assert 0 < first.report.success_count < 36
    assert first.report.pass_at_k > first.report.pass_power_k
    assert second.report == first.report

    shifted = eval_mod.run_reliability_trials(SAMPLE_PERSONAS, 12, 99, 0.5, 3)
    assert [t.resolved for t in shifted.transcripts] != [t.resolved for t in first.transcripts]

    always = eval_mod.run_reliability_trials(SAMPLE_PERSONAS, 2, 7, 1.0, 3)
    assert always.report.pass_power_k == 1.0
    never = eval_mod.run_reliability_trials(SAMPLE_PERSONAS, 2, 7, 0.0, 3)
    assert never.report.pass_power_k == 0.0
