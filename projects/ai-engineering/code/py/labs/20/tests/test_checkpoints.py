# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Lab 20 Checkpoint Tests (Python).

Mirrors code/ts/labs/20/tests/checkpoints.test.ts name for name and assertion for assertion.
"""

from __future__ import annotations

from typing import Any

import pytest

from bookrun.target import load

supervisor_mod = load("multi_agent_supervisor")


def test_checkpoint_1_registers_worker_roles_and_routes_tasks() -> None:
    supervisor = supervisor_mod.MultiAgentSupervisor()
    def echo(prompt: str, _ctx: dict[str, str]) -> str:
        return f"ECHO: {prompt}"

    supervisor.register_worker("echo", echo)

    res = supervisor.route_task("echo", "Hello agent")
    assert res == "ECHO: Hello agent"

    with pytest.raises(KeyError):
        supervisor.route_task("unknown", "test")


def test_checkpoint_2_shares_context_between_workers_across_steps() -> None:
    supervisor = supervisor_mod.MultiAgentSupervisor()
    supervisor.set_shared_context("project_name", "Kestrel Lore")

    def researcher(_prompt: str, ctx: dict[str, str]) -> str:
        return f"Found docs for {ctx['project_name']}"

    supervisor.register_worker("researcher", researcher)

    res = supervisor.route_task("researcher", "find docs")
    assert res == "Found docs for Kestrel Lore"


def test_checkpoint_3_executes_multi_step_workflow_and_consolidates_summary() -> None:
    supervisor = supervisor_mod.MultiAgentSupervisor()

    def analyst(prompt: str, _ctx: dict[str, str]) -> str:
        return f"Analysis: {prompt}"

    def coder(_prompt: str, ctx: dict[str, str]) -> str:
        return f"Code based on {ctx['analysis_step']}"

    supervisor.register_worker("analyst", analyst)
    supervisor.register_worker("coder", coder)

    steps = [
        {"role": "analyst", "prompt": "Evaluate user churn", "output_key": "analysis_step"},
        {"role": "coder", "prompt": "Write churn prediction script", "output_key": "code_step"},
    ]

    workflow = supervisor.run_workflow(steps)
    assert workflow["results"]["analysis_step"] == "Analysis: Evaluate user churn"
    assert "Code based on Analysis: Evaluate user churn" in workflow["results"]["code_step"]
    assert "Workflow completed with 2 steps" in workflow["final_summary"]


def _setup() -> tuple[Any, list[dict[str, str]]]:
    supervisor = supervisor_mod.MultiAgentSupervisor()
    supervisor.register_worker("alpha", lambda prompt, _ctx: f"ALPHA:{prompt}")
    supervisor.register_worker("beta", lambda prompt, _ctx: f"BETA:{prompt}")
    steps = [
        {"role": "alpha", "prompt": "first", "output_key": "one"},
        {"role": "beta", "prompt": "second", "output_key": "two"},
    ]
    return supervisor, steps


def _route(role: str, call_id: str) -> list[dict[str, str]]:
    import json

    return [
        {
            "type": "function_call",
            "call_id": call_id,
            "name": "route_to_worker",
            "arguments": json.dumps({"role": role}),
        }
    ]


def test_routes_workers_from_recorded_provider() -> None:
    supervisor, steps = _setup()
    provider = supervisor_mod.recorded_routing_provider(
        [_route("beta", "r1"), _route("alpha", "r2")]
    )
    result = supervisor.run_workflow(
        steps, thread_id="route-thread", routing_provider=provider
    )
    assert result["order"] == ["beta", "alpha"]
    assert result["results"]["one"] == "BETA:first"
    assert result["results"]["two"] == "ALPHA:second"
    assert len(provider.calls) == 2


def test_uses_the_constructor_provider_and_that_of_the_run_before_it() -> None:
    own = supervisor_mod.recorded_routing_provider(
        [_route("beta", "c1"), _route("alpha", "c2")]
    )
    supervisor = supervisor_mod.MultiAgentSupervisor(own)
    supervisor.register_worker("alpha", lambda prompt, _ctx: f"ALPHA:{prompt}")
    supervisor.register_worker("beta", lambda prompt, _ctx: f"BETA:{prompt}")
    _, steps = _setup()

    result = supervisor.run_workflow(steps)
    assert result["order"] == ["beta", "alpha"]
    assert len(own.calls) == 2

    other = supervisor.run_workflow(
        steps,
        thread_id="other-run",
        routing_provider=supervisor_mod.recorded_routing_provider(
            [_route("alpha", "o1"), _route("alpha", "o2")]
        ),
    )
    assert other["order"] == ["alpha", "alpha"]
    assert len(own.calls) == 2


def test_runs_a_routed_task_inside_the_graph() -> None:
    supervisor, _ = _setup()
    supervisor.route_task("alpha", "one task")
    saved = [
        str(item.checkpoint["channel_values"])
        for item in supervisor.get_checkpointer().list(None)
    ]
    assert "ALPHA:one task" in "\n".join(saved)

    def broken(_prompt: str, _ctx: dict[str, str]) -> str:
        raise RuntimeError("worker failed")

    supervisor.register_worker("broken", broken)
    with pytest.raises(RuntimeError, match="worker failed"):
        supervisor.route_task("broken", "x")


def test_persists_graph_state_in_real_checkpointer() -> None:
    supervisor, steps = _setup()
    result = supervisor.run_workflow(steps, thread_id="checkpoint-thread")
    saved = supervisor.get_checkpointer().get_tuple(
        {"configurable": {"thread_id": result["thread_id"]}}
    )
    assert saved is not None
    values = saved.checkpoint["channel_values"]
    assert values["stepIndex"] == 2
    assert values["order"] == ["alpha", "beta"]


def test_different_recordings_produce_different_workflows() -> None:
    supervisor, steps = _setup()
    recording_a = supervisor.run_workflow(
        steps,
        thread_id="recording-a",
        routing_provider=supervisor_mod.recorded_routing_provider(
            [_route("alpha", "a1"), _route("beta", "a2")]
        ),
    )
    recording_b = supervisor.run_workflow(
        steps,
        thread_id="recording-b",
        routing_provider=supervisor_mod.recorded_routing_provider(
            [_route("beta", "b1"), _route("alpha", "b2")]
        ),
    )
    assert recording_a["order"] != recording_b["order"]


def test_runs_without_a_thread_id_never_share_a_thread() -> None:
    supervisor, steps = _setup()
    ids = [supervisor.run_workflow(steps)["thread_id"] for _ in range(12)]
    assert len(set(ids)) == len(ids)
