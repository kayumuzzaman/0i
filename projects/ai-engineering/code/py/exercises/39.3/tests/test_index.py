"""Tests for Exercise 39.3: Undo / Compensation Action Rollback Stack."""

from bookrun.target import load

ex = load("index")


def test_pushes_compensations_and_unwinds_in_lifo_order() -> None:
    stack = ex.CompensationStack()
    state: list[str] = []

    # Step 1: Create user record -> compensate by deleting user
    stack.push("create_user", lambda: (state.append("delete_user_record"), "Deleted user record")[1])

    # Step 2: Provision VM -> compensate by terminating VM
    stack.push("provision_vm", lambda: (state.append("terminate_vm_instance"), "Terminated VM instance")[1])

    assert stack.depth == 2

    rollback_res = stack.rollback()
    assert rollback_res["rolledBackCount"] == 2
    assert stack.depth == 0

    # LIFO verification
    assert state == ["terminate_vm_instance", "delete_user_record"]
    assert "provision_vm" in rollback_res["messages"][0]
    assert "create_user" in rollback_res["messages"][1]
