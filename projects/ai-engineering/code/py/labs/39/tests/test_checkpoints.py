"""Tests for Lab 39: ReAct Agent Tool Loop with Human Approvals & Idempotency."""

from typing import Any

from bookrun.target import load

lab = load("agent_tool_loop")


def test_checkpoint_1_executes_safe_read_tools_automatically() -> None:
    def logs_handler(args: dict[str, Any]) -> str:
        return f"Logs for {args.get('pod')}: OOMKilled at 10:14"

    loop = lab.AgentToolLoop()
    loop.register_tool(
        lab.ToolSpec(
            name="fetch_logs",
            description="Fetch container logs",
            is_dangerous=False,
            execute=logs_handler,
        )
    )

    turn = loop.run_turn(
        "Check crash logs",
        planned_tool={"name": "fetch_logs", "args": {"pod": "billing-worker"}},
    )

    assert turn["status"] == "FINISHED"
    assert (
        turn["step"].observation
        == "Logs for billing-worker: OOMKilled at 10:14"
    )
    assert loop.status == "FINISHED"


def test_checkpoint_2_pauses_execution_on_dangerous_tools() -> None:
    def drop_handler(args: dict[str, Any]) -> str:
        return f"Dropped partition {args.get('partition')}"

    loop = lab.AgentToolLoop()
    loop.register_tool(
        lab.ToolSpec(
            name="drop_partition",
            description="Drop table partition",
            is_dangerous=True,
            execute=drop_handler,
        )
    )

    turn = loop.run_turn(
        "Drop old partition",
        planned_tool={"name": "drop_partition", "args": {"partition": "p_2024_01"}},
    )

    assert turn["status"] == "WAITING_APPROVAL"
    assert loop.status == "WAITING_APPROVAL"
    assert loop.pending_approval is not None
    assert loop.pending_approval["tool"] == "drop_partition"


def test_checkpoint_3_resolves_approval_and_enforces_idempotency() -> None:
    loop = lab.AgentToolLoop()
    exec_count = 0

    def scale_cluster(args: dict[str, Any]) -> str:
        nonlocal exec_count
        exec_count += 1
        return f"Cluster scaled to {args.get('nodes')} nodes (run #{exec_count})"

    loop.register_tool(
        lab.ToolSpec(
            name="scale_cluster",
            description="Scale cluster nodes",
            is_dangerous=True,
            execute=scale_cluster,
        )
    )

    loop.run_turn(
        "Scale nodes",
        planned_tool={"name": "scale_cluster", "args": {"nodes": 10}},
    )
    call_id = loop.pending_approval["callId"]
    key = "key-scale-nodes-10"

    step = loop.resolve_approval(call_id, True, idempotency_key=key)
    assert "run #1" in step.observation
    assert loop.status == "FINISHED"

    # Second turn with identical key re-executes idempotently without re-triggering mutation
    loop.run_turn(
        "Scale nodes again",
        planned_tool={"name": "scale_cluster", "args": {"nodes": 10}},
    )
    call_id2 = loop.pending_approval["callId"]
    step2 = loop.resolve_approval(call_id2, True, idempotency_key=key)
    assert "run #1" in step2.observation
    assert exec_count == 1
