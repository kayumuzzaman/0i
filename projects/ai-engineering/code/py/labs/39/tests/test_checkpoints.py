"""Tests for Lab 39: ReAct Agent Tool Loop with Human Approvals & Idempotency."""

from collections.abc import Callable
from typing import Any

import pytest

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


def restart_loop(execute: Callable[[dict[str, Any]], str], store: Any = None) -> Any:
    loop = lab.AgentToolLoop(store)
    loop.register_tool(
        lab.ToolSpec(
            name="restart",
            description="Restart a service",
            is_dangerous=True,
            execute=execute,
        )
    )
    return loop


def plan(loop: Any, service: str) -> str:
    loop.run_turn("Restart", planned_tool={"name": "restart", "args": {"service": service}})
    return str(loop.pending_approval["callId"])


def status_of(fn: Callable[[], object]) -> int | None:
    try:
        fn()
    except lab.IdempotencyError as err:
        return err.status
    return None


def test_checkpoint_3_requires_an_idempotency_key() -> None:
    runs: list[str] = []
    loop = restart_loop(lambda _: runs.append("x") or "ok")
    call_id = plan(loop, "auth")
    assert status_of(lambda: loop.resolve_approval(call_id, True, "")) == 400
    assert runs == []


def test_checkpoint_3_answers_a_retry_from_the_store() -> None:
    runs: list[str] = []
    loop = restart_loop(lambda _: runs.append("x") or f"run {len(runs)}")
    call_id = plan(loop, "auth")
    first = loop.resolve_approval(call_id, True, "k1")
    # The response was lost, so the client sends the same request again.
    assert loop.resolve_approval(call_id, True, "k1").observation == first.observation
    assert len(runs) == 1


def test_checkpoint_3_refuses_a_reused_key_with_another_payload() -> None:
    runs: list[str] = []
    loop = restart_loop(lambda _: runs.append("x") or "ok")
    loop.resolve_approval(plan(loop, "auth"), True, "k1")
    other = plan(loop, "billing")
    assert status_of(lambda: loop.resolve_approval(other, True, "k1")) == 422
    assert len(runs) == 1


def test_checkpoint_3_answers_409_while_still_running() -> None:
    runs: list[str] = []
    inner: list[int | None] = []
    call_id = ""

    def execute(_: dict[str, Any]) -> str:
        runs.append("x")
        inner.append(status_of(lambda: loop.resolve_approval(call_id, True, "k1")))
        return "ok"

    loop = restart_loop(execute)
    call_id = plan(loop, "auth")
    loop.resolve_approval(call_id, True, "k1")
    assert inner == [409]
    assert len(runs) == 1


def test_checkpoint_3_never_reruns_an_unrecorded_action() -> None:
    runs: list[str] = []
    records: dict[str, Any] = {}

    class DyingStore(dict[str, Any]):
        """The process dies after the restart, before the result is saved."""

        def __setitem__(self, key: str, record: Any) -> None:
            if record.observation is not None:
                raise OSError("crash")
            records[key] = record

    before = restart_loop(lambda _: runs.append("x") or "ok", DyingStore())
    call_id = plan(before, "auth")
    with pytest.raises(OSError, match="crash"):
        before.resolve_approval(call_id, True, "k1")

    after = restart_loop(lambda _: runs.append("x") or "ok", records)
    again = plan(after, "auth")
    assert status_of(lambda: after.resolve_approval(again, True, "k1")) == 409
    assert len(runs) == 1
