"""Tests for Exercise 21.3: Compensating Transactions (Saga Workflow)."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_saga_workflow_success():
    workflow = ex.SagaWorkflow()
    trail: list[str] = []

    def undo_bucket(b: str) -> None:
        trail.append(f"undo:create_bucket:{b}")

    def undo_art(a: str) -> None:
        trail.append(f"undo:upload_artifacts:{a}")

    workflow.add_step(
        ex.SagaStep(
            name="create_bucket",
            execute=lambda: (trail.append("exec:create_bucket"), "bucket-1")[1],
            compensate=undo_bucket,
        )
    ).add_step(
        ex.SagaStep(
            name="upload_artifacts",
            execute=lambda: (trail.append("exec:upload_artifacts"), "art-1")[1],
            compensate=undo_art,
        )
    )

    result = workflow.run()
    assert result.success is True
    assert result.executed_steps == ["create_bucket", "upload_artifacts"]
    assert result.compensated_steps == []
    assert trail == ["exec:create_bucket", "exec:upload_artifacts"]


def test_saga_workflow_rollback_on_failure():
    workflow = ex.SagaWorkflow()
    trail: list[str] = []

    def fail_volume() -> str:
        trail.append("exec:attach_volume")
        raise RuntimeError("Volume quota exceeded")

    def undo_ip(ip: str) -> None:
        trail.append(f"undo:allocate_ip:{ip}")

    def undo_db(db: str) -> None:
        trail.append(f"undo:provision_db:{db}")

    def undo_volume(_vol: str) -> None:
        trail.append("undo:attach_volume")

    workflow.add_step(
        ex.SagaStep(
            name="allocate_ip",
            execute=lambda: (trail.append("exec:allocate_ip"), "10.0.0.42")[1],
            compensate=undo_ip,
        )
    ).add_step(
        ex.SagaStep(
            name="provision_db",
            execute=lambda: (trail.append("exec:provision_db"), "db-cluster-1")[1],
            compensate=undo_db,
        )
    ).add_step(
        ex.SagaStep(
            name="attach_volume",
            execute=fail_volume,
            compensate=undo_volume,
        )
    )

    result = workflow.run()
    assert result.success is False
    assert result.error == "Volume quota exceeded"
    assert result.executed_steps == ["allocate_ip", "provision_db"]
    assert result.compensated_steps == ["provision_db", "allocate_ip"]
    assert trail == [
        "exec:allocate_ip",
        "exec:provision_db",
        "exec:attach_volume",
        "undo:provision_db:db-cluster-1",
        "undo:allocate_ip:10.0.0.42",
    ]
